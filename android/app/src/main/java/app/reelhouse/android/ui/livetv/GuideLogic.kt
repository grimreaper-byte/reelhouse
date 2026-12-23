package app.reelhouse.android.ui.livetv

import app.reelhouse.android.data.model.Channel
import app.reelhouse.android.data.model.Dvr
import app.reelhouse.android.data.model.Programme
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

// The guide's rules, as the web app's (web/js/views/livetv.js): times are epoch seconds.

const val HALF_HOUR = 1800L
const val CHUNK = 6 * 3600L // hours loaded at a time
const val MAX_SPAN = 24 * 3600L // from a day's start

/** Where today's guide starts: the half hour before the current one, so what's on now shows whole. */
fun todayStart(now: Long): Long = Math.floorDiv(now - HALF_HOUR, HALF_HOUR) * HALF_HOUR

/**
 * Today's guide left open: its start moves on with the time ([todayStart]), so the programmes move left and the now
 * line stays near the left instead of drifting right; at least [CHUNK] loaded from it. Null while it hasn't moved.
 */
fun followNow(from: Long, to: Long, now: Long): Pair<Long, Long>? {
    val start = todayStart(now)
    return if (start <= from) null else start to maxOf(to, start + CHUNK)
}

/**
 * The day picked ([day] days from [then]'s date), counted from [now]'s date instead: past midnight, tomorrow's guide
 * is today's (never before today).
 */
fun dayNow(day: Int, then: Long, now: Long, zone: ZoneId = ZoneId.systemDefault()): Int {
    val passed = ChronoUnit.DAYS.between(Instant.ofEpochSecond(then).atZone(zone).toLocalDate(), Instant.ofEpochSecond(now).atZone(zone).toLocalDate())
    return maxOf(0, day - passed.toInt())
}

/** Midnight [offset] days from today. */
fun startOfDay(offset: Int, now: Long, zone: ZoneId = ZoneId.systemDefault()): Long =
    Instant.ofEpochSecond(now).atZone(zone).toLocalDate().plusDays(offset.toLong()).atStartOfDay(zone).toEpochSecond()

/** Whether more hours may be loaded after [to] for the day picked ([dayStart]): up to a day and an hour on. */
fun canLoadMore(to: Long, dayStart: Long): Boolean = to - dayStart < MAX_SPAN + 2 * HALF_HOUR

/** The most the server's guide answers at once (server/routes/livetv.js): it cuts a longer window short. */
const val MAX_WINDOW = 24 * 3600L

/** [from, to) as the windows to ask the server for, none longer than [MAX_WINDOW]. */
fun guideWindows(from: Long, to: Long): List<Pair<Long, Long>> {
    val windows = ArrayList<Pair<Long, Long>>()
    var f = from
    do {
        val t = minOf(to, f + MAX_WINDOW)
        windows += f to t
        f = t
    } while (f < to)
    return windows
}

