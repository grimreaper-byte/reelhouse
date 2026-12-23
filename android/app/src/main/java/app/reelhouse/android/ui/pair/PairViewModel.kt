package app.reelhouse.android.ui.pair

import android.content.Context
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.reelhouse.android.AppContainer
import app.reelhouse.android.BuildConfig
import app.reelhouse.android.data.pairing.Discovery
import app.reelhouse.android.data.pairing.FoundServer
import app.reelhouse.android.data.pairing.HandoffCrypto
import app.reelhouse.android.data.pairing.Pairer
import app.reelhouse.android.data.pairing.TvCodeExpired
import app.reelhouse.android.data.pairing.TvCodeWait
import app.reelhouse.android.data.pairing.PairTvLink
import app.reelhouse.android.data.pairing.PairingException
import app.reelhouse.android.data.pairing.PairingLink
import app.reelhouse.android.data.pairing.TvHandoff
import app.reelhouse.android.data.pairing.TvHandoffMessage
import app.reelhouse.android.data.pairing.deviceAddresses
import app.reelhouse.android.data.pairing.homeAddress
import app.reelhouse.android.data.store.ServerProfile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException

class PairViewModel(private val c: AppContainer) : ViewModel() {
    enum class Mode { Choose, Scan, Code, Password, FromPhone, Looking, Servers, TvAddress, TvCode }

    /** The code a TV shows for a phone to scan ([Mode.FromPhone]): its reelhouse://pair-tv link and when it runs out. */
    data class TvCode(val link: String, val expiresAt: Long)

    var mode by mutableStateOf(Mode.Choose)
    var busy by mutableStateOf<String?>(null)
        private set
    var error by mutableStateOf<String?>(null)
    var tvCode by mutableStateOf<TvCode?>(null)
        private set

    private var handoff: TvHandoff? = null
    private var handoffJob: Job? = null

    /** The Reelhouses that answered on this network, to pick one of ([Mode.Servers]). */
    var servers by mutableStateOf<List<FoundServer>>(emptyList())
        private set
    /** The form [servers] is for ([Mode.Code] or [Mode.Password]); null for "Sign in with your phone". */
    private var pickFor: Mode? = null
    /** The Reelhouse a typed pairing code or password goes to; null when its address has to be typed too. */
    var formServer by mutableStateOf<FoundServer?>(null)
        private set
    /** The code this TV shows ([Mode.TvCode]), until a phone approves it. */
    var tvWait by mutableStateOf<TvCodeWait?>(null)
        private set
    /** What [Mode.Looking] says it's doing. */
    var looking by mutableStateOf("")
        private set
    private var tvJob: Job? = null

    fun show(m: Mode) {
        if (m != Mode.FromPhone) stopFromPhone()
        if (m != Mode.TvCode && m != Mode.Looking) stopTvCode()
        error = null
        mode = m
    }

    fun onScanned(text: String) {
        mode = Mode.Choose
        if (!PairingLink.isPairingLink(text)) {
            error = "That QR code isn't a Reelhouse pairing code."
            return
        }
        pairLink(text)
    }

    fun pairLink(text: String, message: String = "Pairing with Reelhouse…") = run(message) { c.pairer().pair(PairingLink.parse(text)) }

    fun pairCode(address: String, code: String) = run("Pairing with Reelhouse…") { c.pairer().pairWithCode(address, code) }

    fun signIn(address: String, username: String, password: String) =
        run("Signing in…") { c.pairer().signIn(address, username, password) }

    /**
     * A TV pairing from a phone (see TvHandoff.kt): listens on the home network and shows the code for the phone to
     * scan, for [HANDOFF_MS]. When the phone's pairing arrives, pairs with it as with a scanned code.
     */
    fun startFromPhone(context: Context) {
        stopFromPhone()
        error = null
        val app = context.applicationContext
        handoffJob = viewModelScope.launch {
            val address = withContext(Dispatchers.IO) { homeAddress(deviceAddresses(app)) }
            if (address == null) {
                mode = Mode.Choose
                error = "This TV isn't connected to a network. Connect it to Wi-Fi or a cable, then try again."
                return@launch
            }
            val key = HandoffCrypto.newKey()
            val h = try {
                withContext(Dispatchers.IO) { TvHandoff(key) { m -> viewModelScope.launch { fromPhone(m) } } }
            } catch (e: IOException) {
                mode = Mode.Choose
                error = "This TV couldn't wait for the phone: ${e.message}"
                return@launch
            }
            handoff = h
            h.start(viewModelScope)
            val link = PairTvLink("$address:${h.port}", key, c.deviceName).toUri()
            if (BuildConfig.DEBUG) Log.d("Reelhouse", "pair-tv code: $link")
            tvCode = TvCode(link, System.currentTimeMillis() + HANDOFF_MS)
            mode = Mode.FromPhone
            delay(HANDOFF_MS)
            stopFromPhone()
            mode = Mode.Choose
            error = "The code ran out after 10 minutes. Choose Pair with your phone (away from home) to show a new one."
        }
    }

