package app.reelhouse.android.ui.player

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.unit.dp
import app.reelhouse.android.data.playback.AvSync
import app.reelhouse.android.ui.common.LocalRemoteDevice
import app.reelhouse.android.ui.common.holdFocus
import app.reelhouse.android.ui.common.startFocus
import app.reelhouse.android.ui.components.OutlinedButton
import app.reelhouse.android.ui.theme.Palette

/** What the manual fine-tune does, in the viewer's terms. */
const val SYNC_HINT = "Only if it still looks off. Sound before the mouths move? Make it later (+). After them? Earlier (−). It's kept for every video on this device."

/** What the automatic picture timing is doing, from the delay it makes up for (ms). */
fun pictureTimingText(delayMs: Int): String =
    if (delayMs > 0) "Automatic: this device shows the picture $delayMs ms late, and the app makes up for it."
    else "Automatic: measured while you watch. This device shows the picture on time so far."

/** The same for one film's sound, or its subtitles. */
private const val SOUND_HINT = "Sound before the mouths move? Make it later (+). After them? Earlier (−). It's kept for this film and this sound track."
private const val SUBTITLE_HINT = "Subtitles before the words? Make them later (+). After them? Earlier (−). It's kept for this film and these subtitles."

/** The steps the buttons move the sound and the subtitles by (ms): subtitles made for another copy can be far out. */
val SOUND_STEPS = listOf(-50, -10, 10, 50)
val SUBTITLE_STEPS = listOf(-1000, -50, 50, 1000)

/** "−50", "+1 s" */
fun stepLabel(step: Int): String {
    val n = kotlin.math.abs(step)
    return (if (step > 0) "+" else "−") + if (n % 1000 == 0) "${n / 1000} s" else "$n"
}

/**
 * The current setting ([value] in words) and the buttons to move it: the [steps] in figures, or two of them as down and up
 * [arrows], which a remote's own Up and Down press too while the focus is on them.
 */
@Composable
fun SyncAdjuster(
    value: String,
    onStep: (Int) -> Unit,
    modifier: Modifier = Modifier,
    steps: List<Int> = SOUND_STEPS,
    startFocus: Boolean = false,
    arrows: Boolean = false,
) {
    val keys = if (!arrows) Modifier else Modifier.onPreviewKeyEvent { event ->
        val step = when (event.key) {
            Key.DirectionUp -> steps.last()
            Key.DirectionDown -> steps.first()
            else -> return@onPreviewKeyEvent false
        }
        if (event.type == KeyEventType.KeyDown) onStep(step)
        true
    }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(value, style = MaterialTheme.typography.titleMedium)
        Row(keys, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (step in steps) {
                OutlinedButton(
                    onClick = { onStep(step) },
                    contentPadding = PaddingValues(horizontal = 8.dp),
                    modifier = (if (startFocus && step == steps.first { it > 0 }) Modifier.startFocus() else Modifier).widthIn(min = 52.dp),
                ) {
                    if (arrows) {
                        Icon(
                            if (step > 0) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
                            contentDescription = if (step > 0) "Up" else "Down",
                        )
                    } else {
                        Text(stepLabel(step))
                    }
                }
            }
        }
    }
}

/** A small panel over the video, so it can be watched while a delay (or the volume) is changed ([about]: more to say first). */
@Composable
fun DelayPanel(
    title: String,
    value: String,
    steps: List<Int>,
    hint: String,
    set: Boolean,
    onStep: (Int) -> Unit,
    onReset: () -> Unit,
    onDone: () -> Unit,
    modifier: Modifier,
    arrows: Boolean = false,
    about: (@Composable () -> Unit)? = null,
) {
    Surface(color = Palette.Elevated.copy(alpha = 0.95f), shape = RoundedCornerShape(12.dp), modifier = modifier.widthIn(max = 460.dp).holdFocus()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.labelMedium, color = Palette.Accent)
            about?.invoke()
            Row(verticalAlignment = Alignment.Bottom) {
                SyncAdjuster(value, onStep, Modifier.weight(1f), steps, startFocus = true, arrows = arrows)
                Column {
                    // Not greyed out on a remote: pressed, it would lose the focus to the player behind the panel.
                    TextButton(onClick = onReset, enabled = set || LocalRemoteDevice.current) { Text("Reset") }
                    TextButton(onClick = onDone) { Text("Done") }
                }
            }
            Text(hint, style = MaterialTheme.typography.bodySmall, color = Palette.TextDim)
        }
    }
}

/** This device's own picture and sound adjustment, for every video. */
@Composable
fun SyncPanel(ms: Int, pictureDelayMs: Int, onChange: (Int) -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier) =
    DelayPanel("Picture and sound on this device", AvSync.label(ms), SOUND_STEPS, SYNC_HINT, ms != 0, { onChange(ms + it) }, { onChange(0) }, onDone, modifier) {
        Text(pictureTimingText(pictureDelayMs), style = MaterialTheme.typography.bodySmall)
        Text("Fine-tune", style = MaterialTheme.typography.labelMedium, color = Palette.TextDim)
    }

/** This film's sound. */
@Composable
fun SoundDelayPanel(ms: Int, onChange: (Int) -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier) =
    DelayPanel("Sound delay", delayText(ms, "sound"), SOUND_STEPS, SOUND_HINT, ms != 0, { onChange(ms + it) }, { onChange(0) }, onDone, modifier)

/** This film's subtitles. */
@Composable
fun SubtitleDelayPanel(ms: Int, onChange: (Int) -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier) =
    DelayPanel("Subtitle delay", delayText(ms, "subtitles"), SUBTITLE_STEPS, SUBTITLE_HINT, ms != 0, { onChange(ms + it) }, { onChange(0) }, onDone, modifier)
