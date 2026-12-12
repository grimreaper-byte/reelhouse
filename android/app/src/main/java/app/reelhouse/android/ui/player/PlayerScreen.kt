package app.reelhouse.android.ui.player

import android.content.Context
import android.content.pm.ActivityInfo
import android.view.KeyEvent
import android.view.View
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Audiotrack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.HighQuality
import androidx.compose.material.icons.filled.PictureInPictureAlt
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.Subtitles
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import androidx.media3.ui.TimeBar
import app.reelhouse.android.R
import app.reelhouse.android.container
import app.reelhouse.android.data.model.Item
import app.reelhouse.android.data.playback.AvSync
import androidx.compose.material.icons.filled.Cast
import app.reelhouse.android.ui.common.LocalRemoteDevice
import app.reelhouse.android.ui.common.phoneSized
import app.reelhouse.android.ui.remote.PlayOnSheet
import app.reelhouse.android.ui.common.formatPosition
import app.reelhouse.android.ui.common.startFocus
import app.reelhouse.android.ui.components.Button
import app.reelhouse.android.ui.components.OutlinedButton
import app.reelhouse.android.ui.theme.Palette

private enum class Menu(val title: String) { Subtitles("Subtitles"), Audio("Audio"), Quality("Quality") }

@OptIn(UnstableApi::class)
@kotlin.OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlayerScreen(itemId: Long, startAt: Double, onBack: () -> Unit, onCast: (Long, Double) -> Unit = { _, _ -> }) {
    val context = LocalContext.current
    val c = context.container
    val vm = viewModel(key = "player-$itemId") { PlayerViewModel(c, context.applicationContext, itemId, startAt) }
    val ui by vm.ui.collectAsState()
    var controls by remember { mutableStateOf(true) }
    var menu by remember { mutableStateOf<Menu?>(null) }
    var syncing by remember { mutableStateOf(false) }
    // With a remote the keys go to the player's view, which brings up its controls and moves around them.
    val remote = LocalRemoteDevice.current
    var view by remember { mutableStateOf<PlayerView?>(null) }

    // Picture-in-picture on a phone or tablet: only from the button in the top bar's corner (Pip.kt). While small, only
    // the picture (and its subtitles) shows; the window's buttons go back, play or pause, and go forward, by the same
    // steps as the player's own.
    val inPip = rememberInPip()
    val playing = rememberPlaying(vm.player)
    var playerBounds by remember { mutableStateOf<PipBounds?>(null) }
    val enterPip = rememberPip(
        inPip, rememberPipShape(vm.player), playerBounds,
        buttons = listOf(
            PipButton("back", R.drawable.ic_pip_rewind, "Back ${vm.player.seekBackIncrement / 1000} seconds"),
            if (playing) {
                PipButton("pause", R.drawable.ic_pip_pause, "Pause")
            } else {
                PipButton("play", R.drawable.ic_pip_play, "Play")
            },
            PipButton("forward", R.drawable.ic_pip_forward, "Forward ${vm.player.seekForwardIncrement / 1000} seconds"),
        ),
    ) { button ->
        when (button) {
            "back" -> vm.player.seekBack()
            "forward" -> vm.player.seekForward()
            "play" -> vm.player.play()
            "pause" -> vm.player.pause()
        }
    }
    // Back to full size with the film paused, its controls come up as for any pause. Closing the small window pauses it
    // (ON_STOP) before the app draws again, so Media3 heard of that pause with its controls still off, and the film came
    // back as a still picture with nothing on it.
    var wasInPip by remember { mutableStateOf(false) }
    LaunchedEffect(inPip) {
        if (wasInPip && !inPip && !vm.player.isPlaying) view?.showController()
        wasInPip = inPip
    }

    // The Skip intro / Skip credits button (Up next takes its place at the credits when there's a next episode). On a
    // TV the video's own view keeps the focus, so while the button shows, OK there skips (the arrows still wind on
    // and back, Back puts the button away).
    val skipping = ui.segment != null && ui.upNext == null
    val skipShows by rememberUpdatedState(skipping)
    // Up next has the focus on a TV (its Play now): the player's controls mustn't take it (audit of 30 November: at the
    // end of a file, Media3 brings its controls up by itself and they took the focus, so OK played the episode again).
    val upNextShows by rememberUpdatedState(ui.upNext != null)

    ImmersiveLandscape()
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { vm.onBackground() }
    // At the end, back to the page it came from; in the small window, only once it's full size again (expanded, or the
    // app opened after the window was closed): the window kept its last picture rather than showing that page tiny,
    // whose buttons don't work there.
    LaunchedEffect(ui.finished, inPip) { if (ui.finished && !inPip) onBack() }
    BackHandler {
        when {
            remote && controls && ui.error == null -> view?.hideController()
            // Up next from the credits, or the Skip button on a TV: put away, rather than leaving.
            ui.upNextFromCredits -> vm.watchCredits()
            remote && skipping -> vm.dismissSegment()
            else -> onBack()
        }
    }
    if (remote) {
        LaunchedEffect(view, menu, syncing, ui.askResume, ui.upNext) {
            if (menu == null && !syncing && ui.askResume == null && ui.upNext == null) view?.requestFocus()
        }
    }

    // A key in the top bar (Compose's, so the player's view doesn't hear it) keeps the controls up too.
    Box(Modifier.fillMaxSize().background(Color.Black).onPreviewKeyEvent { if (remote && controls) view?.showController(); false }) {
        AndroidView(
            factory = { ctx ->
                (if (remote) RemotePlayerView(ctx) else PlayerView(ctx)).apply {
                    player = controlsPlayer(vm)
                    setShowSubtitleButton(false) // the top bar has the app's own menus
                    setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
                    keepScreenOn = true
                    controllerShowTimeoutMs = if (remote) REMOTE_CONTROLS_MS else 4000
                    setControllerVisibilityListener(
                        PlayerView.ControllerVisibilityListener { v ->
                            controls = v == View.VISIBLE
                            // Onto its play button; once they've gone, back here for the next key to bring them again.
                            // Not while Up next has the focus.
                            if (remote && !upNextShows) {
                                if (v == View.VISIBLE) findViewById<View>(androidx.media3.ui.R.id.exo_play_pause)?.requestFocus() else requestFocus()
                            }
                        },
                    )
                    if (remote) isFocusable = true
                    // Dragging the seek bar: Up next's countdown waits (it played the next episode from under the finger).
                    (findViewById<View>(androidx.media3.ui.R.id.exo_progress) as? TimeBar)?.addListener(
                        object : TimeBar.OnScrubListener {
                            override fun onScrubStart(timeBar: TimeBar, position: Long) = vm.setScrubbing(true)
                            override fun onScrubMove(timeBar: TimeBar, position: Long) = Unit
                            override fun onScrubStop(timeBar: TimeBar, position: Long, canceled: Boolean) = vm.setScrubbing(false)
                        },
                    )
                    // OK with the controls hidden: the Skip button's, while it shows.
                    if (this is RemotePlayerView) onOk = { skipShows && vm.skipSegment() }
                    view = this
                }
            },
            // ⏮ and ⏭ are there for a film with chapters (they go between them, see controlsPlayer); the next episode
            // comes from Up next instead.
            update = { view ->
                val chapters = usableChapters(ui.info?.chapters).isNotEmpty()
                view.setShowPreviousButton(chapters)
                view.setShowNextButton(chapters)
                // On a TV, the controls don't come up by themselves (at the end of the file) while Up next shows.
                view.controllerAutoShow = !(remote && ui.upNext != null)
                // Small (picture-in-picture): the picture alone, the window having buttons of its own.
                view.useController = !inPip
            },
            onRelease = { it.player = null },
            modifier = Modifier.fillMaxSize().pipSource { playerBounds = it },
        )

        // On a phone with one of its owner's other devices about (the phone remote): carry on over there. The list
        // stays open when the controls fade.
        val targets by c.remote.targets.collectAsState()
        var casting by remember { mutableStateOf(false) }
        // Down from the top bar on a TV, back onto the player's controls by hand: their view fills the whole screen, the
        // bar's place included, so Compose finds nothing below the bar and keepFocus held the focus there (paused, the
        // controls never go away, so there was no way down but Back). The error's buttons and Up next are Compose's,
        // found as usual.
        val toControls: () -> Boolean = {
            val v = view
            remote && v != null && ui.error == null && ui.upNext == null && (
                (v.isControllerFullyVisible && v.findViewById<View>(androidx.media3.ui.R.id.exo_play_pause)?.requestFocus() == true) ||
                    v.requestFocus()
                )
        }
        AnimatedVisibility(!inPip && (controls || ui.error != null || ui.loading), enter = fadeIn(), exit = fadeOut(), modifier = Modifier.align(Alignment.TopCenter)) {
            TopBar(
                ui, vm.qualityLabel(), onBack = onBack, onMenu = { menu = it },
                onCast = if (!remote && targets.isNotEmpty() && ui.item != null) ({ casting = true }) else null,
                onPip = enterPip?.takeIf { ui.info != null && ui.error == null }?.let { enter ->
                    {
                        view?.hideController()
                        enter()
                    }
                },
                onDown = toControls,
            )
        }
        if (casting && !inPip) {
            PlayOnSheet(onDismiss = { casting = false }, onRemote = {}, onPicked = {
                val (id, at) = vm.handOver() ?: return@PlayOnSheet
                onCast(id, at)
            })
        }
        if (ui.loading && ui.error == null) {
            CircularProgressIndicator(Modifier.align(Alignment.Center), color = Palette.Accent)
        }
        ui.chapterNote?.takeIf { !inPip }?.let { note ->
            Surface(
                color = Color.Black.copy(alpha = 0.7f),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.align(Alignment.TopCenter).padding(top = 72.dp),
            ) { Text(note, color = Color.White, modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp)) }
        }
        ui.status?.takeIf { !inPip }?.let { status ->
            Surface(
                color = Color.Black.copy(alpha = 0.7f),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 96.dp),
            ) { Text(status, color = Color.White, modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp)) }
        }
        ui.error?.takeIf { !inPip }?.let { error ->
            Column(
                Modifier.align(Alignment.Center).widthIn(max = 420.dp).padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(error, color = Color.White, style = MaterialTheme.typography.bodyLarge)
                Spacer(Modifier.height(16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(onClick = vm::retry, modifier = Modifier.startFocus()) { Text("Try again") }
                    OutlinedButton(onClick = onBack) { Text("Back") }
                }
            }
        }
        ui.segment?.takeIf { skipping && !inPip }?.let { seg ->
            SkipButton(
                label = segmentLabel(seg.type, hasNext = false),
                onClick = { vm.skipSegment() },
                remote = remote,
                modifier = Modifier.align(Alignment.BottomEnd)
                    .safeDrawingPadding()
                    .padding(end = 24.dp, bottom = if (controls) 112.dp else 40.dp),
            )
        }
        // Up next still counts down while small, and the next episode plays in the small window.
        ui.upNext?.takeIf { !inPip }?.let { next ->
            UpNext(
                next, ui.countdown, fromCredits = ui.upNextFromCredits, onPlay = vm::playNext,
                onCancel = if (ui.upNextFromCredits) vm::watchCredits else vm::cancelUpNext,
                modifier = Modifier.align(Alignment.BottomEnd),
            )
        }
        if (syncing && !inPip) {
            SyncPanel(
                ui.syncMs,
                ui.pictureDelayMs,
                onChange = vm::setSync,
                onDone = { syncing = false },
                modifier = Modifier.align(Alignment.BottomCenter).safeDrawingPadding().padding(bottom = 72.dp, start = 16.dp, end = 16.dp),
            )
        }
    }

    ui.askResume?.takeIf { !inPip }?.let { at ->
        AlertDialog(
            onDismissRequest = onBack,
            title = { Text(ui.item?.let { if (it.type == "episode") listOfNotNull(it.episodeLabel, it.title).joinToString(" · ") else it.title } ?: "Resume?") },
            text = { Text("You stopped at ${formatPosition(at)}.") },
            confirmButton = { TextButton(onClick = { vm.resumeFrom(fromStart = false) }, modifier = Modifier.startFocus()) { Text("Resume from ${formatPosition(at)}") } },
            dismissButton = { TextButton(onClick = { vm.resumeFrom(fromStart = true) }) { Text("Start from the beginning") } },
        )
    }

    menu?.takeIf { !inPip }?.let { m ->
        val choices = remember(m, ui.tracks, ui.info, ui.syncMs, ui.pictureDelayMs) {
            when (m) {
                Menu.Subtitles -> vm.subtitleChoices()
                Menu.Audio -> vm.audioChoices() + Choice(
                    "Picture and sound",
                    selected = false,
                    note = "Automatic" + (if (ui.pictureDelayMs > 0) " (picture ${ui.pictureDelayMs} ms late, made up for)" else "") +
                        (if (ui.syncMs != 0) " · fine-tune ${AvSync.label(ui.syncMs)}" else ""),
                ) { syncing = true }
                Menu.Quality -> vm.qualityChoices()
            }
        }
        // Fully open: half a landscape screen hides most of the list.
        ModalBottomSheet(onDismissRequest = { menu = null }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Palette.Elevated) {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
                Text(m.title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp))
                if (choices.isEmpty()) {
                    Text("Nothing to choose from.", color = Palette.TextDim, modifier = Modifier.padding(horizontal = 24.dp, vertical = 12.dp))
                }
                choices.forEachIndexed { n, choice ->
                    Row(
                        (if (n == 0) Modifier.startFocus() else Modifier).fillMaxWidth().clickable {
                            menu = null
                            choice.onPick()
                        }.padding(horizontal = 24.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.width(32.dp)) {
                            if (choice.selected) Icon(Icons.Filled.Check, contentDescription = "Selected", tint = Palette.Accent, modifier = Modifier.size(20.dp))
                        }
                        Column(Modifier.weight(1f)) {
                            Text(choice.label)
                            choice.note?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Palette.TextDim) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TopBar(
    ui: PlayerViewModel.Ui,
    qualityLabel: String?,
    onBack: () -> Unit,
    onMenu: (Menu) -> Unit,
    onCast: (() -> Unit)? = null,
    onPip: (() -> Unit)? = null,
    onDown: () -> Boolean = { false },
) {
    val item = ui.item
    Row(
        Modifier.fillMaxWidth()
            .onKeyEvent { it.type == KeyEventType.KeyDown && it.key == Key.DirectionDown && onDown() }
            .background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.75f), Color.Transparent)))
            .safeDrawingPadding()
            .padding(horizontal = 4.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White) }
        Column(Modifier.weight(1f)) {
            val title = when {
                item == null -> ""
                item.type == "episode" -> listOfNotNull(ui.showTitle, item.episodeLabel).joinToString(" · ")
                else -> item.title
            }
            Text(title, color = Color.White, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val line = listOfNotNull(
                item?.title?.takeIf { item.type == "episode" },
                ui.info?.let { playbackSummary(it, qualityLabel) },
            ).joinToString(" · ")
            if (line.isNotEmpty()) Text(line, color = Color.White.copy(alpha = 0.75f), style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        onCast?.let { IconButton(onClick = it) { Icon(Icons.Filled.Cast, contentDescription = "Play on another device", tint = Color.White) } }
        if (ui.info != null) {
            IconButton(onClick = { onMenu(Menu.Subtitles) }) { Icon(Icons.Filled.Subtitles, contentDescription = "Subtitles", tint = Color.White) }
            IconButton(onClick = { onMenu(Menu.Audio) }) { Icon(Icons.Filled.Audiotrack, contentDescription = "Audio", tint = Color.White) }
            IconButton(onClick = { onMenu(Menu.Quality) }) { Icon(Icons.Filled.HighQuality, contentDescription = "Quality", tint = Color.White) }
        }
        // In the corner: the player shrinks into a small window over other apps (phones and tablets).
        onPip?.let { IconButton(onClick = it) { Icon(Icons.Filled.PictureInPictureAlt, contentDescription = "Picture-in-picture", tint = Color.White) } }
    }
}

/**
 * Skip intro / Skip credits, over the picture at the bottom right. On a TV ([remote]) it's never focused (the video's
 * view keeps the focus and OK there presses it), so it's drawn as if it were.
 */
@Composable
private fun SkipButton(label: String, onClick: () -> Unit, remote: Boolean, modifier: Modifier) {
    OutlinedButton(
        onClick = onClick,
        modifier = modifier.focusProperties { canFocus = !remote },
        colors = if (remote) {
            ButtonDefaults.outlinedButtonColors(containerColor = Color.White, contentColor = Color.Black)
        } else {
            ButtonDefaults.outlinedButtonColors(containerColor = Color.Black.copy(alpha = 0.6f), contentColor = Color.White)
        },
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.8f)),
    ) {
        Text(label)
        Spacer(Modifier.width(6.dp))
        Icon(Icons.Filled.SkipNext, contentDescription = null, modifier = Modifier.size(18.dp))
    }
}

