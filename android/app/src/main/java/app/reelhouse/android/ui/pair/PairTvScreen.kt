package app.reelhouse.android.ui.pair

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.TextButton
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import app.reelhouse.android.AppContainer
import app.reelhouse.android.container
import app.reelhouse.android.data.api.ApiException
import app.reelhouse.android.data.pairing.HandoffCrypto
import app.reelhouse.android.data.pairing.PairTvLink
import app.reelhouse.android.data.pairing.TvHandoffMessage
import app.reelhouse.android.data.model.WaitingTv
import app.reelhouse.android.ui.components.Button
import app.reelhouse.android.ui.components.OutlinedButton
import app.reelhouse.android.ui.components.statusRowBar
import app.reelhouse.android.ui.theme.Palette
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Settings → Sign in a TV. Two ways:
 * - A TV showing a code under "Sign in with your phone" (server/devicecodes.js): the TVs waiting on this phone's
 *   network are listed to approve, or the code is typed. The TV has to reach Reelhouse for this (at home).
 * - Away from home, a TV under "Pair with your phone (away from home)": scans its QR code, makes a pairing for this
 *   account and sends it to the TV over the Wi-Fi they share (TvHandoff.kt), then follows it until the TV has used
 *   it. The pairing carries the app tunnel, so the TV needs no way to Reelhouse of its own.
 */
class PairTvViewModel(private val c: AppContainer, initial: String?) : ViewModel() {
    sealed interface Step {
        data object Approve : Step
        data object Scan : Step
        data class Confirm(val tv: PairTvLink) : Step
        data class Working(val message: String) : Step
        data class Done(val device: String, val approved: Boolean = false) : Step
    }

    var step by mutableStateOf<Step>(Step.Approve)
        private set

    /** TVs on this phone's network showing a code, while [Step.Approve] shows; null until the first look. */
    var waiting by mutableStateOf<List<WaitingTv>?>(null)
        private set
    private var watching: Job? = null
    var error by mutableStateOf<String?>(null)
        private set

    /** Each scan round, so the scanner starts over after a code that couldn't be used. */
    var round by mutableIntStateOf(0)
        private set

    init {
        if (initial != null) onScanned(initial) else watch()
    }

    /** Looks for waiting TVs every couple of seconds while the list shows. */
    private fun watch() {
        watching?.cancel()
        watching = viewModelScope.launch {
            while (step == Step.Approve) {
                runCatching { c.api.waitingTvs() }.onSuccess { waiting = it }
                delay(2000)
            }
        }
    }

    fun showList() {
        error = null
        step = Step.Approve
        watch()
    }

    fun scan() {
        watching?.cancel()
        error = null
        step = Step.Scan
        round++
    }

