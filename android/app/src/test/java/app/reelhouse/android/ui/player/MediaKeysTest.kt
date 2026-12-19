package app.reelhouse.android.ui.player

import android.media.session.PlaybackState
import androidx.media3.common.Player
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What Android is told of the player, for a headset's buttons and a voice assistant. */
class MediaKeysTest {
    private fun offers(keys: MediaKeyActions, action: Long) = sessionActions(keys) and action != 0L

    @Test
    fun `playing and paused - loading counts as what it's going to do`() {
        assertEquals(PlaybackState.STATE_PLAYING, sessionState(Player.STATE_READY, playWhenReady = true))
        assertEquals(PlaybackState.STATE_PAUSED, sessionState(Player.STATE_READY, playWhenReady = false))
        assertEquals(PlaybackState.STATE_PLAYING, sessionState(Player.STATE_BUFFERING, playWhenReady = true))
        assertEquals(PlaybackState.STATE_PAUSED, sessionState(Player.STATE_BUFFERING, playWhenReady = false))
        assertEquals(PlaybackState.STATE_PAUSED, sessionState(Player.STATE_ENDED, playWhenReady = true))
        assertEquals(PlaybackState.STATE_NONE, sessionState(Player.STATE_IDLE, playWhenReady = true))
    }

    @Test
    fun `only the buttons there's something to do with`() {
        val film = MediaKeyActions(forward = {}, back = {}, seekTo = {})
        assertTrue(offers(film, PlaybackState.ACTION_PLAY_PAUSE))
        assertTrue(offers(film, PlaybackState.ACTION_SEEK_TO))
        assertFalse(offers(film, PlaybackState.ACTION_SKIP_TO_NEXT))
        val channel = MediaKeyActions(next = {}, previous = {})
        assertTrue(offers(channel, PlaybackState.ACTION_SKIP_TO_NEXT))
        assertTrue(offers(channel, PlaybackState.ACTION_SKIP_TO_PREVIOUS))
        assertFalse(offers(channel, PlaybackState.ACTION_FAST_FORWARD))
    }
}
