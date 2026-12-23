package app.reelhouse.android.ui.livetv

import app.reelhouse.android.data.AppJson
import app.reelhouse.android.data.model.Channel
import app.reelhouse.android.data.model.Dvr
import app.reelhouse.android.data.model.GuideResponse
import app.reelhouse.android.data.model.MeResponse
import app.reelhouse.android.data.model.Programme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Locale

/** The guide as the web app has it (web/js/views/livetv.js), from GET /api/livetv/guide. */
class GuideLogicTest {
    private val zone = ZoneId.of("Europe/London")
    private fun at(h: Int, m: Int, day: Int = 29) = ZonedDateTime.of(2026, 10, day, h, m, 0, 0, zone).toEpochSecond()
    private val now = at(20, 10)

    private fun p(id: Long, channel: String, start: Long, stop: Long, title: String = "P$id", genre: List<Int> = emptyList(), dvr: Dvr? = null) =
        Programme(id, channel, start, stop, title, genre = genre, dvr = dvr)

    @Test
    fun `the guide and the account's Live TV decode as the server sends them`() {
        val g = AppJson.decodeFromString(
            GuideResponse.serializer(),
            """{"from":1793304000,"to":1793325600,"now":1793304600,"canRecord":true,
               "channels":[{"uuid":"a","name":"One","number":1,"radio":false,"icon":"/api/livetv/channels/a/icon?v=3"},
                           {"uuid":"b","name":"Two HD","number":102.5,"radio":false,"icon":null}],
               "events":[{"id":7,"channel":"a","start":1793304000,"stop":1793307600,"title":"News","subtitle":null,"summary":"Today",
                          "description":null,"season":null,"episode":null,"episodeLabel":null,"genre":[32],"genreName":"News / Current affairs",
                          "dvr":{"uuid":"0123456789abcdef0123456789abcdef","state":"scheduled"}}]}""",
        )
        assertEquals("1", g.channels[0].numberLabel)
        assertEquals("102.5", g.channels[1].numberLabel)
        assertEquals("scheduled", g.events[0].dvr?.state)
        assertEquals(2, g.events[0].genreGroup())

        val me = AppJson.decodeFromString(MeResponse.serializer(), """{"user":{"id":1,"username":"a"},"liveTv":{"available":true,"canRecord":false,"radio":true}}""")
        assertTrue(me.liveTv.available && me.liveTv.radio && !me.liveTv.canRecord)
        // From a server before Live TV: nothing offered.
        assertFalse(AppJson.decodeFromString(MeResponse.serializer(), """{"user":{"id":1,"username":"a"}}""").liveTv.available)
    }

    @Test
    fun `today starts the half hour before now's, other days at midnight, and a day runs to an hour past the next midnight`() {
        assertEquals(at(19, 30), todayStart(now))
        assertEquals(at(19, 30), todayStart(at(20, 0)))
        assertEquals(at(0, 0, day = 30), startOfDay(1, now, zone))
        assertEquals(at(0, 0, day = 29), startOfDay(0, now, zone))
        val midnight = startOfDay(1, now, zone)
        assertTrue(canLoadMore(midnight + 18 * 3600, midnight))
        assertFalse(canLoadMore(midnight + 25 * 3600, midnight))
    }

    @Test
    fun `a guide scrolled on past a day is asked for a day at a time, as the server answers no more at once`() {
        // Scrolled to its end, a day's guide reaches 30 hours (6-hour pieces while under a day and an hour), and the
        // minute's reload asks for all of it: the server cut that to 24 hours, so the last hours went blank.
        val midnight = startOfDay(1, now, zone)
        var to = midnight + CHUNK
        while (canLoadMore(to, midnight)) to += CHUNK
        assertEquals(midnight + 30 * 3600, to)
        assertEquals(listOf(midnight to midnight + MAX_WINDOW, midnight + MAX_WINDOW to to), guideWindows(midnight, to))
        assertEquals(listOf(midnight to midnight + CHUNK), guideWindows(midnight, midnight + CHUNK))
        assertEquals(listOf(midnight to midnight + MAX_WINDOW), guideWindows(midnight, midnight + MAX_WINDOW))
        val far = midnight + 2 * MAX_WINDOW + 60
        assertEquals(3, guideWindows(midnight, far).size)
        assertEquals(far, guideWindows(midnight, far).last().second)
    }

    @Test
    fun `days are named as the web app names them`() {
        assertEquals("Today", dayLabel(now, now, zone, Locale.UK))
        assertEquals("Tomorrow", dayLabel(at(1, 0, day = 30), now, zone, Locale.UK))
        assertEquals("Yesterday", dayLabel(at(23, 0, day = 28), now, zone, Locale.UK))
        assertEquals("Saturday 31 Oct", dayLabel(at(9, 0, day = 31), now, zone, Locale.UK))
        assertEquals(listOf("Today", "Tomorrow", "Saturday"), (0..2).map { dayChip(it, now, zone, Locale.UK) })
    }

