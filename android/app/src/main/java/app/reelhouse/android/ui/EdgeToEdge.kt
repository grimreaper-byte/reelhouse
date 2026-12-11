package app.reelhouse.android.ui

import android.os.Build
import android.view.Window
import androidx.core.view.WindowCompat

/**
 * The app draws behind the status and navigation bars on every Android version, as Android 15 and later make every app
 * do (each screen pads for them itself). AndroidX's enableEdgeToEdge() used to do this, but it colours the bars with
 * Window.setStatusBarColor and setNavigationBarColor, which Android 15 deprecated and Google Play warns about (AndroidX
 * core's WindowCompat.enableEdgeToEdge does the same). Here the bars' colours come from the theme instead
 * (themes.xml in res/values and the res/values-vNN folders, per Android version), so all that's left is this. The app is always dark, so the bars'
 * icons are the dark theme's light ones.
 */
fun drawBehindSystemBars(window: Window) {
    if (Build.VERSION.SDK_INT < 35) WindowCompat.setDecorFitsSystemWindows(window, false)
}
