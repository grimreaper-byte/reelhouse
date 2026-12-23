@file:OptIn(UnstableApi::class)

package app.reelhouse.android.ui.player

import android.animation.LayoutTransition
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView

/** The controls go after this long with nothing pressed, in films and live TV, as in the web player and the Vega app. */
internal const val CONTROLS_MS = 3000

/** How long the controls take to fade in or out, as in the web player. */
internal const val CONTROLS_FADE_MS = 250

/**
 * [view]'s controls come and go in one piece, fading, as in the web player. Media3's own way takes two steps: the
 * buttons and the times go first, while the seek bar drops to the bottom of the screen and stays there 2 s more.
 */
internal fun fadeControlsTogether(view: PlayerView) {
    // Without Media3's animation, the controls are there or gone at once: the view they're in fades that.
    view.setControllerAnimationEnabled(false)
    view.layoutTransition = LayoutTransition().apply {
        disableTransitionType(LayoutTransition.CHANGE_APPEARING)
        disableTransitionType(LayoutTransition.CHANGE_DISAPPEARING)
        setDuration(CONTROLS_FADE_MS.toLong())
        // Android waits for the views around a new one to make room first; none do here.
        setStartDelay(LayoutTransition.APPEARING, 0)
    }
}
