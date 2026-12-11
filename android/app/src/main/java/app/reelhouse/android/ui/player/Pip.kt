package app.reelhouse.android.ui.player

// Picture-in-picture for the players on a phone or tablet: a player shrinks into a small window over other apps only
// from the button in the corner of its controls. Leaving the app never shrinks one by itself (the user's choice): a
// film still pauses, and a channel stops. While small, the players hide their own controls; the window's own buttons
// come back here as a broadcast only this app can send. Closing the window stops the app as leaving it does (ON_STOP).

import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.annotation.DrawableRes
import androidx.annotation.RequiresApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.content.ContextCompat
import androidx.core.util.Consumer
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import app.reelhouse.android.ui.common.isRemoteDevice
import kotlin.math.roundToInt

private const val ACTION_PIP_BUTTON = "app.reelhouse.android.action.PIP_BUTTON"
private const val EXTRA_BUTTON = "button"

/** One of the small window's buttons; [id] is what the player is told when it's pressed. */
data class PipButton(val id: String, @param:DrawableRes val icon: Int, val title: String)

/**
 * Whether this device can show a player in a small window: Android 8 or later with the feature (Android Go phones and
 * TVs such as a Fire TV don't have it), and not driven with a remote.
 */
fun pipAvailable(context: Context): Boolean =
    Build.VERSION.SDK_INT >= 26 &&
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) &&
        !isRemoteDevice(context)

/** Whether the app is in a small window now. */
@Composable
fun rememberInPip(): Boolean {
    val activity = LocalActivity.current as? ComponentActivity ?: return false
    var inPip by remember { mutableStateOf(activity.isInPictureInPictureMode) }
    DisposableEffect(activity) {
        val listener = Consumer<PictureInPictureModeChangedInfo> { inPip = it.isInPictureInPictureMode }
        activity.addOnPictureInPictureModeChangedListener(listener)
        inPip = activity.isInPictureInPictureMode
        onDispose { activity.removeOnPictureInPictureModeChangedListener(listener) }
    }
    return inPip
}

/** The shape of [player]'s picture, for the small window; 16:9 until it's known. */
@Composable
fun rememberPipShape(player: Player): PipShape {
    var size by remember(player) { mutableStateOf(player.videoSize) }
    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onVideoSizeChanged(videoSize: VideoSize) {
                size = videoSize
            }
        }
        player.addListener(listener)
        onDispose { player.removeListener(listener) }
    }
    return pipShape(size.width, size.height, size.pixelWidthHeightRatio)
}

/** Whether [player] is playing (its play/pause button in the small window shows the other). */
@Composable
fun rememberPlaying(player: Player): Boolean {
    var playing by remember(player) { mutableStateOf(player.isPlaying) }
    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                playing = isPlaying
            }
        }
        player.addListener(listener)
        onDispose { player.removeListener(listener) }
    }
    return playing
}

/** Where the player's view is in the window, for [rememberPip] (the small window grows out of the picture in it). */
fun Modifier.pipSource(onBounds: (PipBounds) -> Unit): Modifier = onGloballyPositioned { coords ->
    val b = coords.boundsInWindow()
    onBounds(PipBounds(b.left.roundToInt(), b.top.roundToInt(), b.right.roundToInt(), b.bottom.roundToInt()))
}

/**
 * A player's picture-in-picture. Returns what its button calls to shrink it into a small window, or null on a device
 * that can't ([pipAvailable]). [shape] is the picture's ([rememberPipShape]), [view] where the player's view is
 * ([pipSource]). While small ([inPip]), the window keeps up with [shape] and [buttons] (play turning into pause, the
 * next episode's shape); [onButton] is told the id of the one pressed. Android's own setting can turn picture-in-picture
 * off for the app: the button then says so.
 */
@Composable
fun rememberPip(
    inPip: Boolean,
    shape: PipShape,
    view: PipBounds?,
    buttons: List<PipButton>,
    onButton: (String) -> Unit,
): (() -> Unit)? {
    val context = LocalContext.current
    val activity = LocalActivity.current
    val available = remember(context) { pipAvailable(context) }
    val pressed by rememberUpdatedState(onButton)
    if (!available || activity == null || Build.VERSION.SDK_INT < 26) return null

    DisposableEffect(context) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(c: Context, intent: Intent) {
                intent.getStringExtra(EXTRA_BUTTON)?.let { pressed(it) }
            }
        }
        ContextCompat.registerReceiver(context, receiver, IntentFilter(ACTION_PIP_BUTTON), ContextCompat.RECEIVER_NOT_EXPORTED)
        onDispose { context.unregisterReceiver(receiver) }
    }
    LaunchedEffect(inPip, shape, buttons) {
        if (inPip) runCatching { activity.setPictureInPictureParams(pipParams(activity, shape, view, buttons)) }
    }
    return {
        val entered = runCatching { activity.enterPictureInPictureMode(pipParams(activity, shape, view, buttons)) }.getOrDefault(false)
        if (!entered) Toast.makeText(context, "Picture-in-picture is turned off for Reelhouse in Android’s settings", Toast.LENGTH_LONG).show()
    }
}

@RequiresApi(26)
private fun pipParams(activity: android.app.Activity, shape: PipShape, view: PipBounds?, buttons: List<PipButton>): PictureInPictureParams {
    val builder = PictureInPictureParams.Builder()
        .setAspectRatio(Rational(shape.width, shape.height))
        .setActions(buttons.take(activity.maxNumPictureInPictureActions).map { remoteAction(activity, it) })
    view?.let { pictureBounds(it, shape) }?.let { builder.setSourceRectHint(Rect(it.left, it.top, it.right, it.bottom)) }
    if (Build.VERSION.SDK_INT >= 31) {
        builder.setAutoEnterEnabled(false) // only ever from the button
        builder.setSeamlessResizeEnabled(false) // video: Android fades it while resizing rather than stretching it
    }
    return builder.build()
}

@RequiresApi(26)
private fun remoteAction(context: Context, button: PipButton): RemoteAction {
    val intent = Intent(ACTION_PIP_BUTTON).setPackage(context.packageName).putExtra(EXTRA_BUTTON, button.id)
    // A request code per button: intents differing only in their extras would otherwise be one PendingIntent.
    val pending = PendingIntent.getBroadcast(context, button.id.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    return RemoteAction(Icon.createWithResource(context, button.icon), button.title, button.title, pending)
}