/** The next episode with its countdown; from the end credits ([fromCredits]) the other button is "Watch credits". */
@Composable
private fun UpNext(next: Item, seconds: Int, fromCredits: Boolean, onPlay: () -> Unit, onCancel: () -> Unit, modifier: Modifier) {
    Surface(color = Palette.Elevated.copy(alpha = 0.95f), shape = RoundedCornerShape(10.dp), modifier = modifier.safeDrawingPadding().padding(24.dp).widthIn(max = 360.dp)) {
        Column(Modifier.padding(16.dp)) {
            Text("Up next", style = MaterialTheme.typography.labelMedium, color = Palette.Accent)
            Text(listOfNotNull(next.episodeLabel, next.title).joinToString(" · "), style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(onClick = onPlay, modifier = Modifier.startFocus()) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Play now ($seconds)")
                }
                TextButton(onClick = onCancel) { Text(if (fromCredits) "Watch credits" else "Cancel") }
            }
        }
    }
}

private const val REMOTE_CONTROLS_MS = 6000
private const val REMOTE_SKIP_MS = 10_000L

/**
 * The player with a remote, while its controls are hidden: left and right skip, OK pauses or plays (or presses the Skip
 * button while it shows: [onOk] says it did), and up and down bring the controls up. Showing, the arrows move between
 * their buttons as usual.
 */
