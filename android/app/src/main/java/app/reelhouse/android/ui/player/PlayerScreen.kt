package app.reelhouse.android.ui.player

import android.content.Context
import android.content.pm.ActivityInfo
import android.view.KeyEvent
import android.view.View
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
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
import androidx.compose.ui.draw.clip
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
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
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
import app.reelhouse.android.ui.components.RemoteImage
import app.reelhouse.android.ui.theme.Palette

private enum class Menu(val title: String) { Subtitles("Subtitles"), Audio("Audio"), Quality("Quality"), Settings("Playback settings") }

/** The small panels over the picture: what's being adjusted. */
private enum class Panel { Level, Boost, Device, Sound, Subtitles }

@OptIn(UnstableApi::class)
@kotlin.OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlayerScreen(
    itemId: Long,
    startAt: Double,
    onBack: () -> Unit,
    onCast: (Long, Double) -> Unit = { _, _ -> },
    /** Still the screen on top: false while it goes (it's drawn a moment longer, for the page's fade in). */
    onTop: Boolean = true,
) {
    val context = LocalContext.current
    val c = context.container
    val vm = viewModel(key = "player-$itemId") { PlayerViewModel(c, context.applicationContext, itemId, startAt) }
    val ui by vm.ui.collectAsState()
    var controls by remember { mutableStateOf(true) }
    var menu by remember { mutableStateOf<Menu?>(null) }
    var panel by remember { mutableStateOf<Panel?>(null) }
    val panelShows by rememberUpdatedState(panel != null)
    // With a remote the keys go to the player's view, which brings up its controls and moves around them.
    val remote = LocalRemoteDevice.current
    var view by remember { mutableStateOf<PlayerView?>(null) }
    // The intro and end credits, and the chapters, on the seek bar, and "Intro" or "Credits" by the time (SeekBarMarks).
    var marks by remember { mutableStateOf<SeekBarMarks?>(null) }
    val infoDuration by rememberUpdatedState(ui.info?.duration)
    var episodes by remember { mutableStateOf<EpisodeButtons?>(null) }
    var subtitles by remember { mutableStateOf<RaisedSubtitles?>(null) }
    var art by remember { mutableStateOf<CoverArt?>(null) }
    val connection by c.connection.state.collectAsState()
    // A headset's buttons, and "pause" said to a voice assistant (MediaKeys).
    val hasChapters = usableChapters(ui.info?.chapters).isNotEmpty()
    MediaKeysFor(
        vm.player,
        MediaKeyActions(
            next = if (ui.info?.next != null || hasChapters) vm::skipNext else null,
            previous = if (ui.info?.prev != null || hasChapters) vm::skipPrevious else null,
            forward = vm.player::seekForward,
            back = vm.player::seekBack,
            seekTo = { vm.player.seekTo(it) },
        ),
    )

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
    // Leaving on a TV, the page underneath has the focus (on Resume) and keeps it: as the player stops, Media3 brings its
    // controls up once more, and taking the focus onto them then left nothing focused once the player's view went, so
    // Android gave it to the first thing on screen, the sidebar.
    val stillOnTop by rememberUpdatedState(onTop)

    ImmersiveLandscape()
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { vm.onBackground() }
    // Up next is here: a delay being set is done with.
    LaunchedEffect(ui.upNext != null) { if (ui.upNext != null) panel = null }
    // At the end, back to the page it came from; in the small window, only once it's full size again (expanded, or the
    // app opened after the window was closed): the window kept its last picture rather than showing that page tiny,
    // whose buttons don't work there.
    LaunchedEffect(ui.finished, inPip) { if (ui.finished && !inPip) onBack() }
    BackHandler {
        when {
            panel != null -> panel = null
            remote && controls && ui.error == null -> view?.hideController()
            // Up next from the credits, or the Skip button on a TV: put away, rather than leaving.
            ui.upNextFromCredits -> vm.watchCredits()
            remote && skipping -> vm.dismissSegment()
            else -> onBack()
        }
    }
    if (remote) {
        LaunchedEffect(view, menu, panel, ui.askResume, ui.upNext, ui.error) {
            if (stillOnTop && menu == null && panel == null && ui.askResume == null && ui.upNext == null && ui.error == null) view?.requestFocus()
        }
    }

    // The row of buttons has room for the episodes' too in all but a narrow window beside another app.
    val wide = LocalConfiguration.current.screenWidthDp >= EPISODE_BUTTONS_MIN_DP
    // A key in the top bar (Compose's, so the player's view doesn't hear it) keeps the controls up too. Not Back, which
    // puts them away: from Android 16 it does so as it's pressed, and its release then brought them straight back.
    // And the remote's Play/Pause does nothing by itself there, nor in a panel.
    val keepControls = Modifier.onPreviewKeyEvent {
        if (remote && controls && it.key != Key.Back) view?.showController()
        val playPause = remote && it.key == Key.MediaPlayPause && ui.error == null && ui.upNext == null && view?.hasFocus() == false
        if (playPause && it.type == KeyEventType.KeyDown && it.nativeKeyEvent.repeatCount == 0) {
            view?.player?.let(Util::handlePlayPauseButtonAction)
        }
        playPause
    }
    Box(Modifier.fillMaxSize().background(Color.Black).then(keepControls)) {
        AndroidView(
            factory = { ctx ->
                (if (remote) RemotePlayerView(ctx) else FilmPlayerView(ctx)).apply {
                    player = controlsPlayer(vm)
                    subtitles = RaisedSubtitles.attach(this)
                    setShowSubtitleButton(false) // the top bar has the app's own menus
                    setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
                    keepScreenOn = true
                    controllerShowTimeoutMs = CONTROLS_MS
                    fadeControlsTogether(this)
                    setControllerVisibilityListener(
                        PlayerView.ControllerVisibilityListener { v ->
                            controls = v == View.VISIBLE
                            // Onto its play button (or the seek bar, when winding brought them up); once they've gone,
                            // back here for the next key to bring them again. Not while Up next or a panel has the focus.
                            // (Media3 says so twice: as they start to come, and once they're in.)
                            val onBar = (this as? RemotePlayerView)?.wound == true
                            if (!controls) (this as? RemotePlayerView)?.wound = false
                            subtitles?.set(raised = controls)
                            if (remote && !upNextShows && !panelShows && stillOnTop) {
                                if (v == View.VISIBLE) {
                                    findViewById<View>(if (onBar) androidx.media3.ui.R.id.exo_progress else androidx.media3.ui.R.id.exo_play_pause)?.requestFocus()
                                } else {
                                    requestFocus()
                                }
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
                    // The bar is as long as the player's duration (the playback's until the player knows it).
                    marks = SeekBarMarks.attach(this) {
                        vm.player.duration.takeIf { it != C.TIME_UNSET && it > 0 }?.let { it / 1000.0 } ?: infoDuration
                    }
                    art = CoverArt.attach(this)
                    episodes = EpisodeButtons.attach(this, onPrevious = vm::playPrevious, onNext = vm::playNext)
                    // ⚙ is the app's own menu: Media3's had only the sound tracks, which the top bar has.
                    findViewById<View>(androidx.media3.ui.R.id.exo_settings)?.setOnClickListener { menu = Menu.Settings }
                    onSkip = { forward -> if (forward) vm.skipNext() else vm.skipPrevious() }
                    if (remote) {
                        // Left and right on the seek bar: ten seconds a press (Media3's is a twentieth of the film).
                        (findViewById<View>(androidx.media3.ui.R.id.exo_progress) as? TimeBar)?.setKeyTimeIncrement(REMOTE_SKIP_MS)
                    } else {
                        // A tap on the time: what's left instead, and back, as on the web.
                        findViewById<View>(androidx.media3.ui.R.id.exo_time)?.setOnClickListener { vm.setTimeRemaining(!vm.ui.value.timeRemaining) }
                    }
                    // OK with the controls hidden: the Skip button's, while it shows.
                    if (this is RemotePlayerView) onOk = { skipShows && vm.skipSegment() }
                    view = this
                }
            },
            // Media3's ⏮ and ⏭ are there for a film with chapters (they go between them, see controlsPlayer); the ones for
            // the episodes beside this one are the app's (EpisodeButtons), and stay as they are while the next one loads.
            update = { view ->
                val chapterList = usableChapters(ui.info?.chapters)
                val chapters = chapterList.isNotEmpty()
                view.setShowPreviousButton(chapters)
                view.setShowNextButton(chapters)
                marks?.set(usableMarkers(ui.info?.markers, ui.info?.duration), chapterList)
                marks?.remaining = ui.timeRemaining
                // The poster in the bar's corner, where there's room for it beside the times.
                art?.show(ui.item?.images?.poster.takeIf { wide }, connection.route?.baseUrl, ui.posterFile.takeIf { wide })
                ui.info?.let { episodes?.show(hasPrevious = wide && it.prev != null, hasNext = wide && it.next != null) }
                // On a TV, the controls don't come up by themselves (and take the focus) while Up next shows, at the end of
                // the file, or a panel does, whose change can start a paused film's player again.
                view.controllerAutoShow = !(remote && (ui.upNext != null || panel != null))
                // Small (picture-in-picture): the picture alone, the window having buttons of its own. Nor over an error,
                // which has its own too.
                view.useController = !inPip && ui.error == null
            },
            onRelease = {
                subtitles?.detach()
                art?.detach()
                it.player = null
            },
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
        AnimatedVisibility(
            !inPip && (controls || ui.error != null || ui.loading),
            enter = fadeIn(tween(CONTROLS_FADE_MS)), // with the player's controls at the bottom
            exit = fadeOut(tween(CONTROLS_FADE_MS)),
            modifier = Modifier.align(Alignment.TopCenter),
        ) {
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
        panel?.takeIf { !inPip && ui.error == null }?.let { p ->
            val at = Modifier.align(Alignment.BottomCenter).safeDrawingPadding().padding(bottom = if (controls) 72.dp else 24.dp, start = 16.dp, end = 16.dp)
            val done = { panel = null }
            when (p) {
                Panel.Device -> SyncPanel(ui.syncMs, ui.pictureDelayMs, vm::setSync, done, at)
                Panel.Level -> LevelPanel(ui.level, ui.muted, vm::setLevel, done, at)
                Panel.Boost -> BoostPanel(ui.shape, vm::setShape, done, at)
                Panel.Sound -> SoundDelayPanel(ui.soundDelayMs, vm::setSoundDelay, done, at)
                // At the top, clear of the subtitles it's moving.
                Panel.Subtitles -> SubtitleDelayPanel(
                    ui.subtitleDelayMs ?: 0, vm::setSubtitleDelay, done,
                    Modifier.align(Alignment.TopCenter).safeDrawingPadding().padding(top = if (controls) 72.dp else 24.dp, start = 16.dp, end = 16.dp),
                )
            }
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
        val open = { p: Panel ->
            panel = p
            if (remote) view?.hideController() // the film alone, to judge it by
        }
        val choices = remember(m, ui) {
            when (m) {
                Menu.Subtitles -> vm.subtitleChoices()
                Menu.Audio -> vm.audioChoices()
                Menu.Quality -> vm.qualityChoices()
                Menu.Settings -> volumeChoices(ui.level, ui.muted, ui.shape, vm::setShape, { open(Panel.Level) }, { open(Panel.Boost) }) + listOfNotNull(
                    Choice("Sound delay", selected = false, note = delayText(ui.soundDelayMs, "sound")) { open(Panel.Sound) },
                    ui.subtitleDelayMs?.let { Choice("Subtitle delay", selected = false, note = delayText(it, "subtitles")) { open(Panel.Subtitles) } },
                    Choice("Show time remaining", selected = ui.timeRemaining) { vm.setTimeRemaining(!ui.timeRemaining) },
                    Choice(
                        "Picture and sound on this device",
                        selected = false,
                        note = "Automatic" + (if (ui.pictureDelayMs > 0) " (picture ${ui.pictureDelayMs} ms late, made up for)" else "") +
                            (if (ui.syncMs != 0) " · fine-tune ${AvSync.label(ui.syncMs)}" else ""),
                    ) { open(Panel.Device) },
                )
            }
        }
        ChoiceSheet(m.title, choices, onDismiss = { menu = null })
    }
}

/** One of the player's menus, from the bottom of the screen. */
@kotlin.OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChoiceSheet(title: String, choices: List<Choice>, onDismiss: () -> Unit) {
    // Fully open: half a landscape screen hides most of the list.
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Palette.Elevated) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp))
            if (choices.isEmpty()) {
                Text("Nothing to choose from.", color = Palette.TextDim, modifier = Modifier.padding(horizontal = 24.dp, vertical = 12.dp))
            }
            choices.forEachIndexed { n, choice ->
                Row(
                    (if (n == 0) Modifier.startFocus() else Modifier).fillMaxWidth().clickable {
                        onDismiss()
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
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                // The episode's picture, when it has one and there's a way to load it (a download, offline, has not).
                var noPicture by remember(next.id) { mutableStateOf(false) }
                if (next.images.thumb != null && !noPicture && LocalContext.current.container.connection.baseUrl != null) {
                    RemoteImage(
                        next.images.thumb, UP_NEXT_PICTURE, contentDescription = null, onError = { noPicture = true },
                        modifier = Modifier.width(UP_NEXT_PICTURE).aspectRatio(16f / 9f).clip(RoundedCornerShape(6.dp)),
                    )
                }
                Column(Modifier.weight(1f, fill = false)) {
                    Text("Up next", style = MaterialTheme.typography.labelMedium, color = Palette.Accent)
                    Text(listOfNotNull(next.episodeLabel, next.title).joinToString(" · "), style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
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

private const val REMOTE_SKIP_MS = 10_000L
private const val EPISODE_BUTTONS_MIN_DP = 480
private val UP_NEXT_PICTURE = 112.dp

/** Media3's player, whose next and previous keys (a keyboard's, a remote's) do as a headset's: [onSkip]. */
@OptIn(UnstableApi::class)
private open class FilmPlayerView(context: Context) : PlayerView(context) {
    var onSkip: ((Boolean) -> Unit)? = null

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode != KeyEvent.KEYCODE_MEDIA_NEXT && event.keyCode != KeyEvent.KEYCODE_MEDIA_PREVIOUS) return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) onSkip?.invoke(event.keyCode == KeyEvent.KEYCODE_MEDIA_NEXT)
        return true
    }
}

/**
 * The player with a remote, while its controls are hidden: left and right wind ten seconds and go on to the seek bar, so
 * pressing on keeps winding; OK pauses or plays (or presses the Skip button while it shows: [onOk] says it did), and up
 * and down bring the controls up. Showing, the arrows move between their buttons as usual.
 */
@OptIn(UnstableApi::class)
private class RemotePlayerView(context: Context) : FilmPlayerView(context) {
    var onOk: (() -> Boolean)? = null

    /** Winding brought the controls up: the seek bar has the focus, until they go. */
    var wound = false

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val player = player
        val handled = when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> true
            else -> false
        }
        if (player == null || !handled || !useController || isControllerFullyVisible) return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_LEFT -> player.seekTo((player.currentPosition - REMOTE_SKIP_MS).coerceAtLeast(0))
                KeyEvent.KEYCODE_DPAD_RIGHT -> player.seekTo(player.currentPosition + REMOTE_SKIP_MS)
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> if (event.repeatCount == 0) {
                    if (onOk?.invoke() == true) return true
                    if (player.isPlaying) player.pause() else player.play()
                }
            }
            wound = event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT || event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT
            showController()
            // Already on their way in: there may be no more word of them coming.
            if (wound) findViewById<View>(androidx.media3.ui.R.id.exo_progress)?.takeIf { it.isShown }?.requestFocus()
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
