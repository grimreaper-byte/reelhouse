package app.reelhouse.android.ui.pair

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Keyboard
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Smartphone
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.reelhouse.android.data.pairing.TvCodeWait
import app.reelhouse.android.data.pairing.FoundServer
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.material.icons.filled.QrCode2
import androidx.core.content.ContextCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import app.reelhouse.android.BuildConfig
import app.reelhouse.android.container
import app.reelhouse.android.data.pairing.PendingPairLink
import app.reelhouse.android.ui.common.RemoteTextBox
import app.reelhouse.android.ui.common.RemoteTextBoxHandle
import app.reelhouse.android.ui.common.startFocus
import app.reelhouse.android.ui.components.Button
import app.reelhouse.android.ui.components.OutlinedButton
import app.reelhouse.android.ui.theme.Palette
import kotlinx.coroutines.delay

/**
 * What's typed in the forms. Kept by the screen, as a form goes away while it's tried: one that fails comes back as it
 * was, to put right.
 */
private class Typed(address: String = "", username: String = "", password: String = "", code: String = "") {
    var address by mutableStateOf(address)
    var username by mutableStateOf(username)
    var password by mutableStateOf(password)
    var code by mutableStateOf(code)

    companion object {
        val Saver = listSaver<Typed, String>({ listOf(it.address, it.username, it.password, it.code) }, { Typed(it[0], it[1], it[2], it[3]) })
    }
}

