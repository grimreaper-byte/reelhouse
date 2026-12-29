package app.reelhouse.android.ui.player

import app.reelhouse.android.data.remote.RemoteCommand
import app.reelhouse.android.data.remote.RemoteControls
import app.reelhouse.android.data.remote.RemoteSegment
import app.reelhouse.android.data.remote.RemoteTrack
import app.reelhouse.android.data.remote.RemoteVolume
import android.content.Context
import android.net.Uri
import android.util.Log
import androidx.annotation.OptIn
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import app.reelhouse.android.AppContainer
import app.reelhouse.android.data.connection.ConnectionManager.Phase
import app.reelhouse.android.data.connection.Route
import app.reelhouse.android.data.downloads.Download
import app.reelhouse.android.data.downloads.PendingReport
import java.io.File
import app.reelhouse.android.data.joinUrl
import app.reelhouse.android.data.model.Item
import app.reelhouse.android.data.model.MarkerDefaults
import app.reelhouse.android.data.playback.AudioTrack
import app.reelhouse.android.data.playback.AvSync
import app.reelhouse.android.data.playback.Chapter
import app.reelhouse.android.data.playback.DeviceCaps
import app.reelhouse.android.data.playback.PlayState
import app.reelhouse.android.data.playback.PlaybackInfo
import app.reelhouse.android.data.playback.PictureTiming
import app.reelhouse.android.data.playback.PlaybackRequest
import app.reelhouse.android.data.playback.Quality
import app.reelhouse.android.data.playback.SubtitleTrack
import app.reelhouse.android.data.playback.TimedRenderersFactory
import app.reelhouse.android.data.playback.VolumeSettings
import app.reelhouse.android.data.store.ItemChoices
import app.reelhouse.android.data.store.withDelay
import app.reelhouse.android.ui.common.errorText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** A line in one of the player's menus. */
class Choice(val label: String, val selected: Boolean, val note: String? = null, val onPick: () -> Unit)

@OptIn(UnstableApi::class)
class PlayerViewModel(private val c: AppContainer, context: Context, itemId: Long, startAt: Double) : ViewModel() {
    data class Ui(
        val item: Item? = null,
        val showTitle: String? = null,
        /** The poster kept on the phone with a download, for the bar's corner without a server to ask. */
        val posterFile: String? = null,
        val info: PlaybackInfo? = null,
        val loading: Boolean = true,
        val status: String? = null,
        val error: String? = null,
        val upNext: Item? = null,
        val countdown: Int = 0,
        val finished: Boolean = false,
        /** Changes when the tracks do, so menus are rebuilt. */
        val tracks: Int = 0,
        /** The item was left part-way (seconds): asking whether to resume there or start over. */
        val askResume: Double? = null,
        /** The manual picture and sound adjustment for this phone (ms, positive: the sound later), see [AvSync]. */
        val syncMs: Int = 0,
        /** How late this phone shows the picture, as measured and made up for (ms), see [PictureTiming]. */
        val pictureDelayMs: Int = 0,
        /** How much later this film's sound comes (ms, negative: earlier), for the sound track playing. */
        val soundDelayMs: Int = 0,
        /** The same for its subtitles, or null while there are none on. */
        val subtitleDelayMs: Int? = null,
        /** The time counts down what's left. */
        val timeRemaining: Boolean = false,
        /** Volume normalisation and amplification, for everything on this device. */
        val shape: VolumeSettings = VolumeSettings(),
        /** The player's own volume (1–100), and muted by a phone. */
        val level: Int = 100,
        val muted: Boolean = false,
        /** Where a chapter button just went ("Chapter 3 of 5 · Part Two"), or "Skipped intro", for a moment. */
        val chapterNote: String? = null,
        /** The intro or end credits playing now that a button shows for (Skip intro, Skip credits, Up next). */
        val segment: Segment? = null,
        /** Up next came at the end credits: "Watch credits" puts it away, and it counts only while playing. */
        val upNextFromCredits: Boolean = false,
    )

    /** This device's own adjustment, for every video. */
    private var syncMs = AvSync.clamp(c.prefs.avSyncMs)

    /** Read by the player's own thread for every position: the device's adjustment and the film's (see [madeSound]). */
    @Volatile
    private var clockMs = syncMs

    /** How much later the subtitles come, read by the player's own thread too. */
    @Volatile
    private var textDelayMs = 0

    // Starts from what was measured last time, so a new video doesn't begin out of step.
    private val timing = PictureTiming(c.prefs.pictureDelayUs)

    /** Volume normalisation and amplification. */
    private val shaping = VolumeControl(c.prefs)

