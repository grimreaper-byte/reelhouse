package app.reelhouse.android.ui.player

import app.reelhouse.android.data.AppJson
import app.reelhouse.android.data.events.ServerEvent
import app.reelhouse.android.data.events.parseServerEvent
import app.reelhouse.android.data.model.Defaults
import app.reelhouse.android.data.model.MarkerDefaults
import app.reelhouse.android.data.playback.Marker
import app.reelhouse.android.data.playback.PlaybackInfo
import app.reelhouse.android.data.remote.RemoteSegment
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Skip intro and Up next at the credits, as the web player has them (web/js/markers.js and test/markers-player.test.js). */
class MarkersTest {
    private val markers = usableMarkers(
        listOf(
            Marker("credits", 1250.0, 1300.0),
            Marker("intro", 60.0, 90.0),
            Marker("intro", 100.0, 105.0), // too short
            Marker("adverts", 200.0, 260.0), // not a kind there's a button for
            Marker("intro", Double.NaN, 20.0),
        ),
        1300.0,
    )
    private val defaults = MarkerDefaults()
    private fun at(t: Double, modes: MarkerDefaults = defaults, dismissed: Set<String> = emptySet()) = segmentAt(markers, t, modes, dismissed)?.type

    @Test
    fun `the usable markers - intros and credits of 10 s or more, inside the file, in order`() {
        assertEquals(listOf(Segment("intro", 60.0, 90.0), Segment("credits", 1250.0, 1300.0)), markers)
        assertEquals(listOf(Segment("credits", 1250.0, 1300.0)), usableMarkers(listOf(Marker("credits", 1250.0, 1400.0)), 1300.0))
        assertTrue(usableMarkers(null, 100.0).isEmpty())
        assertEquals(listOf(Segment("intro", 50.0, 70.0)), usableMarkers(listOf(Marker("intro", 50.0, 70.0)), null))
    }

    @Test
    fun `a button from half a second before a marker until a second before it ends`() {
        assertNull(at(59.4))
        assertEquals("intro", at(59.6))
        assertEquals("intro", at(88.9))
        assertNull(at(89.1))
        assertNull(at(600.0))
        assertEquals("credits", at(1250.0))
        assertNull(at(1299.5))
        assertNull(at(70.0, MarkerDefaults(intro = "off")))
        assertNull(at(1260.0, MarkerDefaults(credits = "off")))
        assertEquals("intro", at(70.0, MarkerDefaults(intro = "auto")))
    }

    @Test
    fun `dismissed until the viewer goes back before it`() {
        val dismissed = mutableSetOf("credits")
        assertNull(at(1260.0, dismissed = dismissed))
        undismiss(markers, 1249.0, dismissed)
        assertTrue("credits" in dismissed)
        undismiss(markers, 1200.0, dismissed)
        assertFalse("credits" in dismissed)
        assertEquals("credits", at(1260.0, dismissed = dismissed))
    }

    @Test
    fun `the button's words`() {
        assertEquals("Skip intro", segmentLabel("intro", true))
        assertEquals("Play next episode", segmentLabel("credits", true))
        assertEquals("Skip credits", segmentLabel("credits", false))
    }

    @Test
    fun `the playback answer brings the markers and where a converted stream starts, and older servers neither`() {
        val json = """{"playId":"p","mode":"hls","url":"/x","timelineStart":0.25,"markers":[{"type":"intro","start":60,"end":90.5,"source":"audio"}]}"""
        val info = AppJson.decodeFromString(PlaybackInfo.serializer(), json)
        assertEquals(listOf(Marker("intro", 60.0, 90.5, "audio")), info.markers)
        assertEquals(0.25, info.timelineStart, 0.0)
        val older = AppJson.decodeFromString(PlaybackInfo.serializer(), """{"playId":"p","mode":"direct","url":"/x"}""")
        assertTrue(older.markers.isEmpty())
        assertEquals(0.0, older.timelineStart, 0.0)
    }

    @Test
    fun `the server's choices for the players, and older servers the defaults`() {
        val d = AppJson.decodeFromString(Defaults.serializer(), """{"remoteQuality":"original","markers":{"intro":"auto","credits":"off"}}""")
        assertEquals(MarkerDefaults("auto", "off"), d.markers)
        assertEquals(MarkerDefaults("button", "upnext"), AppJson.decodeFromString(Defaults.serializer(), """{"remoteQuality":"original"}""").markers)
    }

    @Test
    fun `a device's Skip button reaches the phone, and the phone's press reaches the device`() {
        val state = parseServerEvent(
            "remote-state",
            """{"targetId":"t1","state":null,"controls":{"audio":[],"subtitles":[],"volume":50,"muted":false,"canPause":true,"segment":{"type":"credits","next":true}}}""",
        ) as ServerEvent.RemoteStateChanged
        assertEquals(RemoteSegment("credits", next = true), state.controls?.segment)
        val cmd = (parseServerEvent("remote", """{"id":"c1","type":"skip-segment","segment":"intro"}""") as ServerEvent.RemoteCommandReceived).command
        assertEquals("skip-segment", cmd.type)
        assertEquals("intro", cmd.segment)
        val before = parseServerEvent("remote-state", """{"targetId":"t1","state":null,"controls":{"audio":[],"volume":50}}""") as ServerEvent.RemoteStateChanged
        assertNull("a device from before 0.27.0", before.controls?.segment)
    }
}
