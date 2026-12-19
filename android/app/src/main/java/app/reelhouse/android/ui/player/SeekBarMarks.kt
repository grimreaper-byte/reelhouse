// An episode's intro and end credits as lighter bands on the player's seek bar, a film's chapters as marks on it, and
// "Intro", "Credits" or the chapter's name beside the time: as the web player's seek bar (renderMarkers, renderChapters
// and its tooltip, web/js/views/player.js). Media3 draws the controls, so these are added to its own: the marks drawn
// over its time bar (in the bar's ViewOverlay, so they're drawn whenever it is), the label put in its row of times. The
// time itself can count down what's left instead.
@file:OptIn(UnstableApi::class)

package app.reelhouse.android.ui.player

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.ui.DefaultTimeBar
import androidx.media3.ui.PlayerControlView
import androidx.media3.ui.PlayerView
import androidx.media3.ui.TimeBar
import androidx.compose.ui.graphics.toArgb
import app.reelhouse.android.data.playback.Chapter
import app.reelhouse.android.ui.theme.Palette
import java.util.Formatter
import java.util.Locale

/** The web's colours: the bands white at 28 %, the chapter marks black at 60 % and 2 px (here 2 dp) wide. */
private const val BAND_COLOR = 0x47FFFFFF
private const val TICK_COLOR = 0x99000000.toInt()

/** What's been buffered, at the web's 35 % white rather than Media3's 80 % (which hid the bands ahead of the position). */
private const val BUFFERED_COLOR = 0x59FFFFFF

/** What's been played, and the scrubber: the app's orange, as the web player's seek bar has them. */
private val PLAYED_COLOR = Palette.Accent.toArgb()

private const val TICK_WIDTH_DP = 2

/** A chapter's name beside the time is cut off here: the row's buttons are at its other end. */
private const val NAME_WIDTH_DP = 260

// The player's view is made in code, with no attributes, so Media3 gives its time bar the sizes it has by default
// (not those of its ExoStyledControls.TimeBar style, which come only with attributes): a 4 dp line in the middle of
// the bar, and scrubbers of 12 dp (16 dp while dragged).
private const val BAR_HEIGHT_DP = DefaultTimeBar.DEFAULT_BAR_HEIGHT_DP

private val SCRUBBER_DP = maxOf(
    DefaultTimeBar.DEFAULT_SCRUBBER_ENABLED_SIZE_DP,
    DefaultTimeBar.DEFAULT_SCRUBBER_DISABLED_SIZE_DP,
    DefaultTimeBar.DEFAULT_SCRUBBER_DRAGGED_SIZE_DP,
)

