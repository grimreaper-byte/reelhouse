@file:OptIn(UnstableApi::class)

package app.reelhouse.android.ui.player

import androidx.annotation.OptIn
import androidx.media3.common.Player
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView

/** How far up the screen the controls reach at the bottom: the bar with the times and the seek bar above it. */
private const val CONTROLS_HEIGHT_DP = 96

/** A line of subtitles as a part of the screen's height: Media3's text size and the room around it. */
private const val LINE_HEIGHT = SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * 1.17f

/**
 * Keeps the subtitles at the bottom above the seek bar while the controls show, as the Vega app does: Media3 leaves them
 * behind the bar. Lines without a place of their own move with Media3's padding; those from a WebVTT file have one, so
 * they're given another. Attached after [view] has its player, so this has the last word on what its subtitles say.
 */
internal class RaisedSubtitles private constructor(private val view: PlayerView, private val player: Player) : Player.Listener {
    private var raised = false

    fun set(raised: Boolean) {
        if (raised == this.raised) return
        this.raised = raised
        show(player.currentCues.cues)
    }

    override fun onCues(cueGroup: CueGroup) = show(cueGroup.cues)

    private fun show(cues: List<Cue>) {
        val subtitles = view.subtitleView ?: return
        val height = view.height
        val bar = if (raised && height > 0) (CONTROLS_HEIGHT_DP * view.resources.displayMetrics.density / height).coerceAtMost(0.4f) else 0f
        subtitles.setBottomPaddingFraction(maxOf(bar, SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION))
        subtitles.setCues(if (bar > 0f) cues.map { raised(it, bar) } else cues)
    }

    private fun raised(cue: Cue, bar: Float): Cue {
        val line = if (cue.bitmap == null) raisedLine(cue.line, cue.lineType, bar) else null
        return if (line == null) cue else cue.buildUpon().setLine(line, cue.lineType).setLineAnchor(Cue.ANCHOR_TYPE_END).build()
    }

    fun detach() = player.removeListener(this)

    companion object {
        fun attach(view: PlayerView): RaisedSubtitles? {
            val player = view.player ?: return null
            return RaisedSubtitles(view, player).also(player::addListener)
        }
    }
}

/** Where a line placed within the bottom [bar] of the screen goes to be above it (its lower edge), or null to leave it. */
internal fun raisedLine(line: Float, lineType: Int, bar: Float): Float? = when {
    line == Cue.DIMEN_UNSET -> null
    lineType == Cue.LINE_TYPE_NUMBER -> if (line < 0) line - bar / LINE_HEIGHT else null
    lineType == Cue.LINE_TYPE_FRACTION -> if (line > 1 - bar) 1 - bar else null
    else -> null
}