@Composable
fun PairScreen() {
    val context = LocalContext.current
    val c = context.container
    val vm = viewModel { PairViewModel(c) }
    val notice by c.notice.collectAsState()
    val pending by c.pendingPairLink.collectAsState()
    val pendingTv by c.pendingPairTv.collectAsState()
    val typed = rememberSaveable(saver = Typed.Saver) { Typed() }
    fun leaveForm() {
        typed.password = ""
        typed.code = ""
        vm.show(PairViewModel.Mode.Choose)
    }

    // A TV's code scanned with the camera app before this phone is signed in: it needs a sign-in to send.
    LaunchedEffect(pendingTv) {
        if (pendingTv != null) {
            c.pendingPairTv.value = null
            vm.error = "To pair a TV, pair this phone first. Then open Settings → Sign in a TV and scan the TV's code."
        }
    }

    // A reelhouse://pair link opened from outside the app: anything can open one, so ask first.
    var asking by remember { mutableStateOf<PendingPairLink?>(null) }
    LaunchedEffect(pending) {
        pending?.let {
            c.pendingPairLink.value = null
            if (it.confirmed) vm.pairLink(it.link) else asking = it
        }
    }
    asking?.let { link ->
        AlertDialog(
            onDismissRequest = { asking = null },
            title = { Text("Pair with ${link.serverName?.let { "“$it”" } ?: "this Reelhouse"}?") },
            text = { Text("A pairing link was opened. Pair only if you made this code in your own Reelhouse.") },
            confirmButton = {
                TextButton(onClick = {
                    asking = null
                    vm.pairLink(link.link)
                }) { Text("Pair") }
            },
            dismissButton = { TextButton(onClick = { asking = null }) { Text("Cancel") } },
        )
    }

    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) vm.show(PairViewModel.Mode.Scan) else vm.error = "Without the camera, type the code instead."
    }
    fun startScan() {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            vm.show(PairViewModel.Mode.Scan)
        } else {
            cameraPermission.launch(Manifest.permission.CAMERA)
        }
    }

    BackHandler(enabled = vm.mode != PairViewModel.Mode.Choose && vm.busy == null) { leaveForm() }

    if (vm.mode == PairViewModel.Mode.Scan && vm.busy == null) {
        Box(Modifier.fillMaxSize()) {
            QrScanner(onResult = vm::onScanned, onError = { vm.show(PairViewModel.Mode.Choose); vm.error = it }, modifier = Modifier.fillMaxSize())
            Column(
                Modifier.align(Alignment.BottomCenter).safeDrawingPadding().padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Surface(color = Palette.Background.copy(alpha = 0.75f), shape = RoundedCornerShape(8.dp)) {
                    Text(
                        "Point the camera at the QR code in Reelhouse",
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
                Spacer(Modifier.height(12.dp))
                OutlinedButton(onClick = { vm.show(PairViewModel.Mode.Choose) }) { Text("Cancel") }
            }
        }
        return
    }

    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Column(Modifier.widthIn(max = 420.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            Text("Reelhouse", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.SemiBold, color = Palette.Accent)
            Spacer(Modifier.height(8.dp))
            Text("Pair this device with your Reelhouse", style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
            Spacer(Modifier.height(24.dp))

            notice?.let {
                Surface(color = Palette.Elevated2, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(it, modifier = Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium)
                }
                Spacer(Modifier.height(16.dp))
            }

            val busy = vm.busy
            if (busy != null) {
                CircularProgressIndicator()
                Spacer(Modifier.height(12.dp))
                Text(busy, style = MaterialTheme.typography.bodyMedium, color = Palette.TextDim)
            } else when (vm.mode) {
                PairViewModel.Mode.Choose, PairViewModel.Mode.Scan -> ChooseWay(
                    onScan = ::startScan,
                    onApprove = vm::signInWithPhone,
                    onPhone = { vm.startFromPhone(context) },
                    onCode = { vm.findFor(PairViewModel.Mode.Code) },
                    onPassword = { vm.findFor(PairViewModel.Mode.Password) },
                )
                PairViewModel.Mode.FromPhone -> vm.tvCode?.let { PhoneCode(it, onBack = { vm.show(PairViewModel.Mode.Choose) }) }
                PairViewModel.Mode.Looking -> {
                    CircularProgressIndicator()
                    Spacer(Modifier.height(12.dp))
                    Text(vm.looking, style = MaterialTheme.typography.bodyMedium, color = Palette.TextDim, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(8.dp))
                    TextButton(onClick = { vm.show(PairViewModel.Mode.Choose) }, modifier = Modifier.startFocus()) { Text("Back") }
                }
                PairViewModel.Mode.Servers -> ServerList(vm.servers, onPick = vm::pick, onBack = { vm.show(PairViewModel.Mode.Choose) })
                PairViewModel.Mode.TvAddress -> TvAddressForm(typed, onGo = { vm.showTvCode(it) }, onBack = ::leaveForm)
                PairViewModel.Mode.TvCode -> vm.tvWait?.let { ApproveCode(it, onBack = { vm.show(PairViewModel.Mode.Choose) }) }
                // A form of its own for each, so the focus starts again on the box to fill.
                PairViewModel.Mode.Code -> key(vm.formServer?.base) {
                    CodeForm(typed, vm.formServer, onPair = vm::pairCode, onTypeAddress = vm::typeAddress, onBack = ::leaveForm)
                }
                PairViewModel.Mode.Password -> key(vm.formServer?.base) {
                    PasswordForm(typed, vm.formServer, onSignIn = vm::signIn, onTypeAddress = vm::typeAddress, onBack = ::leaveForm)
                }
            }

            vm.error?.let {
                // Below the form, so on a TV it can be past the screen's edge: shown once the form has taken the focus.
                val view = remember { BringIntoViewRequester() }
                LaunchedEffect(it, vm.busy) {
                    repeat(3) { withFrameNanos { } }
                    view.bringIntoView()
                }
                Spacer(Modifier.height(16.dp))
                Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center, modifier = Modifier.bringIntoViewRequester(view))
            }
        }
    }
}

@Composable
private fun ChooseWay(onScan: () -> Unit, onApprove: () -> Unit, onPhone: () -> Unit, onCode: () -> Unit, onPassword: () -> Unit) {
    val hasCamera = LocalContext.current.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
    Text(
        if (hasCamera) {
            "In Reelhouse on a computer, open Your account → Apps and devices → Pair the Reelhouse app."
        } else {
            "Pair with a phone that already has Reelhouse, or with a code from Reelhouse on a computer (Your account → " +
                "Apps and devices → Pair the Reelhouse app)."
        },
        style = MaterialTheme.typography.bodyMedium,
        color = Palette.TextDim,
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(24.dp))
    if (hasCamera) {
        Button(onClick = onScan, modifier = Modifier.startFocus().fillMaxWidth(), height = 52.dp) {
            Icon(Icons.Filled.QrCodeScanner, contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.size(10.dp))
            Text("Scan the QR code")
        }
        Spacer(Modifier.height(12.dp))
        // Debug builds offer the TV's ways everywhere, so they can be tried on an emulator (which has a camera).
        if (BuildConfig.DEBUG) {
            OutlinedButton(onClick = onApprove, modifier = Modifier.fillMaxWidth(), height = 52.dp) {
                Icon(Icons.Filled.Smartphone, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.size(10.dp))
                Text("Sign in with your phone")
            }
            Spacer(Modifier.height(12.dp))
            OutlinedButton(onClick = onPhone, modifier = Modifier.fillMaxWidth(), height = 52.dp) {
                Icon(Icons.Filled.QrCode2, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.size(10.dp))
                Text("Pair with your phone (away from home)")
            }
            Spacer(Modifier.height(12.dp))
        }
    } else {
        // A TV: no camera, and nothing to tap a link on. At home it shows a code to approve on a phone; away from
        // home, a phone signed in to Reelhouse scans this TV's QR code and hands it a pairing over the Wi-Fi.
        Button(onClick = onApprove, modifier = Modifier.startFocus().fillMaxWidth(), height = 52.dp) {
            Icon(Icons.Filled.Smartphone, contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.size(10.dp))
            Text("Sign in with your phone")
        }
        Spacer(Modifier.height(12.dp))
        OutlinedButton(onClick = onPhone, modifier = Modifier.fillMaxWidth(), height = 52.dp) {
            Icon(Icons.Filled.QrCode2, contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.size(10.dp))
            Text("Pair with your phone (away from home)")
        }
        Spacer(Modifier.height(12.dp))
    }
    OutlinedButton(onClick = onCode, modifier = Modifier.fillMaxWidth(), height = 52.dp) {
        Icon(Icons.Filled.Keyboard, contentDescription = null, modifier = Modifier.size(20.dp))
        Spacer(Modifier.size(10.dp))
        Text("Type the code (at home)")
    }
    Spacer(Modifier.height(8.dp))
    TextButton(onClick = onPassword) { Text("Sign in with a password instead") }
}

/** The TV's code for a phone to scan, and how long it lasts. */
@Composable
private fun PhoneCode(code: PairViewModel.TvCode, onBack: () -> Unit) {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(code) {
        while (true) {
            now = System.currentTimeMillis()
            delay(1000)
        }
    }
    val left = ((code.expiresAt - now) / 1000).coerceAtLeast(0)
    Text(
        "On your phone, open Reelhouse → Settings → Sign in a TV → Away from home? Scan the TV's QR code, and scan " +
            "this code. The phone must be on the same Wi-Fi as this TV; the TV signs in to the account the phone uses.",
        style = MaterialTheme.typography.bodyMedium,
        color = Palette.TextDim,
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(20.dp))
    QrImage(code.link, description = "Code for the Reelhouse app on your phone", modifier = Modifier.size(260.dp))
    Spacer(Modifier.height(12.dp))
    Text("Works for ${left / 60}:${(left % 60).toString().padStart(2, '0')}", style = MaterialTheme.typography.bodySmall, color = Palette.TextDim)
    Spacer(Modifier.height(8.dp))
    TextButton(onClick = onBack, modifier = Modifier.startFocus()) { Text("Back") }
}

/** The code this TV shows for a phone (or the web app) to approve, while it waits. */
@Composable
private fun ApproveCode(wait: TvCodeWait, onBack: () -> Unit) {
    Text(
        "On your phone, open Reelhouse → Settings → Sign in a TV, and approve this code. Or in a web browser: " +
            "Reelhouse's Settings → Your account → Sign in a TV.",
        style = MaterialTheme.typography.bodyMedium,
        color = Palette.TextDim,
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(24.dp))
    Text(
        wait.code,
        style = MaterialTheme.typography.displayMedium,
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = 6.sp,
        color = Palette.Accent,
        modifier = Modifier.semantics { contentDescription = "Code ${wait.code.toList().joinToString(" ")}" },
    )
    Spacer(Modifier.height(16.dp))
    Row(verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
        Spacer(Modifier.size(10.dp))
        Text("Waiting for your phone · ${wait.serverName ?: "Reelhouse"}", style = MaterialTheme.typography.bodySmall, color = Palette.TextDim)
    }
    Spacer(Modifier.height(16.dp))
    TextButton(onClick = onBack, modifier = Modifier.startFocus()) { Text("Back") }
}

/** Several Reelhouses answered on this network: which one. */
@Composable
private fun ServerList(servers: List<FoundServer>, onPick: (FoundServer) -> Unit, onBack: () -> Unit) {
    Text("More than one Reelhouse answered on this network. Which one?", style = MaterialTheme.typography.bodyMedium, color = Palette.TextDim, textAlign = TextAlign.Center)
    Spacer(Modifier.height(16.dp))
    servers.forEachIndexed { i, s ->
        OutlinedButton(onClick = { onPick(s) }, modifier = (if (i == 0) Modifier.startFocus() else Modifier).fillMaxWidth(), height = 56.dp) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(s.name)
                Text(s.base.removePrefix("http://"), style = MaterialTheme.typography.bodySmall, color = Palette.TextDim)
            }
        }
        Spacer(Modifier.height(10.dp))
    }
    TextButton(onClick = onBack) { Text("Back") }
}