    val player: ExoPlayer = ExoPlayer.Builder(context, TimedRenderersFactory(context, timing, { clockMs * 1000L }, shaping.processor, { textDelayMs * 1000L }))
        // Everything goes through the app's HTTP client: the current route (maybe the tunnel) and the sign-in.
        .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(context, OkHttpDataSource.Factory(c.http))))
        .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
        .setHandleAudioBecomingNoisy(true)
        // The controls' (and picture-in-picture's) back and forward buttons: 10 and 30 seconds, as on the web, the
        // Vega app and the phone remote (Media3's own are 5 and 15).
        .setSeekBackIncrementMs(SKIP_BACK_MS)
        .setSeekForwardIncrementMs(SKIP_FORWARD_MS)
        .build()
        .apply { trackSelectionParameters = subtitlesOffAtFirst(trackSelectionParameters) }

    // Android's caption setting as the player started with it: followed unless Reelhouse says subtitles start off.
    private val captionLanguages = player.trackSelectionParameters.preferredTextLanguages
    private val captionRoles = player.trackSelectionParameters.preferredTextRoleFlags

    /** The volume as the phone remote or ⚙ sets it (muting keeps the level), remembered for the next film. */
    private val volume = RemoteVolume(c.prefs.volumeLevel, keep = { shaping.keepLevel(player, it) }, set = { player.volume = it })

    private val _ui = MutableStateFlow(freshUi())

    private fun freshUi() = Ui(
        syncMs = syncMs, pictureDelayMs = pictureDelayMs(), timeRemaining = c.prefs.timeRemaining,
        shape = shaping.settings, level = volume.level, muted = volume.muted,
    )

    private fun pictureDelayMs() = (timing.compensationUs / 1000).toInt()
    val ui: StateFlow<Ui> = _ui.asStateFlow()

    private var itemId = itemId
    private var info: PlaybackInfo? = null
    private var audioIndex: Int? = null
    private var burnSubtitle: Int? = null
    private var forced = false
    private var retries = 0
    private var endedReported = false
    private var remoteDefault = "original"
    private var qualities: List<Quality> = DEFAULT_QUALITIES
    private var countdownJob: Job? = null
    private var startJob: Job? = null

    /** A file played as it is, with a picture: its first seconds are watched for frames ([PictureWatch]). */
    private var pictureJob: Job? = null
    private var pictureShown = false

    /**
     * The subtitles picked in this player (language and label), applied again whenever the tracks change: after a
     * restart for another quality or audio track, and for the next episode. Null: nothing picked, so subtitles are
     * as Settings → Languages says ([pickTracks]). Off carries on too, forced ones included.
     */
    private var subtitleWish: SubtitleWish? = null

    private data class SubtitleWish(val off: Boolean, val language: String?, val label: String?)

    /**
     * A file was just handed to the player: once its tracks are known, the sound track and subtitles Settings →
     * Languages says go on ([pickTracks]).
     */
    private var forcedPending = false

    /** A sound track picked in the player (its menu, or a phone) for this item: kept over the server's choice. */
    private var audioPicked = false

    /** What was chosen for this film before, or is now: its sound track and the delays ([ItemChoices]). */
    private var choices = ItemChoices()

    /** The sound delay wanted for the track playing, and how what's playing makes it ([splitSoundDelay]). */
    private var soundDelayMs = 0
    private var madeSound = SoundDelay(0, 0)

    /** The delay the server was asked to burn the subtitles in with. */
    private var madeBurnedMs = 0
    private var delayJob: Job? = null

    /** The episode's intro and end credits ([usableMarkers]), and the kinds the viewer dismissed for it. */
    private var markers: List<Segment> = emptyList()
    private val dismissed = mutableSetOf<String>()

    private val listener = object : Player.Listener {
        override fun onPlaybackStateChanged(state: Int) {
            when (state) {
                Player.STATE_READY -> _ui.update { it.copy(loading = false, status = null) }
                Player.STATE_BUFFERING -> Unit
                Player.STATE_ENDED -> onEnded()
                Player.STATE_IDLE -> Unit
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying) {
                retries = 0
            } else if (player.playbackState == Player.STATE_READY && !player.playWhenReady) {
                report(PlayState.Paused)
            }
        }

        override fun onTracksChanged(tracks: Tracks) {
            Log.d(TAG, "text tracks: " + tracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }.joinToString { "${it.getTrackFormat(0).id}/${it.getTrackFormat(0).language}" })
            applySubtitleWish()
            if (forcedPending && !tracks.isEmpty) {
                forcedPending = false
                pickTracks()
            }
            showSubtitleDelay()
            _ui.update { it.copy(tracks = it.tracks + 1) }
            offerControls()
        }

        override fun onVolumeChanged(volume: Float) = volumeChanged()

        override fun onPlayerError(error: PlaybackException) {
            handleError(error)
        }

        override fun onRenderedFirstFrame() {
            pictureShown = true
        }
    }

    /** A phone's commands while this player is open (the phone remote; ui/Root.kt passes them on). */
    private val remoteHandler: (RemoteCommand) -> String? = ::onRemoteCommand

    init {
        player.addListener(listener)
        c.remoteReceiver.player = remoteHandler
        Log.i(TAG, "this phone plays: ${DeviceCaps.current.video.joinToString()} | ${DeviceCaps.current.audio.joinToString()}")
        viewModelScope.launch {
            runCatching { remoteDefault = c.api.me().defaults.remoteQuality }
            runCatching { c.api.qualities().takeIf { it.isNotEmpty() }?.let { qualities = it } }
        }
        startJob = viewModelScope.launch { open(itemId, startAt) }
        // While playing, the position goes to the server every 10 s (the resume point, Continue Watching).
        viewModelScope.launch {
            while (true) {
                delay(REPORT_EVERY_MS)
                if (player.isPlaying) report(PlayState.Playing)
            }
        }
        // Skip intro and Up next at the end credits: which button shows for where it's got to.
        viewModelScope.launch {
            while (true) {
                delay(SEGMENT_CHECK_MS)
                checkSegment()
            }
        }
        // The phone's picture delay as it's measured: shown in the sync panel, logged when it changes, and kept for
        // the next video.
        viewModelScope.launch {
            var logged = Long.MIN_VALUE
            var loggedMeasured: Long? = null
            while (true) {
                delay(PICTURE_TIMING_EVERY_MS)
                val us = timing.compensationUs
                val measured = timing.measuredUs
                val moved = measured != null && (loggedMeasured == null || kotlin.math.abs(measured - loggedMeasured) >= 5_000)
                if (us != logged || moved) {
                    Log.i(TAG, "picture timing: phone delay ${measured?.let { "${it / 1000} ms" } ?: "not measured yet"}, making up ${us / 1000} ms")
                    loggedMeasured = measured
                }
                if (us != logged) {
                    logged = us
                    c.prefs.pictureDelayUs = us
                    _ui.update { it.copy(pictureDelayMs = pictureDelayMs()) }
                }
            }
        }
    }

    // ---------- starting ----------

    private suspend fun open(id: Long, startAt: Double) {
        // On to another item (the next or previous episode) before this one finished: it stopped here, as the web
        // player and Kodi say. Else the server would list it as playing for a couple of minutes more (the activity
        // monitor, and the phone remote, which fell back to it after Stop).
        if (info != null && !endedReported) report(PlayState.Stopped)
        // The server can stop converting the previous one now, rather than count it against its limit a while longer.
        info?.sessionId?.takeIf { id != itemId }?.let { sid -> c.scope.launch { runCatching { c.api.endSession(sid) } } }
        itemId = id
        info = null
        openedAt = startAt
        startingAt = null
        delayJob?.cancel()
        choices = c.itemPrefs.get(id)
        audioIndex = choices.audio
        soundDelayMs = keptSoundDelay()
        audioPicked = false
        burnSubtitle = null
        forced = false
        retries = 0
        endedReported = false
        markers = emptyList()
        dismissed.clear()
        countdownJob?.cancel()
        _ui.value = freshUi().copy(soundDelayMs = soundDelayMs)
        local = c.downloads.store.completed(id)
        val details = try {
            if (local != null && c.connection.baseUrl == null) null else c.api.item(id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (local == null) {
                _ui.update { it.copy(loading = false, error = c.errorText(e)) }
                return
            }
            null // offline, but downloaded
        }
        val d = local
        // The server knows best where it was left; without it, the phone's own record of the download.
        val item = details?.item ?: d!!.item.copy(state = d.item.state.copy(position = d.position))
        localNext = if (d != null) details?.next ?: besideDownloaded(d, 1) else null
        localPrev = if (d != null) details?.prev ?: besideDownloaded(d, -1) else null
        _ui.update { it.copy(item = item, showTitle = details?.show?.title ?: d?.showTitle, posterFile = d?.poster) }
        if (startAt >= 0) {
            begin(startAt)
            return
        }
        // No position given: ask, if it was left part-way.
        val resume = resumePoint(item)
        if (resume > 0) _ui.update { it.copy(loading = false, askResume = resume) } else begin(0.0)
    }

    /** The download being played, if the item is downloaded (played from the phone even when online). */
    private var local: Download? = null
    private var localNext: Item? = null
    private var localPrev: Item? = null

    /** Where the item was opened (as [open] was given it), and where a start in progress, or one that failed, is for. */
    private var openedAt = 0.0
    private var startingAt: Double? = null

    private suspend fun begin(at: Double) {
        val d = local
        // A downloaded AVI plays its sound about half a second ahead of the picture in Media3 (see DeviceCaps), so
        // while Reelhouse can be reached it plays converted from there instead.
        // So does one whose sound is more than a second out: only Reelhouse can put that right.
        val streamInstead = d != null && c.connection.baseUrl != null &&
            (d.file.endsWith(".avi", ignoreCase = true) || splitSoundDelay(soundDelayMs, canConvert = true).serverMs != 0)
        if (d != null && !streamInstead) playLocal(d, at) else start(at)
    }

    private fun playLocal(d: Download, at: Double) {
        val res = PlaybackInfo(
            playId = "download-${d.itemId}-${System.currentTimeMillis()}",
            mode = MODE_DOWNLOAD,
            url = d.file,
            duration = d.item.duration,
            next = localNext,
            prev = localPrev,
        )
        info = res
        madeBurnedMs = 0
        val subtitles = d.subtitles.mapIndexed { n, s ->
            MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(File(s.file)))
                .setId("file$n")
                .setMimeType(MimeTypes.TEXT_VTT)
                .setLanguage(s.language)
                .setLabel(s.label)
                .build()
        }
        Log.i(TAG, "playing item ${d.itemId} from the download, from ${at.toInt()} s")
        forcedPending = true
        followLanguages()
        makeSound(splitSoundDelay(soundDelayMs, canConvert = false))
        player.setMediaItem(MediaItem.Builder().setUri(Uri.fromFile(File(d.file))).setSubtitleConfigurations(subtitles).build(), (at * 1000).toLong())
        watchPicture(expected = d.item.videoResolution != null)
        player.prepare()
        player.playWhenReady = true
        _ui.update { it.copy(info = res, loading = false, error = null, status = null, finished = false) }
    }

    /** Offline, the next episode ([step] 1), or the one before (-1), is the nearest one of the show that's downloaded. */
    private fun besideDownloaded(d: Download, step: Int): Item? = episodeBeside(
        d.item, c.downloads.store.downloads.value.filter { it.done && it.showId == d.showId }.map { it.item }, step,
    )

    /** The answer to "resume or start over?". */
    fun resumeFrom(fromStart: Boolean) {
        val at = _ui.value.askResume ?: return
        _ui.update { it.copy(askResume = null) }
        startJob?.cancel()
        startJob = viewModelScope.launch { begin(if (fromStart) 0.0 else at) }
    }

    private fun atHome() = c.connection.state.value.route is Route.Home

    private fun quality() = chooseQuality(atHome(), c.prefs.quality(atHome()), remoteDefault)

    /**
     * Asks the server how to play the item from [at] seconds (again, after a change) and starts it. Returns false
     * if that failed; the error is shown unless [quiet] (the caller will try again).
     */
    private suspend fun start(at: Double, quiet: Boolean = false): Boolean {
        startingAt = at
        _ui.update { it.copy(loading = true, error = null) }
        val base = awaitRoute() ?: run {
            if (!quiet) _ui.update { it.copy(loading = false, error = "Reelhouse can't be reached") }
            return false
        }
        var made: SoundDelay
        val res = try {
            made = splitSoundDelay(soundDelayMs, canConvert = true)
            var r = ask(info?.sessionId, made)
            val wanted = audioIndex
            if (wanted != null && r.audioIndex != null && r.audioIndex != wanted) {
                // The sound track remembered isn't in the file any more: the server chose, so its own delay counts.
                audioIndex = r.audioIndex
                wantSoundDelay(keptSoundDelay())
                val now = splitSoundDelay(soundDelayMs, canConvert = true)
                if (now.serverMs != made.serverMs) r = ask(r.sessionId, now)
                made = now
            }
            if (!r.converted && !forced && !DeviceCaps.canDecode(r.video?.codec, r.video?.width, r.video?.height)) {
                // The codec is fine but the picture is too big for this phone's decoder (e.g. 4K): convert instead.
                forced = true
                r = ask(r.sessionId, made)
            }
            r
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val text = c.errorText(e)
            if (!quiet) _ui.update { it.copy(loading = false, error = text) }
            return false
        }
        info = res
        startingAt = null
        markers = usableMarkers(res.markers, res.duration)
        Log.i(TAG, "playing item $itemId ${res.mode} at ${res.quality}${if (res.reasons.isEmpty()) "" else " (${res.reasons.joinToString()})"} from ${at.toInt()} s")
        forcedPending = true
        followLanguages()
        makeSound(made)
        player.setMediaItem(mediaItem(base, res), (at * 1000).toLong())
        watchPicture(expected = !res.converted && res.video != null)
        player.prepare()
        player.playWhenReady = true
        _ui.update { it.copy(info = res, error = null, status = null, finished = false) }
        return true
    }

    /** How to play the item, with everything chosen in the player; the conversion [previous] stops. */
    private suspend fun ask(previous: String?, sound: SoundDelay): PlaybackInfo {
        madeBurnedMs = wantedBurnedMs()
        return c.api.playback(
            itemId,
            PlaybackRequest(
                DeviceCaps.current, quality(), audioIndex, burnSubtitle,
                audioOffsetMs = sound.serverMs, subtitleOffsetMs = madeBurnedMs, forceTranscode = forced, previousSession = previous,
            ),
        )
    }

    private fun mediaItem(base: String, res: PlaybackInfo): MediaItem {
        // Sidecar subtitle files always come as WebVTT; when converting, the file's own text subtitles too.
        val subtitles = res.subtitleTracks
            .filter { it.kind == "text" && it.url != null && (res.converted || it.external) }
            .map { s ->
                MediaItem.SubtitleConfiguration.Builder(Uri.parse(joinUrl(base, s.url!!)))
                    .setMimeType(MimeTypes.TEXT_VTT)
                    .setLanguage(s.language)
                    .setLabel(subtitleLabel(s))
                    .setId(s.id)
                    .setSelectionFlags(if (s.forced) C.SELECTION_FLAG_FORCED else 0)
                    .build()
            }
        return MediaItem.Builder()
            .setUri(joinUrl(base, res.url))
            .setMimeType(if (res.converted) MimeTypes.APPLICATION_M3U8 else null)
            .setSubtitleConfigurations(subtitles)
            .build()
    }

    /** The current route's address, waiting a while for one to appear. */
    private suspend fun awaitRoute(): String? {
        c.connection.baseUrl?.let { return it }
        c.connection.reconnect()
        return withTimeoutOrNull(ROUTE_WAIT_MS) {
            c.connection.state.first { it.phase == Phase.Connected && it.route != null }.route?.baseUrl
        }
    }

    private fun restart(at: Double = startingAt ?: position()) {
        delayJob?.cancel()
        startJob?.cancel()
        startJob = viewModelScope.launch { start(at) }
    }

    /** Try again: from where it was going to start, as the player itself is still at 0 then. */
    fun retry() {
        if (_ui.value.item != null) return restart()
        startJob?.cancel()
        startJob = viewModelScope.launch { open(itemId, openedAt) }
    }

    // ---------- trouble ----------

    private fun handleError(e: PlaybackException) {
        val at = position()
        val duration = info?.duration ?: player.duration.takeIf { it > 0 && it != C.TIME_UNSET }?.let { it / 1000.0 }
        if (errorAtTheEnd(e.errorCode, at, duration)) {
            Log.i(TAG, "playback error ${e.errorCodeName} at ${at.toInt()} s of ${duration?.toInt()} s: taken as the end")
            pictureJob?.cancel()
            _ui.update { it.copy(loading = false, error = null, status = null) }
            onEnded()
            return
        }
        val recovery = recoveryFor(e.errorCode, info?.converted == true, forced)
        Log.w(TAG, "playback error ${e.errorCodeName}: ${e.message} -> $recovery")
        if (recovery == Recovery.Fail || retries >= MAX_RETRIES) {
            _ui.update { it.copy(loading = false, error = "This can't be played: ${e.errorCodeName.removePrefix("ERROR_CODE_").lowercase().replace('_', ' ')}") }
            return
        }
        retries++
        when (recovery) {
            Recovery.Convert -> convertInstead(at, noPicture = false)
            Recovery.Reconnect -> {
                _ui.update { it.copy(status = "Reconnecting…") }
                startJob?.cancel()
                startJob = viewModelScope.launch {
                    // A new route, or Reelhouse coming back (e.g. after a restart): try for a while before giving up.
                    for ((n, wait) in RECONNECT_WAITS_MS.withIndex()) {
                        c.connection.reconnect()
                        delay(wait)
                        if (start(at, quiet = n < RECONNECT_WAITS_MS.lastIndex)) return@launch
                    }
                }
            }
            Recovery.Restart -> restart(at)
            Recovery.Fail -> Unit
        }
    }

    /**
     * The phone can't play the file as it is ([noPicture]: it plays the sound but shows no picture), so the server
     * converts it instead. A download is the original file: offline there's nothing more to try.
     */
    private fun convertInstead(at: Double, noPicture: Boolean) {
        pictureJob?.cancel()
        if (info?.mode == MODE_DOWNLOAD && c.connection.baseUrl == null) {
            player.pause()
            val what = if (noPicture) "show the downloaded file's picture" else "play the downloaded file as it is"
            _ui.update { it.copy(loading = false, error = "This device can't $what. Connect to Reelhouse and it's converted while you watch.") }
            return
        }
        forced = true
        val what = if (noPicture) "show this file's picture" else "play the file as it is"
        _ui.update { it.copy(status = "This device can't $what; converting…") }
        restart(at)
    }

    /** Watches a file played as it is for its first frame, and converts it if none comes ([PictureWatch]). */
    private fun watchPicture(expected: Boolean) {
        pictureJob?.cancel()
        pictureShown = false
        if (!expected) return
        val watch = PictureWatch(PICTURE_WAIT_MS)
        pictureJob = viewModelScope.launch {
            while (!pictureShown) {
                delay(PICTURE_CHECK_MS)
                // Frames are only drawn while there's a surface to draw on (the player is on screen).
                val onScreen = player.isPlaying && player.surfaceSize.width > 0
                if (!pictureShown && watch.noPicture(onScreen, player.currentPosition)) {
                    Log.w(TAG, "no picture after ${PICTURE_WAIT_MS / 1000} s of playing item $itemId as it is -> convert")
                    convertInstead(position(), noPicture = true)
                    return@launch
                }
            }
        }
    }

    // ---------- the end, and what's next ----------

    private fun onEnded() {
        if (!endedReported) {
            endedReported = true
            report(PlayState.Ended)
        }
        val next = info?.next
        if (next == null) {
            _ui.update { it.copy(finished = true) }
            return
        }
        // Up next from the end credits carries on counting, now as at any end: there are no credits left to watch, so
        // its other button is Cancel, which leaves, as Back does (audit of 30 November: "Watch credits" here left the
        // player on the ended picture). Otherwise it starts now.
        if (countdownJob?.isActive == true) _ui.update { it.copy(upNextFromCredits = false) }
        else startUpNext(next, fromCredits = false)
    }

    /**
     * The next episode, with a countdown to playing it. From the end credits ([fromCredits]) it counts only while
     * playing (or once the file has ended), and "Watch credits" puts it away ([watchCredits]).
     */
    private fun startUpNext(next: Item, fromCredits: Boolean) {
        if (countdownJob?.isActive == true) return
        countdownJob = viewModelScope.launch {
            var left = UP_NEXT_SECONDS
            _ui.update { it.copy(upNext = next, countdown = left, upNextFromCredits = fromCredits) }
            while (true) {
                delay(1000)
                if (scrubbing) continue // the seek bar is being dragged: where to is the viewer's say
                if (fromCredits && !player.isPlaying && player.playbackState != Player.STATE_ENDED) continue
                left--
                if (left <= 0) break
                _ui.update { it.copy(countdown = left) }
            }
            playNext()
        }
    }

    /** The viewer is dragging the seek bar (the screen says): Up next's countdown waits meanwhile. */
    @Volatile private var scrubbing = false

    fun setScrubbing(on: Boolean) {
        scrubbing = on
    }

    private fun stopUpNext() {
        countdownJob?.cancel()
        _ui.update { it.copy(upNext = null, upNextFromCredits = false) }
    }

    fun playNext() {
        goTo((_ui.value.upNext ?: info?.next ?: return).id)
    }

    /** ⏮: the episode before. */
    fun playPrevious() {
        goTo((info?.prev ?: return).id)
    }

    private fun goTo(id: Long) {
        countdownJob?.cancel()
        _ui.update { it.copy(upNext = null, upNextFromCredits = false) }
        startJob?.cancel()
        // Episodes that follow on start from the beginning, whatever position they were left at.
        startJob = viewModelScope.launch { open(id, 0.0) }
    }

    /** What a headset's or keyboard's next and previous do, as on the web: the episode beside this one, else a chapter. */
    fun skipNext() {
        if (info?.next != null) playNext() else skipChapter(forward = true)
    }

    fun skipPrevious() {
        if (info?.prev != null) playPrevious() else skipChapter(forward = false)
    }

    /** Up next at the very end put away: the player leaves. */
    fun cancelUpNext() {
        countdownJob?.cancel()
        _ui.update { it.copy(upNext = null, finished = true) }
    }

    /** Up next from the credits put away: the credits play, and the episode ends as usual. */
    fun watchCredits() {
        dismissed += "credits"
        stopUpNext()
        showSegment(null)
    }

    // ---------- Skip intro, and Up next at the end credits ----------

    /** What players do at an intro and the credits: as the server says (Settings → Intros & credits). */
    private fun markerModes(): MarkerDefaults = c.connection.serverDefaults.value?.markers ?: MarkerDefaults()

    /** Seconds to add to the player's position for the film's (a converted stream with a copied picture). */
    private fun timeShift(): Double = info?.takeIf { it.converted }?.timelineStart ?: 0.0

    private fun filmPosition(): Double = position() + timeShift()

    private fun seekFilm(t: Double) = player.seekTo(((t - timeShift()).coerceAtLeast(0.0) * 1000).toLong())

    /** Twice a second: the button (or Up next) for the intro or credits playing now, as the server says. */
    private fun checkSegment() {
        val list = markers
        if (list.isEmpty() || info == null || _ui.value.loading || player.playbackState == Player.STATE_IDLE) {
            if (list.isEmpty() && _ui.value.segment != null) showSegment(null)
            return
        }
        val t = filmPosition()
        undismiss(list, t, dismissed)
        val modes = markerModes()
        val seg = segmentAt(list, t, modes, dismissed)
        if (seg?.type == "intro" && modes.intro == "auto") {
            dismissed += "intro" // skipped once; going back before it brings it back
            seekFilm(seg.end)
            note("Skipped intro")
            showSegment(null)
            return
        }
        // Up next from the credits stays to the end of the file, unless the viewer goes back before the credits.
        val current = _ui.value.segment
        if (seg == null && _ui.value.upNextFromCredits && current?.type == "credits" && t >= current.start - 0.5) return
        showSegment(seg)
    }

    private fun showSegment(seg: Segment?) {
        if (seg == _ui.value.segment) return
        if (_ui.value.upNextFromCredits && seg?.type != "credits") stopUpNext()
        _ui.update { it.copy(segment = seg) }
        val next = info?.next
        if (seg?.type == "credits" && next != null) startUpNext(next, fromCredits = true)
        offerControls()
    }

    /**
     * The Skip button (or OK on it, or a phone): past the intro; at the credits, the next episode, or the end of this
     * one (it counts as watched). [type]: the kind the phone saw, which must still be showing. False when nothing is.
     */
    fun skipSegment(type: String? = _ui.value.segment?.type): Boolean {
        val seg = _ui.value.segment ?: return false
        if (type != seg.type) return false
        when {
            seg.type == "intro" -> {
                seekFilm(seg.end)
                showSegment(null)
                report(if (player.playWhenReady) PlayState.Playing else PlayState.Paused)
            }
            info?.next != null -> playNext()
            else -> {
                player.pause()
                if (!endedReported) {
                    endedReported = true
                    report(PlayState.Ended)
                }
                _ui.update { it.copy(segment = null, finished = true) }
            }
        }
        return true
    }

    /** Back on a TV while the Skip button shows: put away for this intro or these credits. */
    fun dismissSegment() {
        val seg = _ui.value.segment ?: return
        if (seg.type == "credits" && _ui.value.upNextFromCredits) return watchCredits()
        dismissed += seg.type
        showSegment(null)
    }

    /** Left and right on a TV while the Skip button has the focus: the player still winds on and back. */
    fun seekBy(seconds: Int) {
        player.seekTo((player.currentPosition + seconds * 1000L).coerceAtLeast(0))
    }

    fun togglePlay() {
        if (player.isPlaying) player.pause() else player.play()
    }

    // ---------- menus ----------

    fun audioChoices(): List<Choice> {
        val i = info ?: return emptyList()
        if (i.converted) {
            return i.audioTracks.map { a ->
                Choice(audioLabel(a), selected = a.index == i.audioIndex) {
                    if (a.index != i.audioIndex) {
                        chooseAudio(a.index)
                        restart()
                    }
                }
            }
        }
        // Playing the file itself: the phone switches between its audio tracks, unless it can't decode one.
        val groups = player.currentTracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
        val file = fileAudio(groups.size)
        return groups.mapIndexed { k, g ->
            val playable = g.isTrackSupported(0)
            val track = file?.get(k)
            Choice(track?.let(::audioLabel) ?: formatLabel(g.getTrackFormat(0), k), selected = g.isSelected, note = if (playable) null else "converted") {
                chooseAudio(track?.index ?: i.audioTracks.getOrNull(k)?.index)
                if (playable) {
                    select(g)
                    settleDelays()
                } else {
                    restart()
                }
            }
        }
    }

    /**
     * The sound tracks of the file being played as it is, in its order, as the server lists them (for a download, as
     * when it was downloaded): null unless there are as many as the player found ([found]).
     */
    private fun fileAudio(found: Int): List<AudioTrack>? {
        val i = info ?: return null
        val list = i.audioTracks.ifEmpty {
            _ui.value.item?.media?.audio.orEmpty().map { AudioTrack(it.index ?: return null, it.codec, it.channels, it.language, it.title, it.isDefault) }
        }
        return list.takeIf { it.size == found }
    }

    /** A sound track picked (the menu, or a phone): kept for this film, with the delay it had. */
    private fun chooseAudio(index: Int?) {
        audioPicked = true
        audioIndex = index
        if (index != null) remember(choices.copy(audio = index))
        wantSoundDelay(keptSoundDelay())
    }

    private fun remember(chosen: ItemChoices) {
        choices = chosen
        c.itemPrefs.set(itemId, chosen)
    }

    /**
     * The subtitle tracks to offer. Media3 adds an empty CEA-608 closed-caption track to every HLS stream without
     * caption declarations; Reelhouse's conversions never carry captions, so it's left out there.
     */
    private fun textGroups(): List<Tracks.Group> = player.currentTracks.groups.filter { g ->
        g.type == C.TRACK_TYPE_TEXT && !(info?.converted == true && isClosedCaption(g.getTrackFormat(0)))
    }

    private fun isClosedCaption(f: Format) =
        listOfNotNull(f.sampleMimeType, f.codecs).any { it.contains("cea-608") || it.contains("cea-708") }

    fun subtitleChoices(): List<Choice> {
        val i = info ?: return emptyList()
        val texts = textGroups()
        val burned = i.burnSubtitle
        val list = mutableListOf<Choice>()
        list += Choice("Off", selected = burned == null && texts.none { it.isSelected }) {
            subtitleWish = SubtitleWish(off = true, language = null, label = null)
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
            if (burned != null) {
                burnSubtitle = null
                restart()
            }
        }
        texts.forEachIndexed { k, g ->
            val label = textTrackLabel(g, k)
            list += Choice(label, selected = burned == null && g.isSelected) {
                subtitleWish = SubtitleWish(off = false, language = g.getTrackFormat(0).language, label = label)
                if (burned != null) {
                    burnSubtitle = null
                    restart()
                }
                select(g)
            }
        }
        if (i.converted) {
            // Picture-based subtitles (e.g. PGS) can only be drawn into the converted video.
            i.subtitleTracks.filter { it.kind == "image" }.forEach { s ->
                list += Choice(subtitleLabel(s), selected = burned == s.streamIndex, note = "burned in") {
                    if (burned != s.streamIndex) {
                        burnSubtitle = s.streamIndex
                        restart()
                    }
                }
            }
        }
        return list
    }

    // ---------- delays ----------

    private fun keptSoundDelay(): Int = audioIndex?.let { choices.audioDelay[it.toString()] } ?: 0

    private fun wantSoundDelay(ms: Int) {
        soundDelayMs = ms
        _ui.update { it.copy(soundDelayMs = ms) }
    }

    private fun makeSound(sound: SoundDelay) {
        madeSound = sound
        clockMs = syncMs + sound.clockMs
    }

    /** The sound track playing, as the file numbers it. */
    private fun playingAudio(): Int? {
        val i = info ?: return null
        if (i.converted) return i.audioIndex
        val groups = player.currentTracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
        return fileAudio(groups.size)?.getOrNull(groups.indexOfFirst { it.isSelected })?.index ?: i.audioIndex
    }

    /** This film's sound later (or, negative, earlier), for the sound track playing: both are kept, as on the web. */
    fun setSoundDelay(ms: Int) {
        val i = info ?: return
        val limit = if (c.connection.baseUrl == null) AvSync.MAX_MS else i.offsetLimits.audioMs
        val v = ms.coerceIn(-limit, limit)
        if (v == soundDelayMs) return
        playingAudio()?.let { index ->
            audioIndex = index
            remember(choices.copy(audio = index, audioDelay = withDelay(choices.audioDelay, index.toString(), v)))
        }
        wantSoundDelay(v)
        settleDelays()
    }

    /** What the subtitles showing are called in [choices]: the server's id, else the file's own; null with none on. */
    private fun subtitleKey(): String? {
        val i = info ?: return null
        i.burnSubtitle?.let { return "s$it" }
        val texts = textGroups()
        val k = texts.indexOfFirst { it.isSelected }
        if (k < 0) return null
        val f = texts[k].getTrackFormat(0)
        return (serverTrack(f) ?: fileSubtitles(texts)[k])?.id ?: f.id?.substringAfterLast(':') ?: "text$k"
    }

    /** The subtitles showing (or none) have changed, or their delay: the player's thread and the screen hear of it. */
    private fun showSubtitleDelay() {
        val ms = subtitleKey()?.let { choices.subDelay[it] ?: 0 }
        textDelayMs = if (info?.burnSubtitle == null) ms ?: 0 else 0
        _ui.update { it.copy(subtitleDelayMs = ms) }
    }

    /** The subtitles showing later (or, negative, earlier): at once, or by the server when they're burned in. */
    fun setSubtitleDelay(ms: Int) {
        val key = subtitleKey() ?: return
        val limit = info?.offsetLimits?.subtitleMs ?: return
        remember(choices.copy(subDelay = withDelay(choices.subDelay, key, ms.coerceIn(-limit, limit))))
        showSubtitleDelay()
        settleDelays()
    }

    private fun wantedBurnedMs(): Int = burnSubtitle?.let { choices.subDelay["s$it"] } ?: 0

    /**
     * After a change of delay: the player's clock at once, as far as it goes; where the server has a part in it, the
     * film starts again here once the pressing has stopped.
     */
    private fun settleDelays() {
        delayJob?.cancel()
        val sound = splitSoundDelay(soundDelayMs, canConvert = c.connection.baseUrl != null)
        if (sound.serverMs == madeSound.serverMs) makeSound(sound)
        if (sound.serverMs == madeSound.serverMs && wantedBurnedMs() == madeBurnedMs) return
        delayJob = viewModelScope.launch {
            delay(DELAY_SETTLE_MS)
            delayJob = null
            restart()
        }
    }

    fun setTimeRemaining(on: Boolean) {
        c.prefs.timeRemaining = on
        _ui.update { it.copy(timeRemaining = on) }
    }

    /** The player's own volume, from ⚙: heard at once, and kept for everything played on this device. */
    fun setLevel(percent: Int) = volume.setHere(percent)

    private fun volumeChanged() {
        _ui.update { it.copy(level = volume.level, muted = volume.muted) }
        offerControls()
    }

    /** Heard at once, and kept for everything played on this device. */
    fun setShape(settings: VolumeSettings) {
        val kept = shaping.set(player, settings)
        _ui.update { it.copy(shape = kept) }
    }

    // ---------- quality, names ----------

    fun qualityChoices(): List<Choice> {
        if (info?.mode == MODE_DOWNLOAD) return listOf(Choice("Downloaded copy (original)", selected = true) {})
        val current = info?.quality
        return offeredQualities(qualities, info?.qualities.orEmpty()).map { q ->
            Choice(q.label, selected = q.id == current) {
                if (q.id != current) {
                    c.prefs.setQuality(atHome(), q.id)
                    restart()
                }
            }
        }
    }

    fun qualityLabel(): String? = info?.quality?.let { id -> qualities.firstOrNull { it.id == id }?.label }

    /** Changes the phone's picture and sound sync; it takes effect at once and is kept for every video. */
    fun setSync(ms: Int) {
        val v = AvSync.clamp(ms)
        syncMs = v
        clockMs = v + madeSound.clockMs
        c.prefs.avSyncMs = v
        _ui.update { it.copy(syncMs = v) }
    }

    /** A subtitle track's name: the server's (language, title, forced, file) when it came from the server's list. */
    private fun textTrackLabel(g: Tracks.Group, k: Int): String {
        val f = g.getTrackFormat(0)
        return (serverTrack(f) ?: fileSubtitles(textGroups()).getOrNull(k))?.let(::subtitleLabel) ?: f.label ?: formatLabel(f, k)
    }

    /**
     * The server's entries for the subtitles in a file played as it is, beside the player's own ([texts]): null for the
     * ones the server handed over itself, and for all of them unless the two lists go together (as many, and in the same
     * languages).
     */
    private fun fileSubtitles(texts: List<Tracks.Group>): List<SubtitleTrack?> {
        val own = texts.map { it.getTrackFormat(0) }.map { f -> f.takeIf { serverTrack(it) == null } }
        val listed = info?.subtitleTracks.orEmpty().filter { !it.external }
        val none = List<SubtitleTrack?>(texts.size) { null }
        if (own.count { it != null } != listed.size) return none
        val left = listed.iterator()
        val paired = own.map { if (it == null) null else left.next() }
        val fits = own.zip(paired).all { (f, s) ->
            f?.language == null || s?.language == null || Util.normalizeLanguageCode(s.language) == f.language
        }
        return if (fits) paired else none
    }

    /** The server's entry for a subtitle track it handed over (a sidecar file, or one converted to WebVTT). */
    private fun serverTrack(f: Format): SubtitleTrack? {
        val id = f.id ?: return null
        return info?.subtitleTracks?.firstOrNull { s -> id == s.id || id.endsWith(":${s.id}") }
    }

    /** Re-applies the picked subtitles to the current tracks (see [subtitleWish]). */
    private fun applySubtitleWish() {
        val wish = subtitleWish ?: return
        val params = player.trackSelectionParameters
        if (wish.off) {
            if (!params.disabledTrackTypes.contains(C.TRACK_TYPE_TEXT)) {
                player.trackSelectionParameters = params.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
            }
            return
        }
        val texts = textGroups()
        if (texts.isEmpty() || texts.any { it.isSelected && it.getTrackFormat(0).language == wish.language }) return
        val match = texts.withIndex().firstOrNull { (k, g) -> textTrackLabel(g, k) == wish.label }?.value
            ?: texts.firstOrNull { it.getTrackFormat(0).language == wish.language && wish.language != null }
            ?: return
        select(match)
    }

    /** Settings → Languages as the server last said it (older servers and offline: today's behaviour). */
    private fun languageDefaults() = c.connection.serverDefaults.value

    private fun subtitlePrefs(): SubtitlePrefs =
        languageDefaults()?.subtitles?.let { SubtitlePrefs(it.mode, it.codes) } ?: SubtitlePrefs()

    /** Before a file is handed to the player: Android's caption setting may turn subtitles on, unless they start off. */
    private fun followLanguages() {
        player.trackSelectionParameters = followCaptionSetting(
            player.trackSelectionParameters, subtitlePrefs().mode != "off", captionLanguages, captionRoles,
        )
    }

    /**
     * Once a file's tracks are known, with nothing picked in the player: its sound track as the server chose it (the
     * preferred language's: Media3 starts a file played as it is on its default one; a download, with no server
     * answer, by the language's codes), then its subtitles as Settings → Languages says ([subtitleToShow]). Media3
     * is told not to follow a file's default or forced flags ([subtitlesOffAtFirst]); forced ones go on only when
     * they're believed, and the tracks the server hands over carry its own decision.
     */
    private fun pickTracks() {
        val i = info ?: return
        val audioGroups = player.currentTracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
        val codes = languageDefaults()?.audio?.codes.orEmpty()
        val inPreferred = { g: Tracks.Group -> inCodes(g.getTrackFormat(0).language, codes) }
        val chosen = audioIndex?.let { index -> fileAudio(audioGroups.size)?.indexOfFirst { it.index == index } }
        val wanted = when {
            i.converted -> null // the server converts the track it chose
            chosen != null -> audioGroups.getOrNull(chosen) // picked in the player, now or the last time
            i.mode != MODE_DOWNLOAD -> audioGroups.getOrNull(i.audioTracks.indexOfFirst { it.index == i.audioIndex })
            codes.isEmpty() || audioGroups.any { it.isSelected && inPreferred(it) } -> null
            else -> audioGroups.firstOrNull(inPreferred)
        }
        if ((!audioPicked || chosen != null) && wanted != null && !wanted.isSelected && wanted.isTrackSupported(0)) {
            Log.i(TAG, "sound track: ${wanted.getTrackFormat(0).language}")
            select(wanted)
        }
        val audioLanguage = wanted?.getTrackFormat(0)?.language
            ?: i.audioTracks.firstOrNull { it.index == i.audioIndex }?.language?.let(Util::normalizeLanguageCode)
            ?: audioGroups.firstOrNull { it.isSelected }?.getTrackFormat(0)?.language
        pickSubtitles(audioLanguage)
    }

    private fun pickSubtitles(audioLanguage: String?) {
        if (subtitleWish != null || burnSubtitle != null) return
        val texts = textGroups()
        if (texts.isEmpty() || texts.any { it.isSelected }) return
        val facts = texts.map { g ->
            val f = g.getTrackFormat(0)
            val s = serverTrack(f)
            TextTrackFacts(
                language = f.language,
                label = f.label,
                forced = f.selectionFlags and C.SELECTION_FLAG_FORCED != 0,
                isDefault = s?.isDefault ?: (f.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0),
                fromServer = s != null,
                sdh = f.roleFlags and C.ROLE_FLAG_DESCRIBES_MUSIC_AND_SOUND != 0 || sdhTitle(f.label) || sdhTitle(s?.title),
            )
        }
        val k = subtitleToShow(facts, audioLanguage, subtitlePrefs())
        if (k >= 0) {
            Log.i(TAG, "subtitles: ${facts[k].label ?: facts[k].language}")
            select(texts[k])
        }
    }

    private fun select(g: Tracks.Group) {
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(g.type, false)
            .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, 0))
            .build()
    }

    private fun formatLabel(f: Format, k: Int): String =
        listOfNotNull(
            f.label ?: languageName(f.language) ?: "Track ${k + 1}",
            f.sampleMimeType?.let(::codecName),
            channelsLabel(f.channelCount.takeIf { it != Format.NO_VALUE }),
        ).distinct().joinToString(" · ")

    // ---------- reporting, background, leaving ----------

    private fun position(): Double = player.currentPosition.coerceAtLeast(0) / 1000.0

    // ---------- chapters ----------

    /** The chapters of what's playing that are worth buttons ([usableChapters]); none for most files. */
    val chapters: List<Chapter> get() = usableChapters(info?.chapters)

    private var chapterNoteJob: Job? = null

    /** A few words at the top for a moment (a chapter's name, "Skipped intro"). */
    private fun note(text: String) {
        _ui.update { it.copy(chapterNote = text) }
        chapterNoteJob?.cancel()
        chapterNoteJob = viewModelScope.launch {
            delay(CHAPTER_NOTE_MS)
            _ui.update { it.copy(chapterNote = null) }
        }
    }

    /** To the next chapter, or back to the start of this one (the one before, just after a start), as on the web. */
    fun skipChapter(forward: Boolean) {
        val list = chapters
        if (list.isEmpty()) return
        val at = position()
        val target = if (forward) nextChapter(list, at) else previousChapter(list, at)
        if (target != null) player.seekTo((target.start * 1000).toLong())
        note(target?.let { chapterLabel(list, it.index) } ?: "This is the last chapter")
    }

    private fun duration(): Double? = info?.duration ?: player.duration.takeIf { it > 0 }?.let { it / 1000.0 }

    private fun report(state: PlayState) {
        val i = info ?: return
        val id = itemId
        val pos = position()
        val dur = duration()
        val fromDownload = i.mode == MODE_DOWNLOAD
        if (fromDownload) {
            // The phone's own record, for resuming offline.
            c.downloads.store.update(id) { it.copy(position = if (state == PlayState.Ended) 0.0 else pos) }
        }
        // Sent from the app's scope so a report made while leaving the player still goes out.
        c.scope.launch {
            val sent = runCatching { c.api.progress(id, pos, dur, state, i) }.isSuccess
            // Offline, a download's progress waits to be sent; the playing heartbeat isn't worth keeping.
            if (!sent && fromDownload && state != PlayState.Playing) {
                c.downloads.store.addReport(PendingReport(id, pos, dur, state.wire, System.currentTimeMillis()))
            }
        }
    }

    fun onBackground() {
        player.pause()
    }

    /**
     * Does a phone's command (the phone remote): null when done, else what went wrong. Reports at once, so the phone
     * shows the change rather than waiting for the next report.
     */
    private fun onRemoteCommand(cmd: RemoteCommand): String? {
        if (info == null && cmd.type != "next" && cmd.type != "previous") return "Nothing is playing yet"
        when (cmd.type) {
            "pause" -> player.pause()
            "resume" -> player.play()
            "seek" -> player.seekTo(((cmd.position ?: return "No position").coerceAtLeast(0.0) * 1000).toLong())
            "skip" -> player.seekTo(((position() + (cmd.seconds ?: return "No skip")).coerceAtLeast(0.0) * 1000).toLong())
            "next", "previous" -> {
                goTo(cmd.itemId ?: return "No episode to go to")
                return null
            }
            // The phone picks from what this player offered (offerControls): a place in the same lists the menus show.
            "audio" -> {
                val k = cmd.track?.removePrefix("a")?.toIntOrNull() ?: return "No such sound track"
                (audioChoices().getOrNull(k) ?: return "That sound track isn't here any more").onPick()
            }
            "subtitle" -> {
                val subs = subtitleChoices()
                val k = if (cmd.track == null) 0 else cmd.track.removePrefix("s").toIntOrNull()?.takeIf { it > 0 } ?: return "No such subtitles"
                (subs.getOrNull(k) ?: return "Those subtitles aren't here any more").onPick()
            }
            "volume" -> volume.setLevel(cmd.level ?: return "No volume")
            "mute" -> volume.setMuted(cmd.muted == true)
            // The Skip button here (Skip intro; at the credits, the next episode or the end of this one).
            "skip-segment" -> {
                val seg = _ui.value.segment ?: return "There's nothing to skip right now"
                if (cmd.segment != null && cmd.segment != seg.type) return "That has already ended"
                skipSegment(seg.type)
                if (seg.type == "credits") return null // on to the next episode, or leaving: reported there
            }
            else -> return "This device doesn't know that one yet"
        }
        report(if (player.playWhenReady) PlayState.Playing else PlayState.Paused)
        offerControls()
        return null
    }

    /**
     * What the phone may change while this plays: the audio and subtitle choices the menus show (ids: their places,
     * "a0"…, and "s1"… after Off), and the volume. Null before it has started.
     */
    private fun remoteControls(): RemoteControls? {
        if (info == null) return null
        val audio = audioChoices()
        val subs = subtitleChoices()
        val selectedSub = subs.indexOfFirst { it.selected }
        return RemoteControls(
            audio = audio.mapIndexed { k, a -> RemoteTrack("a$k", a.label) },
            audioId = audio.indexOfFirst { it.selected }.takeIf { it >= 0 }?.let { "a$it" },
            subtitles = subs.mapIndexedNotNull { k, s -> if (k == 0) null else RemoteTrack("s$k", s.label) },
            subtitleId = selectedSub.takeIf { it > 0 }?.let { "s$it" },
            volume = volume.level,
            muted = volume.muted,
            canPause = true,
            segment = _ui.value.segment?.let { RemoteSegment(it.type, next = it.type == "credits" && info?.next != null) },
        )
    }

    /** Tells Reelhouse (for the phone remote) what this player offers now, while it's the one on screen. */
    private fun offerControls() {
        if (c.remoteReceiver.player === remoteHandler) c.remoteReceiver.offer(remoteControls())
    }

    /** What plays here and where it's got to, for carrying on on another device; the player here stops. */
    fun handOver(): Pair<Long, Double>? {
        if (_ui.value.item == null) return null
        player.pause()
        return itemId to position()
    }

    override fun onCleared() {
        if (c.remoteReceiver.player === remoteHandler) {
            c.remoteReceiver.player = null
            c.remoteReceiver.offer(null) // nothing for the phone to change now
        }
        if (!endedReported) report(PlayState.Stopped)
        info?.sessionId?.let { sid -> c.scope.launch { runCatching { c.api.endSession(sid) } } }
        player.removeListener(listener)
        player.release()
    }

    companion object {
        private const val TAG = "Reelhouse"
        const val REPORT_EVERY_MS = 10_000L
        const val ROUTE_WAIT_MS = 20_000L
        val RECONNECT_WAITS_MS = listOf(2_000L, 4_000L, 8_000L, 12_000L)
        const val MAX_RETRIES = 3
        const val PICTURE_WAIT_MS = 3_000L
        const val PICTURE_CHECK_MS = 500L
        const val PICTURE_TIMING_EVERY_MS = 2_000L
        const val UP_NEXT_SECONDS = 10
        const val SEGMENT_CHECK_MS = 500L
        const val CHAPTER_NOTE_MS = 2_000L

        /** The server converts again this long after the last press, as the web player. */
        const val DELAY_SETTLE_MS = 900L
        const val MODE_DOWNLOAD = "download"

        /** Until the server's list (GET /api/qualities) arrives. */
        val DEFAULT_QUALITIES = listOf(
            Quality("original", "Original"),
            Quality("8m-1080", "1080p · 8 Mbps"),
            Quality("4m-720", "720p · 4 Mbps"),
            Quality("2m-720", "720p · 2 Mbps"),
            Quality("1500k-480", "480p · 1.5 Mbps"),
        )
    }
}

/** "AC3" for audio/ac3 and the like. */
fun codecName(mime: String): String? = when (mime) {
    MimeTypes.AUDIO_AAC -> "AAC"
    MimeTypes.AUDIO_AC3 -> "AC3"
    MimeTypes.AUDIO_E_AC3, MimeTypes.AUDIO_E_AC3_JOC -> "E-AC3"
    MimeTypes.AUDIO_DTS, MimeTypes.AUDIO_DTS_HD -> "DTS"
    MimeTypes.AUDIO_TRUEHD -> "TrueHD"
    MimeTypes.AUDIO_OPUS -> "Opus"
    MimeTypes.AUDIO_VORBIS -> "Vorbis"
    MimeTypes.AUDIO_FLAC -> "FLAC"
    MimeTypes.AUDIO_MPEG -> "MP3"
    MimeTypes.AUDIO_RAW -> "PCM"
    MimeTypes.APPLICATION_SUBRIP -> "SRT"
    MimeTypes.TEXT_SSA -> "SSA"
    MimeTypes.TEXT_VTT -> null
    MimeTypes.APPLICATION_PGS -> "PGS"
    else -> null
}