    @Test
    fun `what's on now and next on each channel, and what's highlighted first`() {
        val channels = listOf(Channel("a", "One"), Channel("b", "Two"), Channel("c", "Three"))
        val events = listOf(
            p(3, "b", at(20, 30), at(21, 0)),
            p(1, "b", at(19, 0), at(20, 0)),
            p(2, "b", at(20, 0), at(20, 30)),
            p(4, "c", at(21, 0), at(22, 0)),
        )
        val rows = guideRows(channels, events)
        assertEquals(listOf(1L, 2L, 3L), rows[1].programmes.map { it.id })
        assertEquals(2L to 3L, rows[1].nowAndNext(now).let { (a, b) -> a?.id to b?.id })
        assertEquals(null to 4L, rows[2].nowAndNext(now).let { (a, b) -> a?.id to b?.id })
        assertTrue(rows[0].programmes.isEmpty())
        // One has nothing: Two's programme on now.
        assertEquals(2L, firstHighlight(rows, now, at(19, 30))?.id)
        // Nothing on now anywhere: the next one.
        assertEquals(4L, firstHighlight(guideRows(channels.drop(2), events), now, at(19, 30))?.id)
    }

    @Test
    fun `a channel's name is described by what's on now there, not by the programme before it`() {
        val channels = listOf(Channel("a", "One"), Channel("b", "Two"), Channel("c", "Quiet"))
        val events = listOf(
            p(1, "a", at(20, 0), at(21, 0)),
            p(2, "b", at(19, 0), at(20, 0)),
            p(3, "b", at(20, 0), at(22, 0)),
        )
        val rows = guideRows(channels, events)
        fun of(channel: String?, programme: Long?, time: Long = now, from: Long = at(19, 30)) =
            described(channel, programme, rows, time, from).let { it.programme?.id to it.silent?.uuid }
        assertEquals(1L to null, of(null, null)) // nothing yet: where the focus starts
        assertEquals(2L to null, of(null, 2))
        assertEquals(3L to null, of("b", 1))
        assertEquals(1L to null, of("a", 2))
        assertEquals(null to "c", of("c", 1)) // no guide information
        // It follows the time, while the name has the focus.
        assertEquals(2L to null, of("b", 1, time = at(19, 50)))
        // Another day: the first there.
        assertEquals(2L to null, of("b", 1, time = at(12, 0, day = 28), from = at(0, 0)))
        // Gone from the hours on screen, or from the guide: as at the start.
        assertEquals(1L to null, of(null, 2, from = at(20, 0)))
        assertEquals(1L to null, of("gone", null))
    }

    @Test
    fun `programmes are placed by the minute and clipped to the hours loaded`() {
        val from = at(19, 30)
        val to = at(21, 30)
        assertEquals(Span(0f, 30f), p(1, "a", at(19, 0), at(20, 0)).span(from, to))
        assertEquals(Span(60f, 120f), p(2, "a", at(20, 30), at(22, 0)).span(from, to))
        assertEquals(listOf(at(19, 30), at(20, 0), at(20, 30), at(21, 0)), halfHours(from, to))
        assertEquals(listOf(1L, 2L, 3L), mergeEvents(listOf(p(1, "a", 0, 1), p(2, "a", 1, 2)), listOf(p(2, "a", 1, 2), p(3, "a", 2, 3))).map { it.id })
    }

    @Test
    fun `going down the guide keeps to one time, however long the programmes on the way are`() {
        val channels = listOf("a", "b", "c", "d").map { Channel(it, it) }
        val rows = guideRows(
            channels,
            listOf(
                p(1, "a", at(19, 50), at(20, 50)), p(2, "a", at(20, 50), at(22, 0)),
                p(3, "b", at(11, 0), at(23, 0)), // all day
                p(4, "c", at(19, 40), at(20, 15)), p(5, "c", at(20, 15), at(21, 0)), p(6, "c", at(21, 0), at(22, 0)),
                p(7, "d", at(20, 30), at(21, 30)), // nothing yet
            ),
        )
        val from = at(19, 30)
        // From what's on now: what's on now on each, also once it's later than when the first one was reached.
        val kept = keptTime(rows[0].programmes[0], now, from)
        assertEquals(listOf(1L, 3L, 4L, 7L), rows.map { it.at(kept.at(now))?.id })
        assertEquals(listOf(1L, 3L, 5L, 7L), rows.map { it.at(kept.at(at(20, 20)))?.id })
        // From a later one: what's on as it starts.
        val later = keptTime(rows[0].programmes[1], now, from)
        assertEquals(KeptTime(false, at(20, 50)), later)
        assertEquals(listOf(2L, 3L, 5L, 7L), rows.map { it.at(later.at(now))?.id })
        // Scrolled on past now, with a long programme: the hours on screen, not now's off to the left.
        assertEquals(KeptTime(false, at(21, 0)), keptTime(rows[1].programmes[0], now, at(21, 0)))
        assertNull(GuideRow(channels[0], emptyList()).at(now))
    }

