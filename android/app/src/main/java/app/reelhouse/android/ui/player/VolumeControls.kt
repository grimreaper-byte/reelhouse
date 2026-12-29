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

/** How far each press of the arrows moves the player's own volume: as the phone's volume buttons do. */
private val LEVEL_STEPS = listOf(-5, 5)

private const val LEVEL_HINT = "Reelhouse's own volume on this device, which your phone's remote sets too. It's remembered for everything played here."

/** "50%", "Muted" */
private fun levelLabel(level: Int, muted: Boolean): String = if (muted) "Muted" else "$level%"

/** "Off", "+10 dB" */
fun boostLabel(db: Int): String = if (db == 0) "Off" else "+$db dB"

/** What a player does with the volume and its settings: kept on this device, and heard at once. */
@OptIn(UnstableApi::class)
class VolumeControl(private val prefs: Prefs) {
    /** In the player's sound path (TimedRenderersFactory). */
    val processor = VolumeProcessor(prefs.volume, turnedDown = prefs.volumeLevel < 100)
    val settings: VolumeSettings get() = processor.settings

    fun set(player: Player, settings: VolumeSettings): VolumeSettings {
        val kept = settings.copy(boostDb = settings.boostDb.coerceIn(0, MAX_BOOST_DB))
        prefs.volume = kept
        processor.settings = kept
        decodeIfNeeded(player)
        return kept
    }

    /** The player's own volume (1–100) has changed: RemoteVolume gives it to the player. */
    fun keepLevel(player: Player, level: Int) {
        prefs.volumeLevel = level
        processor.turnedDown = level < 100
        decodeIfNeeded(player)
    }

    /** Dolby or DTS going to the TV undecoded is taken up again from here, decoded (SyncedAudioSink). */
    private fun decodeIfNeeded(player: Player) {
        if (!processor.needsDecoding || !processor.passedThrough) return
        processor.passedThrough = false
        player.stop()
        player.prepare()
    }
}

/** The volume's lines of a player's settings menu: [openLevel] and [openBoost] show their panels over the picture. */
fun volumeChoices(
    level: Int,
    muted: Boolean,
    volume: VolumeSettings,
    onChange: (VolumeSettings) -> Unit,
    openLevel: () -> Unit,
    openBoost: () -> Unit,
): List<Choice> = listOf(
    Choice("Volume", selected = false, note = levelLabel(level, muted), onPick = openLevel),
    Choice("Volume normalisation", selected = volume.normalise, note = "Quiet speech louder, loud scenes quieter") {
        onChange(volume.copy(normalise = !volume.normalise))
    },
    Choice("Volume amplification", selected = false, note = boostLabel(volume.boostDb), onPick = openBoost),
)

/** The player's own volume, by arrows on the screen or a remote's own Up and Down. */
@Composable
fun LevelPanel(level: Int, muted: Boolean, onChange: (Int) -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier) = DelayPanel(
    "Volume", levelLabel(level, muted), LEVEL_STEPS, LEVEL_HINT, muted || level != 100,
    { onChange(level + it) }, { onChange(100) }, onDone, modifier, arrows = true,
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