    /**
     * "Sign in with your phone" (server/devicecodes.js): looks for Reelhouse on this network, then shows its code
     * for a phone (or the web app) to approve. With several, asks which; with none, asks for the address.
     */
    fun signInWithPhone() {
        stopFromPhone()
        stopTvCode()
        error = null
        looking = "Looking for Reelhouse on this network…"
        mode = Mode.Looking
        tvJob = viewModelScope.launch {
            val found = Discovery.lookOrNone()
            when (found.size) {
                0 -> {
                    mode = Mode.TvAddress
                    error = "Reelhouse didn't answer on this network. Type its address instead."
                }
                1 -> showTvCode(found[0].base, found[0].name)
                else -> {
                    servers = found
                    pickFor = null
                    mode = Mode.Servers
                }
            }
        }
    }

    /**
     * A [form] typed in ([Mode.Code] or [Mode.Password]): looks for Reelhouse on this network first, so its address
     * needn't be typed. With several, asks which; with none, the form asks for the address too.
     */
    fun findFor(form: Mode) {
        stopFromPhone()
        stopTvCode()
        error = null
        formServer = null
        looking = "Looking for Reelhouse on this network…"
        mode = Mode.Looking
        tvJob = viewModelScope.launch {
            val found = Discovery.lookOrNone()
            if (found.size > 1) {
                servers = found
                pickFor = form
                mode = Mode.Servers
                return@launch
            }
            formServer = found.firstOrNull()
            mode = form
            if (found.isEmpty()) error = "Reelhouse didn't answer on this network. Type its address too."
        }
    }

    /** One of [servers], picked. */
    fun pick(server: FoundServer) {
        val form = pickFor ?: return showTvCode(server.base, server.name)
        formServer = server
        show(form)
    }

    /** The form is for another Reelhouse than the one found: its address is typed too. */
    fun typeAddress() {
        formServer = null
        error = null
    }

    /**
     * Asks Reelhouse at [address] for a code and shows it until a phone approves it, then signs in. A code that
     * runs out is replaced by a new one, for as long as the screen shows.
     */
    fun showTvCode(address: String, name: String? = null) {
        stopTvCode()
        error = null
        looking = name?.let { "Asking $it for a code…" } ?: "Asking Reelhouse for a code…"
        mode = Mode.Looking
        tvJob = viewModelScope.launch {
            val pairer = c.pairer()
            val base = try {
                withContext(Dispatchers.IO) { pairer.reachable(address) }
            } catch (e: PairingException) {
                mode = Mode.TvAddress
                error = e.message
                return@launch
            }
            while (true) {
                val wait = try {
                    withContext(Dispatchers.IO) { pairer.startTvCode(base) }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    mode = Mode.TvAddress
                    error = when (e) {
                        is PairingException -> e.message
                        is IOException -> "Reelhouse couldn't be reached: ${e.message ?: "network error"}"
                        else -> "Reelhouse didn't give a code: ${e.message ?: e.javaClass.simpleName}"
                    }
                    return@launch
                }
                tvWait = wait
                mode = Mode.TvCode
                val profile = waitForApproval(pairer, wait) ?: continue // ran out: a new code
                c.notice.value = null
                c.store.save(profile) // the app switches to Home on its own
                return@launch
            }
        }
    }

    /** The profile once approved; null when the code ran out. Network hiccups are waited out. */
    private suspend fun waitForApproval(pairer: Pairer, wait: TvCodeWait): ServerProfile? {
        while (System.currentTimeMillis() < wait.expiresAt + 5_000) {
            delay(wait.intervalMs)
            try {
                withContext(Dispatchers.IO) { pairer.checkTvCode(wait) }?.let { return it }
            } catch (e: CancellationException) {
                throw e
            } catch (_: TvCodeExpired) {
                return null
            } catch (_: Exception) {
                // try again at the next look
            }
        }
        return null
    }

    fun stopTvCode() {
        tvJob?.cancel()
        tvJob = null
        tvWait = null
    }

    private fun fromPhone(message: TvHandoffMessage) {
        stopFromPhone()
        mode = Mode.Choose
        pairLink(message.link, if (message.from.isNotBlank()) "Pairing with Reelhouse (sent from ${message.from})…" else "Pairing with Reelhouse…")
    }

    fun stopFromPhone() {
        handoffJob?.cancel()
        handoffJob = null
        handoff?.close()
        handoff = null
        tvCode = null
    }

    override fun onCleared() {
        stopFromPhone()
        stopTvCode()
    }

    private fun run(message: String, block: suspend () -> ServerProfile) {
        if (busy != null) return
        busy = message
        error = null
        c.notice.value = null
        viewModelScope.launch {
            try {
                val profile = withContext(Dispatchers.IO) { block() }
                c.store.save(profile) // the app switches to Home on its own
            } catch (e: CancellationException) {
                throw e
            } catch (e: PairingException) {
                error = e.message
            } catch (e: IllegalArgumentException) {
                error = e.message
            } catch (e: IOException) {
                error = "Reelhouse couldn't be reached: ${e.message ?: "network error"}"
            } catch (e: Exception) {
                error = "Pairing failed: ${e.message ?: e.javaClass.simpleName}"
            } finally {
                busy = null
            }
        }
    }

    companion object {
        const val HANDOFF_MS = 10 * 60 * 1000L
    }
}
