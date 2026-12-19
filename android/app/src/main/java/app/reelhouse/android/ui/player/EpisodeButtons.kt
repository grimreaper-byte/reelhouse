package app.reelhouse.android.ui.player

import android.content.Context
import android.view.View
import android.widget.ImageButton
import android.widget.LinearLayout
import androidx.annotation.OptIn
import androidx.annotation.StyleRes
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import app.reelhouse.android.R

/**
 * ⏮ and ⏭ for the episodes beside this one, at the ends of the middle row of Media3's controls. Media3's own ⏮ and ⏭ in
 * that row go between a film's chapters here, so they take the web player's chapter icons, and an episode with both has
 * two kinds of button that look different.
 */
@OptIn(UnstableApi::class)
class EpisodeButtons private constructor(private val view: PlayerView, private val previous: View, private val next: View) {
    fun show(hasPrevious: Boolean, hasNext: Boolean) {
        show(previous, hasPrevious, hasNext)
        show(next, hasNext, hasPrevious)
    }

    /** With only one of them [there], the [other]'s place is kept, so play stays in the middle. */
    private fun show(button: View, there: Boolean, other: Boolean) {
        // Pressed on a TV, and gone with the last episode: the focus goes to play rather than nowhere.
        if (!there && button.isFocused) view.findViewById<View>(androidx.media3.ui.R.id.exo_play_pause)?.requestFocus()
        button.visibility = if (there) View.VISIBLE else if (other) View.INVISIBLE else View.GONE
    }

    companion object {
        /** Adds them to [view]'s controls, or nothing if Media3 has changed those beyond recognition. */
        fun attach(view: PlayerView, onPrevious: () -> Unit, onNext: () -> Unit): EpisodeButtons? {
            val row = view.findViewById<View>(androidx.media3.ui.R.id.exo_center_controls) as? LinearLayout ?: return null
            chapterIcon(view, androidx.media3.ui.R.id.exo_prev, R.drawable.ic_chapter_previous, "Previous chapter")
            chapterIcon(view, androidx.media3.ui.R.id.exo_next, R.drawable.ic_chapter_next, "Next chapter")
            val previous = button(view.context, androidx.media3.ui.R.style.ExoStyledControls_Button_Center_Previous, "Previous episode", onPrevious)
            val next = button(view.context, androidx.media3.ui.R.style.ExoStyledControls_Button_Center_Next, "Next episode", onNext)
            row.addView(previous, 0)
            row.addView(next)
            return EpisodeButtons(view, previous, next)
        }

        private fun chapterIcon(view: PlayerView, id: Int, icon: Int, name: String) {
            view.findViewById<ImageButton>(id)?.run {
                setImageResource(icon)
                contentDescription = name
            }
        }

        /** One like the row's own: their style, whose size and margins have to be given again in code. */
        private fun button(context: Context, @StyleRes style: Int, name: String, onClick: () -> Unit) = ImageButton(context, null, 0, style).apply {
            val size = resources.getDimensionPixelSize(androidx.media3.ui.R.dimen.exo_icon_size)
            val margin = resources.getDimensionPixelSize(androidx.media3.ui.R.dimen.exo_icon_horizontal_margin)
            layoutParams = LinearLayout.LayoutParams(size, size).apply { setMargins(margin, 0, margin, 0) }
            contentDescription = name
            visibility = View.GONE
            setOnClickListener { onClick() }
        }
    }
}
