// Picture-in-picture's decisions that don't need Android: kept apart so they can be tested on the JVM.
package app.reelhouse.android.ui.player

import kotlin.math.roundToInt

/** A picture's shape, width to height in whole numbers (as Android's Rational takes it). */
data class PipShape(val width: Int, val height: Int)

/** Where something is on screen, in pixels. */
data class PipBounds(val left: Int, val top: Int, val right: Int, val bottom: Int)

// Android refuses a small window wider than 2.39:1 or taller than 1:2.39; the shapes used past those stay just inside
// them, as Android compares them as floats.
private const val WIDEST = 2.39
private val TOO_WIDE = PipShape(238, 100)
private val TOO_TALL = PipShape(100, 238)
private val UNKNOWN = PipShape(16, 9)

/**
 * The small window's shape for a picture [width]×[height] pixels whose pixels are [pixelRatio] as wide as they are tall
 * (not 1 for anamorphic, DVD-style video): the picture's own, kept within what Android allows; 16:9 while the picture's
 * size isn't known yet.
 */
fun pipShape(width: Int, height: Int, pixelRatio: Float = 1f): PipShape {
    if (width <= 0 || height <= 0) return UNKNOWN
    val shownWidth = (width * (if (pixelRatio > 0f) pixelRatio else 1f)).roundToInt().coerceAtLeast(1)
    val ratio = shownWidth.toDouble() / height
    return when {
        ratio >= WIDEST -> TOO_WIDE
        ratio <= 1 / WIDEST -> TOO_TALL
        else -> PipShape(shownWidth, height)
    }
}

/**
 * Where a picture of [shape] shows in a player whose view is at [view] (Media3 fits the picture into it, centred): the
 * small window grows out of that and shrinks back into it. Null for a view with no size yet.
 */
fun pictureBounds(view: PipBounds, shape: PipShape): PipBounds? {
    val width = view.right - view.left
    val height = view.bottom - view.top
    if (width <= 0 || height <= 0 || shape.width <= 0 || shape.height <= 0) return null
    val ratio = shape.width.toDouble() / shape.height
    return if (width.toDouble() / height > ratio) {
        val shown = (height * ratio).roundToInt()
        val left = view.left + (width - shown) / 2
        PipBounds(left, view.top, left + shown, view.bottom)
    } else {
        val shown = (width / ratio).roundToInt()
        val top = view.top + (height - shown) / 2
        PipBounds(view.left, top, view.right, top + shown)
    }
}