/** Nothing answered on this network: Reelhouse's address, typed, to show the code from. */
@Composable
private fun TvAddressForm(typed: Typed, onGo: (String) -> Unit, onBack: () -> Unit) {
    Text(
        "Type Reelhouse's address (as you'd type it in a web browser at home). This TV then shows a code to approve on your phone.",
        style = MaterialTheme.typography.bodyMedium,
        color = Palette.TextDim,
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(16.dp))
    AddressField(typed, onDone = { if (typed.address.isNotBlank()) onGo(typed.address) })
    Spacer(Modifier.height(16.dp))
    Button(onClick = { onGo(typed.address) }, enabled = typed.address.isNotBlank(), modifier = Modifier.fillMaxWidth(), height = 48.dp) {
        Text("Show the code")
    }
    TextButton(onClick = onBack) { Text("Back") }
}

private fun found(server: FoundServer) = "Found ${server.name} (${server.base.removePrefix("http://")}) on this network."

/** A pairing code typed in: for the Reelhouse found on this network ([server]), or with its address typed too. */
@Composable
private fun CodeForm(typed: Typed, server: FoundServer?, onPair: (String, String) -> Unit, onTypeAddress: () -> Unit, onBack: () -> Unit) {
    val address = server?.base ?: typed.address
    val ready = address.isNotBlank() && typed.code.count { it.isLetterOrDigit() } >= 8
    val codeFirst = remember { address.isNotBlank() }
    val codeBox = remember { RemoteTextBoxHandle() }
    Text(
        if (server != null) {
            "${found(server)} Enter the code shown under the QR code."
        } else {
            "On the same network as Reelhouse, enter its address and the code shown under the QR code."
        },
        style = MaterialTheme.typography.bodyMedium,
        color = Palette.TextDim,
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(16.dp))
    if (server == null) {
        AddressField(typed, first = !codeFirst, next = codeBox)
        Spacer(Modifier.height(8.dp))
    }
    RemoteTextBox("Pairing code", Modifier.startFocusIf(codeFirst).fillMaxWidth(), example = "XXXX-XXXX", handle = codeBox) { box ->
    OutlinedTextField(
        interactionSource = interactions,
        value = typed.code,
        onValueChange = { typed.code = it.uppercase().filter { ch -> ch.isLetterOrDigit() || ch == '-' || ch == ' ' }.take(12) },
        label = { Text("Pairing code") },
        placeholder = { Text("XXXX-XXXX") },
        singleLine = true,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
        keyboardActions = doneThen { if (ready) onPair(address, typed.code) },
        modifier = Modifier.fillMaxWidth().then(box),
    )
    }
    Spacer(Modifier.height(16.dp))
    Button(onClick = { onPair(address, typed.code) }, enabled = ready, modifier = Modifier.fillMaxWidth(), height = 48.dp) {
        Text("Pair")
    }
    if (server != null) TextButton(onClick = onTypeAddress) { Text("Type the address instead") }
    TextButton(onClick = onBack) { Text("Back") }
}