    @Test
    fun `the hours near those on screen are drawn, with a programme on either side to go on to`() {
        val row = GuideRow(Channel("a", "a"), (0..9).map { p(it.toLong(), "a", at(10 + it, 0), at(11 + it, 0)) })
        assertEquals(listOf(2L, 3L, 4L, 5L), row.near(at(13, 0), at(15, 0)).map { it.id })
        assertEquals(listOf(0L, 1L, 2L), row.near(at(9, 0), at(12, 0)).map { it.id })
        // None in those hours: the ones nearest.
        val gap = GuideRow(Channel("a", "a"), listOf(p(1, "a", at(8, 0), at(9, 0)), p(2, "a", at(20, 0), at(21, 0))))
        assertEquals(listOf(1L, 2L), gap.near(at(12, 0), at(14, 0)).map { it.id })
        assertEquals(listOf(2L), gap.near(at(22, 0), at(23, 0)).map { it.id })
        assertEquals(listOf(1L), gap.near(at(5, 0), at(6, 0)).map { it.id })
        assertTrue(GuideRow(Channel("a", "a"), emptyList()).near(0, 1).isEmpty())
    }

    @Test
    fun `left and right bring a programme into sight, up and down leave the hours as they are`() {
        assertEquals(100f, scrollToShow(100f, 150f, 300f, 800f, 2000f, upDown = false, room = 56f))
        assertEquals(150f, scrollToShow(400f, 150f, 500f, 800f, 2000f, upDown = false, room = 56f))
        assertEquals(200f, scrollToShow(0f, 700f, 1000f, 800f, 2000f, upDown = false, room = 56f))
        assertEquals(300f, scrollToShow(0f, 300f, 1500f, 800f, 2000f, upDown = false, room = 56f))
        // Up and down: some of it shows, so nothing moves.
        assertEquals(400f, scrollToShow(400f, 150f, 500f, 800f, 2000f, upDown = true, room = 56f))
        assertEquals(0f, scrollToShow(0f, 700f, 1000f, 800f, 2000f, upDown = true, room = 56f))
        // Hardly any of it does, or none.
        assertEquals(220f, scrollToShow(0f, 780f, 1020f, 800f, 2000f, upDown = true, room = 56f))
        assertEquals(20f, scrollToShow(400f, 20f, 90f, 800f, 2000f, upDown = true, room = 56f))
    }

    @Test
    fun `how long, how far through, and the words for it`() {
        val news = p(1, "a", at(20, 0), at(21, 0))
        assertTrue(news.airing(now))
        assertEquals(50, news.minutesLeft(now))
        assertEquals("50 min left", news.lengthText(now))
        assertEquals("60 min", news.lengthText(at(19, 0)))
        assertEquals(10f / 60f, news.progress(now), 0.001f)
        assertEquals("S2 · E5", Programme(1, "a", 0, 1, season = 2, episode = 5).episodeText())
        assertEquals("Series 3, Ep 2", Programme(1, "a", 0, 1, episodeLabel = "Series 3, Ep 2").episodeText())
        assertEquals("Episode 4", Programme(1, "a", 0, 1, episode = 4).episodeText())
        assertNull(Programme(1, "a", 0, 1).episodeText())
        // Film / drama (0x10–0x1f) is group 1; an unknown code has none.
        assertEquals(1, p(1, "a", 0, 1, genre = listOf(0x14)).genreGroup())
        assertNull(p(1, "a", 0, 1, genre = listOf(0xf0)).genreGroup())
    }

    @Test
    fun `Record, Cancel or Stop recording as the programme stands, only for accounts allowed to`() {
        val later = p(1, "a", at(21, 0), at(22, 0))
        val onNow = p(2, "a", at(20, 0), at(21, 0), dvr = Dvr("u", "recording"))
        val over = p(3, "a", at(19, 0), at(20, 0))
        assertEquals(RecordAction.Record, recordAction(later, now, canRecord = true))
        assertEquals(RecordAction.Cancel, recordAction(later.copy(dvr = Dvr("u", "scheduled")), now, canRecord = true))
        assertEquals(RecordAction.Stop, recordAction(onNow, now, canRecord = true))
        assertNull(recordAction(later, now, canRecord = false))
        assertNull(recordAction(over, now, canRecord = true))
        // Someone else's recording: only they or an admin can cancel or stop it.
        assertNull(recordAction(later.copy(dvr = Dvr("u", "scheduled", canChange = false)), now, canRecord = true))
        assertNull(recordAction(onNow.copy(dvr = Dvr("u", "recording", canChange = false)), now, canRecord = true))
        assertEquals("Recording now", recordingLabel(Dvr("u", "recording")))
        assertEquals("Will be recorded", recordingLabel(Dvr("u", "scheduled")))
        assertEquals("Recorded", recordingLabel(Dvr("u", "completed")))
    }

