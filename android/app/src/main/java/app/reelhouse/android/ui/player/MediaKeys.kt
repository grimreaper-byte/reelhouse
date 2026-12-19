// A headset's or keyboard's play, pause and skip buttons, and a voice assistant's "pause", for the player on screen:
// Android sends them to an app's media session. Android's own one, so no library is needed for it. It says what the
// player is doing, where it is and how long that is, but not what's being watched.
package app.reelhouse.android.ui.player

import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.SystemClock
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.compose.runtime.remember
import androidx.media3.common.C
import androidx.media3.common.Player

/** What the buttons do beyond playing and pausing; null: nothing here to do it with. */
data class MediaKeyActions(
    val next: (() -> Unit)? = null,
    val previous: (() -> Unit)? = null,
    val forward: (() -> Unit)? = null,
    val back: (() -> Unit)? = null,
    val seekTo: ((Long) -> Unit)? = null,
)

/**
 * What a player that's doing [state] (Media3's) is called to Android. Loading counts as playing: a headset's one button
 * asks for the other of playing and paused, going by this.
 */
fun sessionState(state: Int, playWhenReady: Boolean): Int = when (state) {
    Player.STATE_BUFFERING, Player.STATE_READY -> if (playWhenReady) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
    Player.STATE_ENDED -> PlaybackState.STATE_PAUSED
    else -> PlaybackState.STATE_NONE
}

/** The buttons worth offering, as Android's bits. */
fun sessionActions(keys: MediaKeyActions): Long {
    var bits = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE
    if (keys.next != null) bits = bits or PlaybackState.ACTION_SKIP_TO_NEXT
    if (keys.previous != null) bits = bits or PlaybackState.ACTION_SKIP_TO_PREVIOUS
    if (keys.forward != null) bits = bits or PlaybackState.ACTION_FAST_FORWARD
    if (keys.back != null) bits = bits or PlaybackState.ACTION_REWIND
    if (keys.seekTo != null) bits = bits or PlaybackState.ACTION_SEEK_TO
    return bits
}

private class MediaKeys(context: Context, private val player: Player, private val keys: () -> MediaKeyActions) : Player.Listener {
    private val session = MediaSession(context, "Reelhouse")
    private var durationMs = -1L

    init {
        session.setCallback(
            object : MediaSession.Callback() {
                override fun onPlay() = player.play()
                override fun onPause() = player.pause()
                override fun onStop() = player.pause()
                override fun onSkipToNext() = keys().next?.invoke() ?: Unit
                override fun onSkipToPrevious() = keys().previous?.invoke() ?: Unit
                override fun onFastForward() = keys().forward?.invoke() ?: Unit
                override fun onRewind() = keys().back?.invoke() ?: Unit
                override fun onSeekTo(pos: Long) = keys().seekTo?.invoke(pos) ?: Unit
            },
        )
        player.addListener(this)
        tell()
    }

    /** Only while the player is on screen (or in its small window): nothing starts the sound behind another app. */
    fun active(on: Boolean) {
        session.isActive = on
    }

    override fun onEvents(player: Player, events: Player.Events) {
        if (events.containsAny(
                Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_POSITION_DISCONTINUITY,
                Player.EVENT_TIMELINE_CHANGED, Player.EVENT_IS_PLAYING_CHANGED,
            )
        ) tell()
    }

    fun tell() {
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(sessionActions(keys()))
                .setState(
                    sessionState(player.playbackState, player.playWhenReady), player.currentPosition.coerceAtLeast(0),
                    if (player.isPlaying) 1f else 0f, SystemClock.elapsedRealtime(),
                )
                .build(),
        )
        val duration = player.duration.takeIf { it != C.TIME_UNSET && it > 0 && keys().seekTo != null } ?: 0
        if (duration != durationMs) {
            durationMs = duration
            session.setMetadata(MediaMetadata.Builder().putLong(MediaMetadata.METADATA_KEY_DURATION, duration).build())
        }
    }

    fun release() {
        player.removeListener(this)
        session.isActive = false
        session.release()
    }
}

/** Takes those buttons for [player] while its screen is the one showing. */
@Composable
fun MediaKeysFor(player: Player, keys: MediaKeyActions) {
    val context = LocalContext.current
    val now by rememberUpdatedState(keys)
    val session = remember(player) { MediaKeys(context.applicationContext, player) { now } }
    DisposableEffect(session) { onDispose { session.release() } }
    // Which buttons there are changes with the film (its next episode).
    DisposableEffect(session, keys.next != null, keys.previous != null) {
        session.tell()
        onDispose { }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { session.active(true) }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { session.active(false) }
}
