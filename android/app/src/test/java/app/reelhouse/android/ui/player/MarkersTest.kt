package app.reelhouse.android.ui.player

import app.reelhouse.android.data.AppJson
import app.reelhouse.android.data.events.ServerEvent
import app.reelhouse.android.data.events.parseServerEvent
import app.reelhouse.android.data.model.Defaults
import app.reelhouse.android.data.model.MarkerDefaults
import app.reelhouse.android.data.playback.Chapter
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

    // ---------- The seek bar's marks (SeekBarMarks), as the web player's ----------

    @Test
    fun `the intro and credits are stretches of the seek bar, none without a duration`() {
        val episode = usableMarkers(listOf(Marker("credits", 1500.0, 1800.0), Marker("intro", 60.0, 90.0)), 1800.0)
        assertEquals(listOf(BarSpan((60.0 / 1800).toFloat(), (90.0 / 1800).toFloat()), BarSpan((1500.0 / 1800).toFloat(), 1f)), markerSpans(episode, 1800.0))
        // Measured against a longer file (the player's own duration): within the bar all the same.
        assertEquals(BarSpan(0.75f, 0.9f), markerSpans(listOf(Segment("credits", 1500.0, 1800.0)), 2000.0)[0])
        // Beyond a shorter one: cut at its end, or left out.
        assertEquals(listOf(BarSpan(0.5f, 1f)), markerSpans(listOf(Segment("credits", 50.0, 120.0), Segment("credits", 150.0, 160.0)), 100.0))
        assertEquals(emptyList<BarSpan>(), markerSpans(episode, null))
        assertEquals(emptyList<BarSpan>(), markerSpans(episode, 0.0))
        assertEquals(emptyList<BarSpan>(), markerSpans(episode, Double.NaN))
    }

    @Test
    fun `chapter marks go at each chapter's start but the first's`() {
        val chapters = usableChapters(listOf(Chapter(0.0), Chapter(600.0), Chapter(300.0), Chapter(1200.0)))
        assertEquals(listOf(0.25f, 0.5f), chapterTicks(chapters, 1200.0)) // none on the very end
        assertEquals(emptyList<Float>(), chapterTicks(chapters, null))
        assertEquals(emptyList<Float>(), chapterTicks(usableChapters(listOf(Chapter(0.0))), 1200.0))
    }

    @Test
    fun `the name by the time says Intro or Credits while it's in one`() {
        val episode = listOf(Segment("intro", 60.0, 90.0), Segment("credits", 1500.0, 1800.0))
        assertNull(markerNameAt(episode, 59.9))
        assertEquals("Intro", markerNameAt(episode, 60.0))
        assertEquals("Intro", markerNameAt(episode, 89.9))
        assertNull(markerNameAt(episode, 90.0))
        assertEquals("Credits", markerNameAt(episode, 1799.0))
        assertNull(markerNameAt(emptyList(), 60.0))
    }

    @Test
    fun `the marks go where Media3's time bar draws its line`() {
        // A phone at 2.625 px per dp: a 4 dp line (11 px), scrubbers up to 16 dp (42 px, so 21 px at each end), in a
        // time bar 2400 px wide and 126 high (48 dp), with no padding: as measured on the emulator.
        assertEquals(BarLine(21, 57, 2379, 68), timeBarLine(2400, 126, 0, 0, barHeight = 11, scrubberPadding = 21))
        // Its padding moves the ends in.
        assertEquals(BarLine(31, 57, 2359, 68), timeBarLine(2400, 126, 10, 20, barHeight = 11, scrubberPadding = 21))
        // An odd leftover goes below, as Media3 rounds it.
        assertEquals(BarLine(21, 57, 2379, 69), timeBarLine(2400, 127, 0, 0, barHeight = 12, scrubberPadding = 21))
    }

    @Test
    fun `beside the time - the intro or credits, else the chapter's own name`() {
        val chapters = listOf(Chapter(0.0, title = "Cold open"), Chapter(120.0, title = "Chapter 2"), Chapter(600.0, title = "The Heist"))
        assertEquals("Cold open", placeNameAt(markers, chapters, 10.0))
        assertEquals("Intro", placeNameAt(markers, chapters, 70.0)) // in both: the intro
        assertNull(placeNameAt(markers, chapters, 300.0)) // a title that only repeats the number
        assertEquals("The Heist", placeNameAt(markers, chapters, 900.0))
        assertEquals("Credits", placeNameAt(markers, chapters, 1260.0))
        assertNull(placeNameAt(markers, emptyList(), 300.0))
    }
}