    /** Approves a listed TV ([tv]) or the one showing [code]. */
    fun approve(tv: WaitingTv? = null, code: String? = null) {
        if (step != Step.Approve) return
        error = null
        watching?.cancel()
        step = Step.Working(if (tv != null) "Approving ${tv.device}…" else "Approving the TV…")
        viewModelScope.launch {
            try {
                val done = c.api.approveTv(id = tv?.id, code = code)
                step = Step.Done(done.device, approved = true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                step = Step.Approve
                error = e.message
                watch()
            } catch (e: IOException) {
                step = Step.Approve
                error = "Reelhouse couldn't be reached: ${e.message ?: "network error"}"
                watch()
            } catch (e: Exception) { // an answer that isn't Reelhouse's (a Wi-Fi sign-in page): not a crash
                step = Step.Approve
                error = "Approving failed: ${e.message ?: e.javaClass.simpleName}"
                watch()
            }
        }
    }

    fun onScanned(text: String) {
        error = null
        try {
            step = Step.Confirm(PairTvLink.parse(text))
        } catch (e: IllegalArgumentException) {
            failed(
                if (PairTvLink.isPairTvLink(text)) e.message.orEmpty()
                else "That isn't a TV's code. On the TV, open Reelhouse and choose Pair with your phone (away from home).",
            )
        }
    }

    fun scanAgain() {
        error = null
        step = Step.Scan
        round++
    }

    private fun failed(message: String) {
        error = message
        step = Step.Scan
        round++
    }

    private class Refused(message: String) : Exception(message)

    fun pair(tv: PairTvLink) {
        step = Step.Working("Making a pairing code…")
        viewModelScope.launch {
            var id: String? = null
            try {
                val pairing = c.api.createPairing()
                id = pairing.id
                step = Step.Working("Sending it to ${tv.name}…")
                withContext(Dispatchers.IO) { send(tv, HandoffCrypto.sealMessage(tv.key, TvHandoffMessage(pairing.link, c.deviceName))) }
                val sent = id
                id = null // the TV has it now: cancelling would only pull it from under the TV
                step = Step.Working("${tv.name} is pairing…")
                step = Step.Done(waitUntilUsed(sent) ?: tv.name)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Refused) {
                failed(e.message.orEmpty())
            } catch (e: ApiException) {
                failed("Reelhouse didn't make a pairing code: ${e.message}")
            } catch (e: IOException) {
                failed(
                    if (id != null) "Couldn't reach ${tv.name}. Check that this phone is on the same Wi-Fi as the TV, then scan its code again."
                    else "Reelhouse couldn't be reached: ${e.message ?: "network error"}",
                )
            } catch (e: Exception) { // an answer that isn't Reelhouse's (a Wi-Fi sign-in page): not a crash
                failed("Pairing failed: ${e.message ?: e.javaClass.simpleName}")
            } finally {
                id?.let { unused -> c.scope.launch { runCatching { c.api.cancelPairing(unused) } } }
            }
        }
    }

    /** Hands the sealed pairing to the TV, straight over the home network (never the tunnel). */
    private fun send(tv: PairTvLink, body: String) {
        val client = c.http.newBuilder().connectTimeout(6, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).build()
        val req = Request.Builder().url(tv.url).post(body.toRequestBody("application/json".toMediaType())).build()
        client.newCall(req).execute().use { res ->
            when (res.code) {
                200 -> Unit
                403 -> throw Refused("${tv.name} didn't take it: its code has changed. Scan the code on the TV again.")
                else -> throw Refused("That isn't a TV waiting to pair (it answered ${res.code}). Scan the code on the TV again.")
            }
        }
    }

    /** The name the TV paired as, once it has used the code; null when Reelhouse doesn't say. */
    private suspend fun waitUntilUsed(id: String): String? {
        repeat(60) {
            val st = runCatching { c.api.pairingStatus(id) }.getOrNull()
            when (st?.status) {
                "used" -> return st.device
                "expired" -> throw Refused("The TV didn't finish pairing. Look at the TV: it says what went wrong.")
            }
            delay(2000)
        }
        throw Refused("The TV hasn't finished pairing yet. Look at the TV: it says if something went wrong.")
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PairTvScreen(link: String?, onBack: () -> Unit) {
    val context = LocalContext.current
    val c = context.container
    val vm = viewModel { PairTvViewModel(c, link) }
    val profile by c.store.profile.collectAsState()
    var cameraAllowed by remember {
        mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
    }
    var cameraRefused by remember { mutableStateOf(false) }
    val askCamera = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        cameraAllowed = granted
        cameraRefused = !granted
    }
    val step = vm.step
    LaunchedEffect(step) {
        if (!cameraAllowed && !cameraRefused && step is PairTvViewModel.Step.Scan) askCamera.launch(Manifest.permission.CAMERA)
    }

    val statusRow = statusRowBar()
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Sign in a TV") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") } },
                expandedHeight = statusRow.height,
                windowInsets = statusRow.insets,
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Palette.Background),
            )
        },
    ) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.widthIn(max = 420.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                when (step) {
                    PairTvViewModel.Step.Approve -> ApproveTvs(
                        waiting = vm.waiting,
                        account = profile?.user?.username,
                        onApprove = { vm.approve(tv = it) },
                        onCode = { vm.approve(code = it) },
                        onScan = vm::scan,
                    )
                    PairTvViewModel.Step.Scan -> {
                        Text(
                            "Away from home: on the TV, open Reelhouse and choose Pair with your phone (away from " +
                                "home). Then scan the code it shows. This phone must be on the same Wi-Fi as the TV.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = Palette.TextDim,
                            textAlign = TextAlign.Center,
                        )
                        Spacer(Modifier.height(20.dp))
                        if (cameraAllowed) {
                            Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(12.dp))) {
                                key(vm.round) { QrScanner(onResult = vm::onScanned, onError = { cameraRefused = true }, modifier = Modifier.fillMaxSize()) }
                            }
                        } else {
                            Text(
                                if (cameraRefused) "Without the camera, the TV's code can't be scanned." else "Reelhouse needs the camera to scan the TV's code.",
                                style = MaterialTheme.typography.bodyMedium,
                                textAlign = TextAlign.Center,
                            )
                            Spacer(Modifier.height(12.dp))
                            Button(onClick = { askCamera.launch(Manifest.permission.CAMERA) }) {
                                Icon(Icons.Filled.QrCodeScanner, contentDescription = null, modifier = Modifier.size(20.dp))
                                Spacer(Modifier.size(10.dp))
                                Text("Scan the TV's code")
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        TextButton(onClick = vm::showList) { Text("Back to TVs at home") }
                    }
                    is PairTvViewModel.Step.Confirm -> {
                        Text("Pair “${step.tv.name}”?", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                        Spacer(Modifier.height(12.dp))
                        Text(
                            "It will be signed in to ${profile?.serverName ?: "Reelhouse"} as ${profile?.user?.username ?: "you"}, " +
                                "like this phone, with your watch history. Only pair a TV that's in front of you.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = Palette.TextDim,
                            textAlign = TextAlign.Center,
                        )
                        Spacer(Modifier.height(24.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            OutlinedButton(onClick = vm::scanAgain) { Text("Cancel") }
                            Button(onClick = { vm.pair(step.tv) }) { Text("Pair") }
                        }
                    }
                    is PairTvViewModel.Step.Working -> {
                        Spacer(Modifier.height(24.dp))
                        CircularProgressIndicator()
                        Spacer(Modifier.height(12.dp))
                        Text(step.message, style = MaterialTheme.typography.bodyMedium, color = Palette.TextDim, textAlign = TextAlign.Center)
                    }
                    is PairTvViewModel.Step.Done -> {
                        Spacer(Modifier.height(24.dp))
                        Icon(Icons.Filled.CheckCircle, contentDescription = null, tint = Palette.Accent, modifier = Modifier.size(48.dp))
                        Spacer(Modifier.height(12.dp))
                        Text(
                            if (step.approved) "“${step.device}” is signing in. It shows Reelhouse in a moment." else "“${step.device}” is paired.",
                            style = MaterialTheme.typography.titleMedium,
                            textAlign = TextAlign.Center,
                        )
                        Spacer(Modifier.height(24.dp))
                        Button(onClick = onBack) { Text("Done") }
                    }
                }
                vm.error?.let {
                    Spacer(Modifier.height(16.dp))
                    Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
                }
            }
        }
    }
}

