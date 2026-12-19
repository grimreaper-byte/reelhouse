@file:OptIn(UnstableApi::class)

package app.reelhouse.android.ui.player

import android.graphics.Outline
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.ViewTreeObserver
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.annotation.OptIn
import androidx.compose.ui.graphics.toArgb
import androidx.core.view.updateLayoutParams
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import app.reelhouse.android.data.joinUrl
import app.reelhouse.android.ui.components.sizedImagePath
import app.reelhouse.android.ui.theme.Palette
import coil3.imageLoader
import coil3.request.Disposable
import coil3.request.ImageRequest
import coil3.request.target
import java.io.File

/** A poster (2:3), from just above the screen's bottom to a little over the seek bar; the Vega app's has the same sizes. */
private const val WIDTH_DP = 56
private const val HEIGHT_DP = 84
private const val MARGIN_DP = 12
private const val CORNER_DP = 4

/** How far the seek bar and the times move over for it. */
private const val ROOM_DP = MARGIN_DP + WIDTH_DP

/**
 * The poster of what's playing, in the left corner of Media3's bottom bar, as in the web player: the seek bar and the
 * times start beside it. It comes and goes with the middle buttons (Media3 slides the bar and the seek bar away, which
 * a picture taller than the bar can't do with them).
 */
internal class CoverArt private constructor(
    private val view: PlayerView,
    private val image: ImageView,
    private val seekBar: View,
    private val times: View,
    private val buttons: View,
) : ViewTreeObserver.OnPreDrawListener, View.OnAttachStateChangeListener {
    private val seekBarStart = (seekBar.layoutParams as ViewGroup.MarginLayoutParams).marginStart
    private val timesStart = times.paddingStart
    private var shown: String? = null
    private var loading: Disposable? = null

    /**
     * [path] as the server gives it (/api/images/…) with the address in use ([base]), or the picture of a download
     * ([file]), which needs no server. Without either, or if it can't be loaded, the bar is as it was.
     */
    fun show(path: String?, base: String?, file: String?) {
        val sized = path?.let { sizedImagePath(it, px(WIDTH_DP)) }
        val from = when {
            file != null -> file
            sized != null && base != null -> sized
            else -> null
        }
        // The same picture again: nothing to do, though the address may have changed (home, or the tunnel).
        if (from == shown) return
        shown = from
        loading?.dispose()
        image.setImageDrawable(null)
        room(from != null)
        if (from == null) return
        loading = view.context.imageLoader.enqueue(
            ImageRequest.Builder(view.context)
                .data(if (file != null) File(file) else joinUrl(base!!, sized!!))
                .apply { if (file == null) { memoryCacheKey(sized); diskCacheKey(sized) } }
                .target(image)
                .listener(onError = { _, _ -> room(false) })
                .build(),
        )
    }

    private fun room(there: Boolean) {
        image.visibility = if (there) View.VISIBLE else View.GONE
        val by = if (there) px(ROOM_DP) else 0
        seekBar.updateLayoutParams<ViewGroup.MarginLayoutParams> { marginStart = seekBarStart + by }
        times.setPaddingRelative(timesStart + by, times.paddingTop, times.paddingEnd, times.paddingBottom)
    }

    /** As clear as the middle buttons are: Media3 fades those out and in. */
    override fun onPreDraw(): Boolean {
        val alpha = if (buttons.visibility == View.VISIBLE) buttons.alpha else 0f
        if (image.alpha != alpha) image.alpha = alpha
        return true
    }

    // The frames are the window's: heard only while the player is in it.
    override fun onViewAttachedToWindow(v: View) = v.viewTreeObserver.addOnPreDrawListener(this)

    override fun onViewDetachedFromWindow(v: View) = v.viewTreeObserver.removeOnPreDrawListener(this)

    fun detach() {
        loading?.dispose()
    }

    private fun px(dp: Int): Int = (dp * view.resources.displayMetrics.density + 0.5f).toInt()

    companion object {
        /** Adds it to [view]'s controls, or nothing if Media3 has changed those beyond recognition. */
        fun attach(view: PlayerView): CoverArt? {
            val controls = view.findViewById<View>(androidx.media3.ui.R.id.exo_controller) as? FrameLayout ?: return null
            val seekBar = view.findViewById<View>(androidx.media3.ui.R.id.exo_progress) ?: return null
            val times = view.findViewById<View>(androidx.media3.ui.R.id.exo_time) ?: return null
            val buttons = view.findViewById<View>(androidx.media3.ui.R.id.exo_center_controls) ?: return null
            if (seekBar.layoutParams !is ViewGroup.MarginLayoutParams) return null
            val density = view.resources.displayMetrics.density
            val image = ImageView(view.context).apply {
                scaleType = ImageView.ScaleType.CENTER_CROP
                setBackgroundColor(Palette.Elevated2.toArgb()) // until it's there
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO // the title says what it is
                visibility = View.GONE
                clipToOutline = true
                outlineProvider = object : ViewOutlineProvider() {
                    override fun getOutline(v: View, outline: Outline) = outline.setRoundRect(0, 0, v.width, v.height, CORNER_DP * density)
                }
            }
            controls.addView(
                image,
                FrameLayout.LayoutParams((WIDTH_DP * density).toInt(), (HEIGHT_DP * density).toInt(), Gravity.BOTTOM or Gravity.START).apply {
                    marginStart = (MARGIN_DP * density).toInt()
                    bottomMargin = (MARGIN_DP * density).toInt()
                },
            )
            return CoverArt(view, image, seekBar, times, buttons).also { view.addOnAttachStateChangeListener(it) }
        }
    }
}