@OptIn(UnstableApi::class)
private class RemotePlayerView(context: Context) : PlayerView(context) {
    var onOk: (() -> Boolean)? = null

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val player = player
        val handled = when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> true
            else -> false
        }
        if (player == null || !handled || isControllerFullyVisible) return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_LEFT -> player.seekTo((player.currentPosition - REMOTE_SKIP_MS).coerceAtLeast(0))
                KeyEvent.KEYCODE_DPAD_RIGHT -> player.seekTo(player.currentPosition + REMOTE_SKIP_MS)
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> if (event.repeatCount == 0) {
                    if (onOk?.invoke() == true) return true
                    if (player.isPlaying) player.pause() else player.play()
                }
            }
            showController()
        }
        return true
    }
}

/**
 * Full screen while the player is open, and on a phone landscape too; back to normal after. A tablet or foldable turns
 * with the device instead: Android 16 ignores an app's orientation on screens that large, and Google Play asks apps not
 * to set one there. Phone or not is decided as the player opens (a small window's size isn't a phone's screen).
 */
@Composable
internal fun ImmersiveLandscape() {
    val activity = LocalActivity.current ?: return
    val smallestWidth = LocalConfiguration.current.smallestScreenWidthDp
    val phone = remember(activity) { phoneSized(smallestWidth) }
    DisposableEffect(activity) {
        val previous = activity.requestedOrientation
        if (phone) activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        val insets = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
        insets.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        insets.hide(WindowInsetsCompat.Type.systemBars())
        onDispose {
            insets.show(WindowInsetsCompat.Type.systemBars())
            if (phone) activity.requestedOrientation = previous
        }
    }
}

