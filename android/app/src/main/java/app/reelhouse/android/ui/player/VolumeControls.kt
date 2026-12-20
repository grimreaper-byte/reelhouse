package app.reelhouse.android.ui.player

import androidx.annotation.OptIn
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import app.reelhouse.android.data.playback.MAX_BOOST_DB
import app.reelhouse.android.data.playback.VolumeProcessor
import app.reelhouse.android.data.playback.VolumeSettings
import app.reelhouse.android.data.store.Prefs

/** The steps the buttons change the amplification by (dB). */
val BOOST_STEPS = listOf(-5, -1, 1, 5)

private const val BOOST_HINT = "Makes everything played on this device louder. Sound that's already loud is held back, so it can't distort."

/** "Off", "+10 dB" */
fun boostLabel(db: Int): String = if (db == 0) "Off" else "+$db dB"

/** What a player does with the volume settings: kept on this device, and heard at once. */
@OptIn(UnstableApi::class)
class VolumeControl(private val prefs: Prefs) {
    /** In the player's sound path (TimedRenderersFactory). */
    val processor = VolumeProcessor(prefs.volume)
    val settings: VolumeSettings get() = processor.settings

    fun set(player: Player, settings: VolumeSettings): VolumeSettings {
        val kept = settings.copy(boostDb = settings.boostDb.coerceIn(0, MAX_BOOST_DB))
        prefs.volume = kept
        processor.settings = kept
        if (kept.on && processor.passedThrough) {
            // Dolby or DTS is going to the TV undecoded: taken up again from here, decoded (SyncedAudioSink).
            processor.passedThrough = false
            player.stop()
            player.prepare()
        }
        return kept
    }
}

/** The two lines of a player's settings menu: [openBoost] shows [BoostPanel] over the picture. */
fun volumeChoices(volume: VolumeSettings, onChange: (VolumeSettings) -> Unit, openBoost: () -> Unit): List<Choice> = listOf(
    Choice("Volume normalisation", selected = volume.normalise, note = "Quiet speech louder, loud scenes quieter") {
        onChange(volume.copy(normalise = !volume.normalise))
    },
    Choice("Volume amplification", selected = false, note = boostLabel(volume.boostDb), onPick = openBoost),
)

/** Everything on this device louder, with the film playing so it can be judged. */
@Composable
fun BoostPanel(volume: VolumeSettings, onChange: (VolumeSettings) -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier) {
    val set = { db: Int -> onChange(volume.copy(boostDb = db)) }
    DelayPanel(
        "Volume amplification", boostLabel(volume.boostDb), BOOST_STEPS, BOOST_HINT, volume.boostDb != 0,
        { set(volume.boostDb + it) }, { set(0) }, onDone, modifier,
    )
}
