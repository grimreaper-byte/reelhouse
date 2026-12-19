package app.reelhouse.android.data.playback

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.exoplayer.FormatHolder
import androidx.media3.exoplayer.ForwardingRenderer
import androidx.media3.exoplayer.RendererConfiguration
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.SampleStream
import androidx.media3.exoplayer.text.TextRenderer

/**
 * The subtitles the renderer has read from the file, kept so they can be read again: each is read only once, and long
 * before its time, so subtitles made later ([DelayedTextRenderer]) would otherwise have gone by already. Times are the
 * film's (µs), in order. Only touched on the player's thread.
 */
class SubtitleMemory {
    class Entry(val timeUs: Long, val data: ByteArray)

    private val read = ArrayList<Entry>()
    private var next = 0

    /** How many are waiting to be read again. */
    val waiting: Int get() = read.size - next

    /** The next one to read again, or null: back to the file. */
    fun peek(): Entry? = read.getOrNull(next)

    fun taken() {
        if (next < read.size) next++
    }

    /** One just read from the file. */
    fun add(timeUs: Long, data: ByteArray) {
        read += Entry(timeUs, data)
        next = read.size
    }

    /** Everything from [timeUs] on is read again, before the file goes on. */
    fun rewind(timeUs: Long) {
        next = read.indexOfFirst { it.timeUs >= timeUs }.let { if (it < 0) read.size else it }
    }

    /** A jump, or another track: the file is read from somewhere else. */
    fun clear() {
        read.clear()
        next = 0
    }
}

/**
 * Media3's text renderer with the subtitles later (or, negative, earlier) by [delayUs], at once and with nothing
 * converted: it's told the film is that much less far on than it is. Made later while playing, the ones that go back on
 * come from [SubtitleMemory]. After a jump, subtitles made later by n seconds begin n seconds after the place jumped
 * to: the player reads the file from there.
 */
@OptIn(UnstableApi::class)
class DelayedTextRenderer(private val text: TextRenderer, private val delayUs: () -> Long) : ForwardingRenderer(text) {
    private val memory = SubtitleMemory()
    private var stream: SampleStream? = null
    private var offsetUs = 0L
    private var periodUid: Any? = null
    private var timeline: Timeline = Timeline.EMPTY
    private var appliedUs = 0L
    private var endSetUs = C.TIME_UNSET

    override fun enable(
        configuration: RendererConfiguration,
        formats: Array<Format>,
        stream: SampleStream,
        positionUs: Long,
        joining: Boolean,
        mayRenderStartOfStream: Boolean,
        startPositionUs: Long,
        offsetUs: Long,
        mediaPeriodId: MediaSource.MediaPeriodId,
    ) {
        onStream(stream, offsetUs, mediaPeriodId)
        appliedUs = delayUs()
        super.enable(
            configuration, formats, Remembered(stream), positionUs - appliedUs, joining, mayRenderStartOfStream, startPositionUs, offsetUs, mediaPeriodId,
        )
    }

    override fun replaceStream(formats: Array<Format>, stream: SampleStream, startPositionUs: Long, offsetUs: Long, mediaPeriodId: MediaSource.MediaPeriodId) {
        onStream(stream, offsetUs, mediaPeriodId)
        super.replaceStream(formats, Remembered(stream), startPositionUs, offsetUs, mediaPeriodId)
    }

    private fun onStream(stream: SampleStream, offsetUs: Long, id: MediaSource.MediaPeriodId) {
        this.stream = stream
        this.offsetUs = offsetUs
        periodUid = id.periodUid
        memory.clear()
        endSetUs = C.TIME_UNSET
    }

    /** The player compares this with the stream it gave. */
    override fun getStream(): SampleStream? = if (super.getStream() == null) null else stream

    override fun setTimeline(timeline: Timeline) {
        this.timeline = timeline
        super.setTimeline(timeline)
    }

    override fun resetPosition(positionUs: Long, sampleStreamIsResetToKeyFrame: Boolean) {
        memory.clear()
        endSetUs = C.TIME_UNSET
        appliedUs = delayUs()
        super.resetPosition(positionUs - appliedUs, sampleStreamIsResetToKeyFrame)
    }

    override fun supportsResetPositionWithoutKeyFrameReset(positionUs: Long): Boolean = super.supportsResetPositionWithoutKeyFrameReset(positionUs - delayUs())

    override fun getDurationToProgressUs(positionUs: Long, elapsedRealtimeUs: Long): Long = super.getDurationToProgressUs(positionUs - appliedUs, elapsedRealtimeUs)

    override fun render(positionUs: Long, elapsedRealtimeUs: Long) {
        val delay = delayUs()
        if (delay > appliedUs) goBack(positionUs - delay)
        appliedUs = delay
        endWithTheFilm()
        super.render(positionUs - delay, elapsedRealtimeUs)
        // The renderer reads one at a time, and is called once a second while paused: catch up now.
        repeat(memory.waiting) { if (memory.waiting > 0) super.render(positionUs - delay, elapsedRealtimeUs) }
    }

    /** Made later: back to [positionUs], with the subtitles from just before it read again. */
    private fun goBack(positionUs: Long) {
        val last = isCurrentStreamFinal
        super.resetPosition(positionUs, false)
        if (last) setCurrentStreamFinal()
        endSetUs = C.TIME_UNSET
        memory.rewind(positionUs - offsetUs - LONGEST_US)
    }

    /** Subtitles left over at the film's end don't hold it up (Media3 says this only to a plain [TextRenderer]). */
    private fun endWithTheFilm() {
        if (!isCurrentStreamFinal) return
        val at = periodUid?.let(timeline::getIndexOfPeriod)?.takeIf { it != C.INDEX_UNSET } ?: return
        val durationUs = timeline.getPeriod(at, Timeline.Period()).durationUs
        if (durationUs == C.TIME_UNSET) return
        val end = offsetUs + durationUs - appliedUs
        if (end == endSetUs) return
        endSetUs = end
        text.setFinalStreamEndPositionUs(end)
    }

    /** The file's subtitles, each remembered as it's read. */
    private inner class Remembered(private val file: SampleStream) : SampleStream by file {
        override fun isReady(): Boolean = memory.waiting > 0 || file.isReady

        override fun skipData(positionUs: Long): Int = file.skipData(positionUs)

        override fun getFlags(): Int = file.flags

        override fun readData(formatHolder: FormatHolder, buffer: DecoderInputBuffer, readFlags: Int): Int {
            val peeking = readFlags and SampleStream.FLAG_PEEK != 0
            val noData = readFlags and SampleStream.FLAG_OMIT_SAMPLE_DATA != 0
            val again = if (readFlags and SampleStream.FLAG_REQUIRE_FORMAT != 0) null else memory.peek()
            if (again != null) {
                buffer.setFlags(C.BUFFER_FLAG_KEY_FRAME)
                buffer.timeUs = again.timeUs
                if (!noData) {
                    buffer.ensureSpaceForWrite(again.data.size)
                    buffer.data!!.put(again.data)
                }
                if (!peeking) memory.taken()
                return C.RESULT_BUFFER_READ
            }
            val result = file.readData(formatHolder, buffer, readFlags)
            if (result == C.RESULT_BUFFER_READ && !peeking && !noData && !buffer.isEndOfStream) {
                buffer.data?.duplicate()?.let { data ->
                    data.flip()
                    memory.add(buffer.timeUs, ByteArray(data.remaining()).also(data::get))
                }
            }
            return result
        }
    }

    private companion object {
        /** A subtitle that began this long ago may still be showing (one going back on is read again from here). */
        const val LONGEST_US = 20_000_000L
    }
}