    @Test
    fun `an episode of a series recording is skipped rather than cancelled, and can be put back`() {
        val later = p(1, "a", at(21, 0), at(22, 0))
        val made = later.copy(dvr = Dvr("u", "scheduled", series = "rule"))
        assertEquals(RecordAction.Skip, recordAction(made, now, canRecord = true))
        assertEquals("Series recording", recordingLabel(made.dvr!!))
        assertTrue(made.markedRecording())
        val skipped = later.copy(dvr = Dvr("u", "skipped", series = "rule"))
        assertEquals(RecordAction.Restore, recordAction(skipped, now, canRecord = true))
        assertEquals("Skipped", recordingLabel(skipped.dvr!!))
        assertFalse(skipped.markedRecording())
        assertFalse(later.markedRecording())
        assertNull(recordAction(skipped.copy(dvr = skipped.dvr!!.copy(canChange = false)), now, canRecord = true))
    }

    @Test
    fun `a recording that failed isn't marked as recording, and says so`() {
        val later = p(1, "a", at(21, 0), at(22, 0), dvr = Dvr("u", "failed"))
        assertEquals("Recording failed", recordingLabel(later.dvr!!))
        assertFalse(later.markedRecording())
        assertNull(recordAction(later, now, canRecord = true))
    }

    @Test
    fun `Record series for accounts allowed to, Cancel for one a series recording made`() {
        val later = p(1, "a", at(21, 0), at(22, 0))
        val over = p(3, "a", at(19, 0), at(20, 0))
        assertEquals(SeriesAction.Record, seriesAction(later, now, canRecordSeries = true))
        assertNull(seriesAction(later, now, canRecordSeries = false))
        assertNull(seriesAction(over, now, canRecordSeries = true))
        // A single recording of theirs can still become a series recording; someone else's holds the programme.
        assertEquals(SeriesAction.Record, seriesAction(later.copy(dvr = Dvr("u", "scheduled")), now, canRecordSeries = true))
        assertNull(seriesAction(later.copy(dvr = Dvr("u", "scheduled", canChange = false)), now, canRecordSeries = true))
        // Theirs to cancel even if they may no longer set new ones.
        assertEquals(SeriesAction.Cancel, seriesAction(later.copy(dvr = Dvr("u", "scheduled", series = "rule")), now, canRecordSeries = false))
        assertEquals(SeriesAction.Cancel, seriesAction(later.copy(dvr = Dvr("u", "skipped", series = "rule")), now, canRecordSeries = true))
        assertNull(seriesAction(later.copy(dvr = Dvr("u", "scheduled", canChange = false, series = "rule")), now, canRecordSeries = true))
    }

    @Test
    fun `a show's own name, and what cancelling a series recording says`() {
        assertEquals("Mock The Week", showName("New: Mock The Week"))
        assertEquals("Mock The Week", showName("new:Mock The Week"))
        assertEquals("News", showName("News"))
        assertEquals("New Tricks", showName("New Tricks"))
        assertTrue(cancelSeriesText("News").endsWith("already recorded stays."))
        assertTrue(cancelSeriesText("News", true, "kid").endsWith("kid set it."))
        assertTrue(cancelSeriesText("News", true).endsWith("It wasn’t set through Reelhouse."))
    }

    @Test
    fun `left open, today's guide moves on with the time`() {
        // Opened at 16:02 (from 15:30), still open at 19:07: the start moves on to 18:30, six hours loaded from it.
        val opened = at(15, 30)
        assertEquals(at(18, 30) to at(18, 30) + CHUNK, followNow(opened, opened + CHUNK, at(19, 7)))
        // More already loaded stays loaded.
        assertEquals(at(16, 0) to at(23, 30), followNow(opened, at(23, 30), at(16, 35)))
        // Within the same half hour nothing moves.
        assertNull(followNow(opened, opened + CHUNK, at(16, 29)))
    }

    @Test
    fun `past midnight, the day picked keeps its date`() {
        assertEquals(1, dayNow(1, at(23, 50), at(23, 55), zone)) // the same day: no change
        assertEquals(0, dayNow(1, at(23, 50), at(0, 10, day = 30), zone)) // tomorrow is now today
        assertEquals(2, dayNow(3, at(23, 50), at(0, 10, day = 30), zone))
        assertEquals(0, dayNow(0, at(23, 50), at(0, 10, day = 30), zone)) // today stays today (it follows the time)
    }
}
