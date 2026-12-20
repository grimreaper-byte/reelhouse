package app.reelhouse.android

import android.app.Application
import android.os.Build
import app.reelhouse.android.data.api.Http
import app.reelhouse.android.data.api.ReelhouseApi
import app.reelhouse.android.data.connection.ConnectionManager
import app.reelhouse.android.data.connection.RoutePlanner
import app.reelhouse.android.data.events.LiveUpdates
import app.reelhouse.android.data.events.NewTitles
import app.reelhouse.android.data.events.ServerEvent
import app.reelhouse.android.data.downloads.DownloadManager
import app.reelhouse.android.data.downloads.DownloadStore
import app.reelhouse.android.data.downloads.FileDownloader
import app.reelhouse.android.data.downloads.downloadsToRemove
import app.reelhouse.android.data.remote.RemoteControl
import app.reelhouse.android.data.remote.RemoteReceiver
import app.reelhouse.android.data.remote.liveStreamQuery
import app.reelhouse.android.data.update.AppUpdater
import app.reelhouse.android.ui.common.deviceForm
import app.reelhouse.android.ui.common.isFireTv
import app.reelhouse.android.ui.common.isPhone
import app.reelhouse.android.ui.common.isRemoteDevice
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import app.reelhouse.android.data.joinUrl
import app.reelhouse.android.data.pairing.Pairer
import app.reelhouse.android.data.pairing.PendingPairLink
import app.reelhouse.android.data.store.KeystoreSecretBox
import app.reelhouse.android.data.store.ItemPrefs
import app.reelhouse.android.data.store.Prefs
import app.reelhouse.android.data.store.ServerStore
import app.reelhouse.android.data.tunnel.GoTunnels
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import java.io.File

/** The app's long-lived pieces, made once in [ReelhouseApp]. */
class AppContainer(app: Application) {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val store = ServerStore(File(app.filesDir, "server.bin"), KeystoreSecretBox())
    val prefs = Prefs(app)
    val itemPrefs = ItemPrefs(app)
    val deviceName: String = deviceName()

    /** Driven with a remote (a Fire TV, a TV box): a device the phone remote controls, not one that controls. */
    val tvBox: Boolean = isRemoteDevice(app)

    /** A phone (not a tablet or a TV): it's the remote, so never a device the phone remote controls. */
    val phone: Boolean = !tvBox && isPhone(app)

    /** What this device is, for its icon in a phone's Play on list: `firetv`, `tablet` or null (deviceForm). */
    private val form: String? = deviceForm(tvBox, phone, isFireTv(app))

    /**
     * Whether a phone may control this device (Settings; on by default on a TV box, off on a tablet until switched on;
     * never on a phone, which has no switch, even if one was switched on before phones lost it).
     */
    val remoteTargetOn = MutableStateFlow(!phone && (prefs.remoteTarget ?: tvBox))

    fun setRemoteTarget(on: Boolean) {
        if (phone) return
        prefs.remoteTarget = on
        remoteTargetOn.value = on
    }

    /** Whether anyone at home may use this device from their phone too (Settings; off unless switched on). */
    val remoteSharedOn = MutableStateFlow(prefs.remoteShared)

    fun setRemoteShared(on: Boolean) {
        prefs.remoteShared = on
        remoteSharedOn.value = on
    }

    /** The notes in the corner when a film or episode is added (Settings; off unless switched on). */
    val newTitles = NewTitles(prefs)

    /** A message for the pairing screen, e.g. why this device was signed out. */
    val notice = MutableStateFlow<String?>(null)

    /** A reelhouse://pair link opened from outside the app, waiting to be used. */
    val pendingPairLink = MutableStateFlow<PendingPairLink?>(null)

    /** A TV's reelhouse://pair-tv code opened from the camera app, for Settings → Sign in a TV to take. */
    val pendingPairTv = MutableStateFlow<String?>(null)