/** A username and password: for the Reelhouse found on this network ([server]), or with its address typed too. */
@Composable
private fun PasswordForm(
    typed: Typed,
    server: FoundServer?,
    onSignIn: (String, String, String) -> Unit,
    onTypeAddress: () -> Unit,
    onBack: () -> Unit,
) {
    val address = server?.base ?: typed.address
    val ready = address.isNotBlank() && typed.username.isNotBlank() && typed.password.isNotEmpty()
    // With a remote: the first box still to fill, or the password when a sign-in has failed.
    val addressFirst = remember { address.isBlank() }
    val usernameFirst = remember { !addressFirst && typed.username.isBlank() }
    val usernameBox = remember { RemoteTextBoxHandle() }
    val passwordBox = remember { RemoteTextBoxHandle() }
    Text(
        (if (server != null) "${found(server)} " else "") +
            "Signing in with a password works at this address only. Pairing with the QR code also lets the app reach Reelhouse away from home.",
        style = MaterialTheme.typography.bodyMedium,
        color = Palette.TextDim,
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(16.dp))
    if (server == null) {
        AddressField(typed, first = addressFirst, next = usernameBox)
        Spacer(Modifier.height(8.dp))
    }
    RemoteTextBox("Username", Modifier.startFocusIf(usernameFirst).fillMaxWidth(), handle = usernameBox) { box ->
    OutlinedTextField(
        typed.username, { typed.username = it }, label = { Text("Username") }, singleLine = true, interactionSource = interactions,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
        keyboardActions = KeyboardActions(onNext = { goOnTo(passwordBox) }),
        modifier = Modifier.fillMaxWidth().then(box),
    )
    }
    Spacer(Modifier.height(8.dp))
    RemoteTextBox("Password", Modifier.startFocusIf(!addressFirst && !usernameFirst).fillMaxWidth(), handle = passwordBox) { box ->
    OutlinedTextField(
        typed.password, { typed.password = it }, label = { Text("Password") }, singleLine = true, interactionSource = interactions,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
        keyboardActions = doneThen { if (ready) onSignIn(address, typed.username, typed.password) },
        modifier = Modifier.fillMaxWidth().then(box),
    )
    }
    Spacer(Modifier.height(16.dp))
    Button(onClick = { onSignIn(address, typed.username, typed.password) }, enabled = ready, modifier = Modifier.fillMaxWidth(), height = 48.dp) {
        Text("Sign in")
    }
    if (server != null) TextButton(onClick = onTypeAddress) { Text("Type the address instead") }
    TextButton(onClick = onBack) { Text("Back") }
}