/**
 * The player as the on-screen controls see it (Media3 shows a setting, or enables a button, only when the player
 * offers its command): one whose speed can't be changed, so the ⚙ menu leaves out "Playback speed" (films always
 * play at normal speed); and for a film with chapters, ⏮ and ⏭ go between them ([PlayerViewModel.skipChapter]).
 */
@OptIn(UnstableApi::class)
private fun controlsPlayer(vm: PlayerViewModel): Player = object : ForwardingPlayer(vm.player) {
    private val chapters get() = vm.chapters.isNotEmpty()

    override fun getAvailableCommands(): Player.Commands = super.getAvailableCommands().buildUpon()
        .remove(Player.COMMAND_SET_SPEED_AND_PITCH)
        .apply { if (chapters) addAll(Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_NEXT) }
        .build()

    override fun isCommandAvailable(command: Int): Boolean = when (command) {
        Player.COMMAND_SET_SPEED_AND_PITCH -> false
        Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_NEXT -> chapters || super.isCommandAvailable(command)
        else -> super.isCommandAvailable(command)
    }

    override fun seekToNext() = if (chapters) vm.skipChapter(forward = true) else super.seekToNext()

    override fun seekToPrevious() = if (chapters) vm.skipChapter(forward = false) else super.seekToPrevious()
}