class SeekBarMarks private constructor(
    private val bar: DefaultTimeBar,
    private val label: TimeLabel?,
    private val time: TextView?,
    private val durationS: () -> Double?,
) {
    /** The time counts down what's left ("-12:30") rather than up from the start. */
    var remaining = false
        set(value) {
            if (value == field) return
            field = value
            time?.text = timeText(positionMs)
            show(positionMs)
        }

    /** The "·" and the name after the duration ([row] shown or not), as two more of the row's own times. */
    private class TimeLabel(val row: View, val name: TextView)

    private var markers: List<Segment> = emptyList()
    private var chapters: List<Chapter> = emptyList()
    private var scrubbing = false
    private var positionMs = 0L
    private val drawable = Marks()

    /** The playback's markers ([usableMarkers]) and chapters ([usableChapters]); the same again changes nothing. */
    fun set(markers: List<Segment>, chapters: List<Chapter>) {
        if (markers == this.markers && chapters == this.chapters) return
        this.markers = markers
        this.chapters = chapters
        drawable.invalidateSelf()
        show(positionMs)
    }

    private fun timeText(ms: Long): String {
        val text = StringBuilder()
        return Util.getStringForTime(text, Formatter(text, Locale.getDefault()), ms)
    }

    /**
     * The time at [positionMs] (Media3 has just written how far on that is, which is left alone unless what's left is
     * wanted), and after the duration "  ·  Intro", "  ·  Credits" or the chapter's name, while it has one to say.
     */
    private fun show(positionMs: Long) {
        this.positionMs = positionMs
        if (remaining) timeRemaining(positionMs, durationS()?.let { (it * 1000).toLong() })?.let { time?.text = "-" + timeText(it) }
        val label = label ?: return
        val name = placeNameAt(markers, chapters, positionMs / 1000.0)
        if (name != null) label.name.text = name
        label.row.visibility = if (name == null) View.GONE else View.VISIBLE
    }

    /** Pixels for [dp], rounded as the time bar does its own sizes. */
    private fun px(dp: Int): Int = (dp * bar.resources.displayMetrics.density + 0.5f).toInt()

    /** The bands and marks, over the time bar's line. */
    private inner class Marks : Drawable() {
        private val band = Paint().apply { color = BAND_COLOR }
        private val tick = Paint().apply { color = TICK_COLOR }

        override fun draw(canvas: Canvas) {
            val d = durationS()
            val spans = markerSpans(markers, d)
            val ticks = chapterTicks(chapters, d)
            if (spans.isEmpty() && ticks.isEmpty()) return
            val scrubberPadding = (px(SCRUBBER_DP) + 1) / 2
            val line = timeBarLine(
                width = bar.width, height = bar.height, paddingLeft = bar.paddingLeft, paddingRight = bar.paddingRight,
                barHeight = px(BAR_HEIGHT_DP), scrubberPadding = scrubberPadding,
            )
            val length = (line.right - line.left).toFloat()
            if (length <= 0f) return
            val top = line.top.toFloat()
            val bottom = line.bottom.toFloat()
            val scrubberX = d?.let { line.left + (positionMs / 1000.0 / it).coerceIn(0.0, 1.0).toFloat() * length }
            // The bands only ahead of the position: the played part stays the plain orange, as on the web (where it's
            // drawn over them).
            for (s in spans) {
                val from = maxOf(line.left + s.from * length, scrubberX ?: 0f)
                val to = line.left + s.to * length
                if (to > from) canvas.drawRect(from, top, to, bottom, band)
            }
            // A mark under the scrubber (just after Next chapter, say) would cut through it: left out while it's there.
            val half = px(TICK_WIDTH_DP) / 2f
            for (t in ticks) {
                val x = line.left + t * length
                if (scrubberX != null && kotlin.math.abs(x - scrubberX) < scrubberPadding) continue
                canvas.drawRect(x - half, top, x + half, bottom, tick)
            }
        }

        override fun setAlpha(alpha: Int) = Unit

        override fun setColorFilter(colorFilter: ColorFilter?) = Unit

        @Deprecated("Deprecated in Java")
        override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
    }

    companion object {
        /**
         * Adds the marks and the label to [view]'s controls, or does nothing if Media3 has changed them beyond
         * recognition. [durationS] is the length the time bar shows: the player's (else the playback's), in seconds.
         */
        fun attach(view: PlayerView, durationS: () -> Double?): SeekBarMarks? {
            val bar = view.findViewById<View>(androidx.media3.ui.R.id.exo_progress) as? DefaultTimeBar ?: return null
            bar.setBufferedColor(BUFFERED_COLOR)
            bar.setPlayedColor(PLAYED_COLOR)
            bar.setScrubberColor(PLAYED_COLOR)
            val marks = SeekBarMarks(bar, timeLabel(view), view.findViewById(androidx.media3.ui.R.id.exo_position), durationS)
            // A ViewOverlay draws its drawables over the view, within the bounds they're given.
            bar.overlay.add(marks.drawable)
            marks.drawable.setBounds(0, 0, bar.width, bar.height)
            bar.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ -> marks.drawable.setBounds(0, 0, v.width, v.height) }
            // The label follows the time Media3 shows: the position as it plays, the finger's place while dragging.
            bar.addListener(
                object : TimeBar.OnScrubListener {
                    override fun onScrubStart(timeBar: TimeBar, position: Long) {
                        marks.scrubbing = true
                        marks.show(position)
                    }

                    override fun onScrubMove(timeBar: TimeBar, position: Long) = marks.show(position)

                    override fun onScrubStop(timeBar: TimeBar, position: Long, canceled: Boolean) {
                        marks.scrubbing = false
                        marks.show(position)
                    }
                },
            )
            (view.findViewById<View>(androidx.media3.ui.R.id.exo_controller) as? PlayerControlView)
                ?.setProgressUpdateListener { position, _ -> if (!marks.scrubbing) marks.show(position) }
            return marks
        }

        /** "·" and a name after the duration in the row of times, looking like the "·" and the duration before them. */
        private fun timeLabel(view: PlayerView): TimeLabel? {
            val times = view.findViewById<View>(androidx.media3.ui.R.id.exo_time) as? LinearLayout ?: return null
            val duration = view.findViewById<TextView>(androidx.media3.ui.R.id.exo_duration) ?: return null
            fun likeDuration(text: String) = TextView(view.context).apply {
                setTextSize(TypedValue.COMPLEX_UNIT_PX, duration.textSize)
                setTextColor(duration.textColors)
                typeface = duration.typeface
                includeFontPadding = duration.includeFontPadding
                setPadding(duration.paddingLeft, duration.paddingTop, duration.paddingRight, duration.paddingBottom)
                gravity = Gravity.CENTER
                this.text = text
            }
            val wrap = { LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT) }
            val name = likeDuration("").apply {
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                maxWidth = (NAME_WIDTH_DP * resources.displayMetrics.density).toInt()
            }
            val row = LinearLayout(view.context).apply {
                orientation = LinearLayout.HORIZONTAL
                visibility = View.GONE
                addView(likeDuration("·"), wrap())
                addView(name, wrap())
            }
            times.addView(row, times.indexOfChild(duration) + 1, wrap().apply { gravity = Gravity.CENTER_VERTICAL })
            return TimeLabel(row, name)
        }
    }
}