/** The keyboard's Done puts it away, as ever, and then does what the form's button does. */
private fun doneThen(action: () -> Unit) = KeyboardActions(onDone = {
    defaultKeyboardAction(ImeAction.Done)
    action()
})

@Composable
private fun Modifier.startFocusIf(first: Boolean): Modifier = if (first) startFocus() else this

/**
 * Reelhouse's address, where the focus starts if it's [first]. The keyboard's Next goes on to [next]; where it's the
 * only box, there's Done instead.
 */
@Composable
private fun AddressField(typed: Typed, first: Boolean = true, next: RemoteTextBoxHandle? = null, onDone: () -> Unit = {}) {
    RemoteTextBox("Reelhouse address", Modifier.startFocusIf(first).fillMaxWidth(), example = "192.168.1.20:8484") { box ->
    OutlinedTextField(
        interactionSource = interactions,
        value = typed.address,
        onValueChange = { typed.address = it },
        label = { Text("Reelhouse address") },
        placeholder = { Text("192.168.1.20:8484") },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = if (next != null) ImeAction.Next else ImeAction.Done),
        keyboardActions = if (next != null) KeyboardActions(onNext = { goOnTo(next) }) else doneThen(onDone),
        modifier = Modifier.fillMaxWidth().then(box),
    )
    }
}