/** The TVs showing a code on this phone's network, each to approve, and a box for a code typed from a TV elsewhere. */
@Composable
private fun ApproveTvs(
    waiting: List<WaitingTv>?,
    account: String?,
    onApprove: (WaitingTv) -> Unit,
    onCode: (String) -> Unit,
    onScan: () -> Unit,
) {
    var code by rememberSaveable { mutableStateOf("") }
    Text(
        "On the TV, open Reelhouse (or Kodi with the Reelhouse add-on) and choose Sign in with your phone. It shows a " +
            "code: approve it here when it matches. The TV is signed in as ${account ?: "you"}, with your watch history.",
        style = MaterialTheme.typography.bodyMedium,
        color = Palette.TextDim,
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(20.dp))
    when {
        waiting == null -> CircularProgressIndicator(Modifier.size(28.dp))
        waiting.isEmpty() -> Text(
            "No TV on this network is showing a code yet.",
            style = MaterialTheme.typography.bodyMedium,
            textAlign = TextAlign.Center,
        )
        else -> waiting.forEach { tv ->
            Surface(color = Palette.Elevated2, shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp)) {
                Row(Modifier.padding(start = 16.dp, end = 10.dp, top = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(tv.device, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        Text(
                            tv.code,
                            style = MaterialTheme.typography.headlineSmall,
                            fontFamily = FontFamily.Monospace,
                            letterSpacing = 2.sp,
                            modifier = Modifier.semantics { contentDescription = "Code ${tv.code.toList().joinToString(" ")}" },
                        )
                    }
                    Button(onClick = { onApprove(tv) }) { Text("Approve") }
                }
            }
        }
    }
    Spacer(Modifier.height(20.dp))
    Text("TV not listed (on another network)? Type its code:", style = MaterialTheme.typography.bodySmall, color = Palette.TextDim)
    Spacer(Modifier.height(6.dp))
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
            value = code,
            onValueChange = { code = it.uppercase().filter { ch -> ch.isLetterOrDigit() || ch == '-' || ch == ' ' }.take(9) },
            placeholder = { Text("ABC-123") },
            singleLine = true,
            textStyle = LocalTextStyle.current.copy(fontFamily = FontFamily.Monospace),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { if (code.count { it.isLetterOrDigit() } >= 6) onCode(code) }),
            modifier = Modifier.weight(1f),
        )
        Spacer(Modifier.size(10.dp))
        OutlinedButton(onClick = { onCode(code) }, enabled = code.count { it.isLetterOrDigit() } >= 6) { Text("Approve") }
    }
    Spacer(Modifier.height(24.dp))
    TextButton(onClick = onScan) {
        Icon(Icons.Filled.QrCodeScanner, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(Modifier.size(8.dp))
        Text("Away from home? Scan the TV's QR code")
    }
}