    val http: OkHttpClient = Http.client(::tokenFor)
    val api: ReelhouseApi = ReelhouseApi(http, base = { connection.baseUrl }, onUnauthorized = ::signedOutByServer)
    val connection: ConnectionManager = ConnectionManager(app, store, api, RoutePlanner(GoTunnels), scope)
    // The live stream says what this device is to the phone remote (liveStreamQuery).
    private val liveQuery: StateFlow<String> = combine(remoteTargetOn, remoteSharedOn) { on, shared ->
        liveStreamQuery(tvBox, form, target = on, shared = shared)
    }.stateIn(scope, SharingStarted.Eagerly, "")
    val live = LiveUpdates(http, connection, scope, liveQuery)
    val remote = RemoteControl(api, live, connection, scope)
    val remoteReceiver = RemoteReceiver(api, scope, isTarget = { remoteTargetOn.value })
    val downloadStore = DownloadStore(File(app.getExternalFilesDir(null) ?: app.filesDir, "downloads"))
    val fileDownloader = FileDownloader(http)
    val downloads = DownloadManager(app, downloadStore, prefs, connection, store)
    val updater = AppUpdater(app, connection, fileDownloader)

    /** Background chores that follow the sign-in and the connection. */
    fun start() {
        // Watch reports made offline go out once Reelhouse can be reached.
        scope.launch {
            connection.state.map { it.phase == ConnectionManager.Phase.Connected }.distinctUntilChanged().collect { connected ->
                if (connected) sendPendingReports()
            }
        }
        // Downloads belong to the sign-in: signing out (or being signed out) removes them, and so does pairing with
        // another Reelhouse. What was chosen in the player for a film goes too: another Reelhouse numbers its own.
        scope.launch {
            var before = store.profile.value
            store.profile.collect { after ->
                val all = downloadStore.downloads.value
                val gone = downloadsToRemove(before, after, all)
                if (gone.isNotEmpty() && gone.size == all.size) downloads.removeAll() else gone.forEach { downloads.remove(it.itemId) }
                if (before != null && after?.serverId != before?.serverId) {
                    itemPrefs.clear()
                    newTitles.clear()
                }
                before = after
            }
        }
        // Downloads turned off (or on), or Live TV, in Reelhouse show at once; after a gap in live updates, ask again.
        scope.launch {
            live.events.collect { e ->
                when (e) {
                    is ServerEvent.RemoteCommandReceived -> if (remoteTargetOn.value) remoteReceiver.received(e.command)
                    ServerEvent.RemoteHello -> if (remoteTargetOn.value) remoteReceiver.hello()
                    is ServerEvent.DefaultsChanged -> connection.serverDefaultsChanged(e.defaults)
                    ServerEvent.Resync, ServerEvent.LiveTvChanged -> connection.refreshServerDefaults()
                    is ServerEvent.TitlesAdded -> newTitles.added(e.titles)
                    is ServerEvent.RequestsChanged -> connection.requestsChanged(e.count)
                    else -> Unit
                }
            }
        }
        if (!tvBox) remote.start()
        downloads.schedule() // carries on with anything queued before the app stopped
    }

    private suspend fun sendPendingReports() {
        for (r in downloadStore.pendingReports()) {
            val age = System.currentTimeMillis() - r.at
            runCatching { api.progress(r.itemId, r.position, r.duration, r.state, null, "download", "original", ageMs = age) }
                .onSuccess { downloadStore.reportSent(r) }
        }
    }

    fun pairer() = Pairer(api, GoTunnels, GoTunnels, deviceName)

    /** Full address of something on Reelhouse (an image, a stream) on the current route, or null when offline. */
    fun url(path: String?): String? {
        if (path.isNullOrEmpty()) return null
        return connection.baseUrl?.let { joinUrl(it, path) }
    }

    /** The token goes only to Reelhouse's current address, never anywhere else. */
    private fun tokenFor(url: HttpUrl): String? {
        val token = store.profile.value?.token ?: return null
        val base = connection.baseUrl?.toHttpUrlOrNull()?.toString()?.trimEnd('/') ?: return null
        val target = url.toString()
        return token.takeIf { target == base || target.startsWith("$base/") }
    }

    private fun signedOutByServer() {
        if (store.profile.value == null) return
        notice.value = "This device was signed out of Reelhouse. Pair it again to continue."
        store.clear()
    }

    private fun deviceName(): String {
        val maker = Build.MANUFACTURER.orEmpty().replaceFirstChar { it.titlecase() }
        val model = Build.MODEL.orEmpty()
        return when {
            model.isEmpty() -> maker.ifEmpty { "Android" }
            model.startsWith(maker, ignoreCase = true) -> model
            else -> "$maker $model"
        }.take(60)
    }
}