/** "Today", "Tomorrow", "Yesterday", else e.g. "Wednesday 29 Oct". */
fun dayLabel(t: Long, now: Long, zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String {
    val day = Instant.ofEpochSecond(t).atZone(zone).toLocalDate()
    return when (ChronoUnit.DAYS.between(Instant.ofEpochSecond(now).atZone(zone).toLocalDate(), day)) {
        0L -> "Today"
        1L -> "Tomorrow"
        -1L -> "Yesterday"
        else -> day.format(DateTimeFormatter.ofPattern("EEEE d MMM", locale))
    }
}

/** A day chip's name: "Today", "Tomorrow", then the weekday. */
fun dayChip(offset: Int, now: Long, zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String = when (offset) {
    0 -> "Today"
    1 -> "Tomorrow"
    else -> Instant.ofEpochSecond(now).atZone(zone).toLocalDate().plusDays(offset.toLong()).format(DateTimeFormatter.ofPattern("EEEE", locale))
}

fun Programme.airing(now: Long) = start <= now && stop > now

fun Programme.past(now: Long) = stop <= now

/** How far through it is, 0..1. */
fun Programme.progress(now: Long): Float = ((now - start).toFloat() / max(1L, stop - start)).coerceIn(0f, 1f)

/** Whole minutes left while it's on (at least 1). */
fun Programme.minutesLeft(now: Long): Int = max(1, ((stop - now) / 60.0).roundToInt())

fun Programme.minutes(): Int = ((stop - start) / 60.0).roundToInt()

/** While it's on, how much is left of it; otherwise how long it is. */
fun Programme.lengthText(now: Long): String = if (airing(now)) "${minutesLeft(now)} min left" else "${minutes()} min"

/**
 * Its genre group, coloured in the guide as Kodi does: the first hex digit of its ETSI EN 300 468 content type
 * (1 film / drama, 2 news, 3 show / game show, 4 sport, 5 children's, 6 music, 7 arts, 8 social / political,
 * 9 education / science, 10 leisure / hobbies, 11 special characteristics), or null.
 */
fun Programme.genreGroup(): Int? = genre.map { it shr 4 }.firstOrNull { it in 1..11 }

/** "S2 · E5" as Reelhouse writes episodes elsewhere, else the guide's own label ("Series 3, Ep 2"). */
fun Programme.episodeText(): String? = when {
    season != null && episode != null -> "S$season · E$episode"
    episodeLabel != null -> episodeLabel
    episode != null -> "Episode $episode"
    else -> null
}

fun recordingLabel(dvr: Dvr): String = when (dvr.state) {
    "recording" -> "Recording now"
    "scheduled" -> if (dvr.series != null) "Series recording" else "Will be recorded"
    "skipped" -> "Skipped"
    "failed" -> "Recording failed"
    else -> "Recorded"
}

/** Whether the guide marks a programme as recording: not an episode of a series recording that's been skipped, or one that failed. */
fun Programme.markedRecording(): Boolean = dvr != null && dvr.state != "skipped" && dvr.state != "failed"

/** What can be done with a recording from the guide (for accounts allowed to record). */
enum class RecordAction(val label: String) {
    Record("Record"), Cancel("Cancel recording"), Stop("Stop recording"),
    /** An episode of a series recording: cancelled, Tvheadend would schedule it again. */
    Skip("Skip this episode"),
    /** One that was skipped, wanted after all. */
    Restore("Record"),
}

/**
 * Record, Cancel, Skip or Stop for a programme that isn't over; null when there's nothing to do (it's recorded, or someone
 * else set its recording: only they or an admin can change it).
 */
fun recordAction(p: Programme, now: Long, canRecord: Boolean): RecordAction? = when {
    !canRecord || p.past(now) -> null
    p.dvr == null -> RecordAction.Record
    !p.dvr.canChange -> null
    p.dvr.state == "recording" -> RecordAction.Stop
    p.dvr.state == "scheduled" -> if (p.dvr.series != null) RecordAction.Skip else RecordAction.Cancel
    p.dvr.state == "skipped" -> RecordAction.Restore
    else -> null
}

/** What can be done from the guide about a show's series recording. */
enum class SeriesAction(val label: String) { Record("Record series"), Cancel("Cancel series recording") }

/**
 * Cancel for a programme a series recording made (its person's or an admin's to change), Record series for the rest if
 * the account may set them; null when it's over, or someone else's recording holds it.
 */
fun seriesAction(p: Programme, now: Long, canRecordSeries: Boolean): SeriesAction? = when {
    p.past(now) || p.dvr?.canChange == false -> null
    p.dvr?.series != null -> SeriesAction.Cancel
    canRecordSeries -> SeriesAction.Record
    else -> null
}

/** A show's own name, as Reelhouse keeps it: without the "New: " UK guides put on new episodes. */
fun showName(title: String): String = title.replace(Regex("^\\s*new\\s*:\\s*", RegexOption.IGNORE_CASE), "")

/** What cancelling a series recording asks; [who] is who set it, when that isn't the person asking. */
fun cancelSeriesText(title: String, someoneElses: Boolean = false, who: String? = null): String =
    "New episodes of “$title” won’t be recorded any more, and what it has scheduled is cancelled. What’s recording now or already recorded stays." +
        if (someoneElses) " ${if (who != null) "$who set it" else "It wasn’t set through Reelhouse"}." else ""

/** One channel's row: its programmes in time order. */
data class GuideRow(val channel: Channel, val programmes: List<Programme>)

/** The channels in their order, each with its programmes. */
fun guideRows(channels: List<Channel>, events: List<Programme>): List<GuideRow> {
    val by = events.groupBy { it.channel }
    return channels.map { c -> GuideRow(c, by[c.uuid].orEmpty().sortedBy { it.start }) }
}

/** What's on now on a row, and what's next after it (or after now). */
fun GuideRow.nowAndNext(now: Long): Pair<Programme?, Programme?> {
    val current = programmes.firstOrNull { it.airing(now) }
    val next = programmes.firstOrNull { it.start >= (current?.stop ?: now) }
    return current to next
}

/** What's on now on the first channel with anything (else its next programme): highlighted before anything's tapped. */
fun firstHighlight(rows: List<GuideRow>, now: Long, from: Long): Programme? {
    for (row in rows) {
        val pick = row.programmes.firstOrNull { it.airing(now) }
            ?: row.programmes.firstOrNull { it.stop > max(now, from) }
            ?: row.programmes.firstOrNull()
        if (pick != null) return pick
    }
    return null
}

/** What's described under the grid: a programme, or a channel without guide information ([silent]). */
data class Described(val programme: Programme?, val silent: Channel? = null)

/**
 * What to describe with the highlight on [programme], or on [channel] itself (its name, or its row without programmes):
 * then what's on now there, as OK plays it (on another day, the first there).
 */
fun described(channel: String?, programme: Long?, rows: List<GuideRow>, now: Long, from: Long): Described {
    val row = channel?.let { uuid -> rows.firstOrNull { it.channel.uuid == uuid } }
    if (row != null) return if (row.programmes.isEmpty()) Described(null, row.channel) else Described(firstHighlight(listOf(row), now, from))
    if (channel == null && programme != null) {
        rows.forEach { r -> r.programmes.firstOrNull { it.id == programme && it.stop > from }?.let { return Described(it) } }
    }
    return Described(firstHighlight(rows, now, from))
}

/** New programmes from a later window added to [events] (the same programme isn't listed twice). */
fun mergeEvents(events: List<Programme>, more: List<Programme>): List<Programme> {
    val seen = events.mapTo(HashSet()) { it.id }
    return events + more.filter { it.id !in seen }
}

/** A programme's place on the grid's time axis, in minutes from [from] (clipped to [from, to]). */
data class Span(val startMin: Float, val endMin: Float) {
    val lengthMin get() = endMin - startMin
}

fun Programme.span(from: Long, to: Long): Span =
    Span((max(start, from) - from) / 60f, (minOf(stop, to).coerceAtLeast(from) - from) / 60f)

/**
 * The time Up and Down keep to in the grid, so that the highlight goes straight up and down instead of drifting to
 * whatever is nearest: what's on now ([now]), or a [time].
 */
data class KeptTime(val now: Boolean, val time: Long) {
    fun at(now: Long): Long = if (this.now) now else time
}

/** The time to keep to from [p], with the hours on screen starting at [visibleFrom]. */
fun keptTime(p: Programme, now: Long, visibleFrom: Long): KeptTime =
    if (p.airing(now) && now >= visibleFrom) KeptTime(true, now) else KeptTime(false, max(p.start, visibleFrom))

/** The programme on at [time], or the nearest one to it. */
fun GuideRow.at(time: Long): Programme? = programmes.minByOrNull { p ->
    when {
        p.start > time -> p.start - time
        p.stop <= time -> time - p.stop + 1
        else -> 0
    }
}

/** The programmes between [a] and [b], and the one on either side of them (there for Left and Right to go to). */
fun GuideRow.near(a: Long, b: Long): List<Programme> {
    val first = programmes.indexOfFirst { it.stop > a }
    val last = programmes.indexOfLast { it.start < b }
    return when {
        programmes.isEmpty() -> programmes
        first < 0 -> programmes.takeLast(1)
        last < 0 -> programmes.take(1)
        else -> programmes.subList(max(0, minOf(first, last) - 1), minOf(programmes.size, max(first, last) + 2))
    }
}

/**
 * The grid's scroll (px along the hours) that brings a programme into sight: its start at the left if it's off to the
 * left or longer than the view; just its end in sight if it's off to the right. Going up and down ([upDown]) the hours
 * on screen stay as they are, as long as [room] of it shows.
 */
fun scrollToShow(scroll: Float, start: Float, end: Float, viewport: Float, maxScroll: Float, upDown: Boolean, room: Float): Float = when {
    upDown && minOf(end, scroll + viewport) - max(start, scroll) >= minOf(end - start, room) -> scroll
    start < scroll -> start
    end > scroll + viewport -> minOf(start, end - viewport).coerceIn(0f, maxScroll)
    else -> scroll
}

/** The half hours along the top of the grid. */
fun halfHours(from: Long, to: Long): List<Long> = generateSequence(from) { it + HALF_HOUR }.takeWhile { it < to }.toList()
