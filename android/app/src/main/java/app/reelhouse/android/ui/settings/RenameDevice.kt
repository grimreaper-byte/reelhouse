package app.reelhouse.android.ui.settings

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import app.reelhouse.android.container
import app.reelhouse.android.data.DEVICE_NAME_MAX
import app.reelhouse.android.data.cleanDeviceName
import app.reelhouse.android.data.deviceNameProblem
import app.reelhouse.android.data.model.OwnDevice
import app.reelhouse.android.ui.common.LocalRemoteDevice
import app.reelhouse.android.ui.common.errorText
import app.reelhouse.android.ui.common.RemoteTextBox
import app.reelhouse.android.ui.theme.Palette
import app.reelhouse.android.ui.theme.TextRing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

// This device's name in Reelhouse, and renaming it: two devices of the same model sign in as "Pixel 8" and
// "Pixel 8 (2)" (or two Fire TVs as "Amazon AFTMM" and "Amazon AFTMM (2)"); "Living room" and "Bedroom" tell them
// apart on the phone's remote and in Activity.

/** The name, as Reelhouse has it; OK or a tap renames it (once Reelhouse has said which sign-in this is). */
@Composable
internal fun DeviceNameRow(name: String, canRename: Boolean, onRename: () -> Unit) {
    Row(
        Modifier.fillMaxWidth()
            .clickable(interactionSource = null, indication = TextRing, enabled = canRename, onClickLabel = "Rename", role = Role.Button, onClick = onRename)
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text("This device", style = MaterialTheme.typography.bodySmall, color = Palette.TextDim)
            Text(name, style = MaterialTheme.typography.bodyMedium)
        }
        if (canRename) Icon(Icons.Filled.Edit, contentDescription = null, tint = Palette.TextDim, modifier = Modifier.size(20.dp))
    }
}

/**
 * The new name. Reelhouse's refusal (another of your apps has that name) shows under the box, which stays open. On a
 * phone the keyboard comes up at once with the name selected; on a remote OK on the box opens it (RemoteTextBox).
 */
@Composable
internal fun RenameDeviceDialog(device: OwnDevice, onDismiss: () -> Unit, onRenamed: (String) -> Unit) {
    val c = LocalContext.current.container
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf(TextFieldValue(device.name, TextRange(0, device.name.length))) }
    var problem by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val touch = !LocalRemoteDevice.current
    val focus = remember { FocusRequester() }
    if (touch) LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }

    fun save() {
        if (busy) return
        deviceNameProblem(text.text)?.let {
            problem = it
            return
        }
        val name = cleanDeviceName(text.text)
        if (name == device.name) return onDismiss()
        busy = true
        scope.launch {
            try {
                val kept = c.api.renameDevice(device.id, name)
                c.connection.deviceRenamed(OwnDevice(device.id, kept))
                onRenamed(kept)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                problem = c.errorText(e)
                busy = false
            }
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Rename this device") },
        text = {
            Column {
                Text(
                    "The name your phone's remote, Activity and Your account → Apps and devices show for it. Each of your apps needs a name of its own.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Palette.TextDim,
                )
                Spacer(Modifier.height(12.dp))
                RemoteTextBox("Name of this device", Modifier.fillMaxWidth()) { box ->
                    OutlinedTextField(
                        interactionSource = interactions,
                        value = text,
                        onValueChange = {
                            if (it.text.length <= DEVICE_NAME_MAX) text = it
                            problem = null
                        },
                        label = { Text("Name") },
                        singleLine = true,
                        enabled = !busy,
                        isError = problem != null,
                        supportingText = problem?.let { p -> { Text(p) } },
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { save() }),
                        modifier = Modifier.fillMaxWidth().then(box).then(if (touch) Modifier.focusRequester(focus) else Modifier),
                    )
                }
            }
        },
        confirmButton = { TextButton(onClick = { save() }, enabled = !busy) { Text(if (busy) "Renaming…" else "Rename") } },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") } },
    )
}
