package app.reelhouse.android.ui.common

import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.SystemClock
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusManager
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.InterceptPlatformTextInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.PlatformTextInputInterceptor
import androidx.compose.ui.platform.PlatformTextInputMethodRequest
import androidx.compose.ui.platform.PlatformTextInputSession
import androidx.compose.ui.unit.dp
import app.reelhouse.android.ui.theme.Palette
import kotlinx.coroutines.launch

// The app on a TV box (a Fire TV Stick, Android TV), driven with a remote: where the focus starts on each screen, going
// back to what had it, and rows that keep it at their ends. On a phone none of this does anything. The highlight on what
// has the focus is the theme's (FocusRing.kt).

/** Whether this device is driven with a remote rather than a touch screen. */
val LocalRemoteDevice = staticCompositionLocalOf { false }

fun isRemoteDevice(context: Context): Boolean =
    context.getSystemService(UiModeManager::class.java)?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
        !context.packageManager.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN)

/**
 * A phone, as against a tablet or a TV: a phone is the remote, so it isn't offered as a device the phone remote
 * controls (Settings → Phone remote). Android's usual line: a screen whose smallest side is under 600 dp.
 */
fun isPhone(context: Context): Boolean =
    !isRemoteDevice(context) && phoneSized(context.resources.configuration.smallestScreenWidthDp)

/** Whether a screen with this smallest width (dp) is a phone's; 0 is Android's "not known", taken as not a phone. */
fun phoneSized(smallestWidthDp: Int): Boolean = smallestWidthDp in 1 until 600

/** A Fire TV (Fire OS): a stick, a Cube or a TV with Fire TV built in, which Android doesn't tell apart. */
fun isFireTv(context: Context): Boolean = context.packageManager.hasSystemFeature("amazon.hardware.fire_tv")

/**
 * What this device tells the server it is, for its icon in the phone remote's list: `firetv`, `tablet`, or null (a
 * phone, or a TV box other than a Fire TV, which the server knows by its kind).
 */
fun deviceForm(tvBox: Boolean, phone: Boolean, fireTv: Boolean): String? = when {
    tvBox -> "firetv".takeIf { fireTv }
    phone -> null
    else -> "tablet"
}

private val ARROWS = setOf(Key.DirectionUp, Key.DirectionDown, Key.DirectionLeft, Key.DirectionRight)
private const val ARROW_MOVED_FOCUS_MS = 400L
private const val KEEP_FROM_EDGE = 0.12f
private val ARROW_SCROLL = 160.dp

/**
 * How pages scroll for the focus on a remote: not until it nears their edge, keeping sight of what's next. Compose's own
 * on a TV holds the focus 30% of the way down, which on opening a film scrolled its poster and title away.
 */
@OptIn(ExperimentalFoundationApi::class)
internal object RemoteScroll : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float {
        val margin = containerSize * KEEP_FROM_EDGE
        val end = offset + size
        return when {
            offset < margin || size > containerSize - 2 * margin -> offset - margin
            end > containerSize - margin -> end - (containerSize - margin)
            else -> 0f
        }
    }
}

/**
 * What has the focus on a [RemoteScreen], and what gets it. As a page opens, Android and the screen give it to the first
 * thing there is, often a button of the top bar while the rest still loads. Nobody chose that, so until a key of the
 * remote moves it, what it's meant for still gets it: what last had it here, or the page's first.
 */
internal class FocusMemory(val key: () -> String?, private val remember: (String) -> Unit) {
    var hadFocus = false

    /** Whether a key of the remote has been pressed on the screen. */
    var keyed = false

    private val meant = key()
    private var settled = false
    private var has: String? = null

    fun wants(name: String, first: Boolean): Boolean {
        val chosen = if (settled) key() else meant
        return chosen == name || (first && chosen == null)
    }

    fun focused(name: String, first: Boolean = false) {
        if (keyed || first || name == meant) settled = true
        hadFocus = true
        has = name
        remember(name)
    }

    /** [name] hasn't the focus (any more). Taken away with a key, it went where that was sent: to the sidebar, say. */
    fun left(name: String) {
        if (has != name) return
        has = null
        if (keyed) settled = true
    }
}

private val LocalFocusMemory = compositionLocalOf<FocusMemory?> { null }

/**
 * A screen on a remote: the first thing on it takes the focus unless a [remoteFocus] says otherwise, and coming back to
 * the screen it goes to what last had it.
 */
@Composable
fun RemoteScreen(content: @Composable () -> Unit) {
    if (!LocalRemoteDevice.current) {
        content()
        return
    }
    var remembered by rememberSaveable { mutableStateOf<String?>(null) }
    val memory = remember { FocusMemory({ remembered }, { remembered = it }) }
    val screen = remember { FocusRequester() }
    val keys = Modifier.onPreviewKeyEvent {
        if (it.type == KeyEventType.KeyDown) memory.keyed = true
        false
    }
    Box(Modifier.fillMaxSize().then(keys).focusRequester(screen).focusGroup()) {
        CompositionLocalProvider(LocalFocusMemory provides memory, content)
    }
    LaunchedEffect(Unit) {
        repeat(3) { withFrameNanos { } } // the page's own choice first, if it has one yet
        if (!memory.hadFocus) runCatching { screen.requestFocus() }
    }
}

/**
 * Something the focus should come back to on this screen, known by [key]. With [first] it's where the focus starts
 * (asked for as soon as it appears, as a page's content may arrive after its top bar).
 */
@Composable
fun Modifier.remoteFocus(key: Any, first: Boolean = false): Modifier {
    val memory = LocalFocusMemory.current ?: return this
    val name = key.toString()
    val requester = remember { FocusRequester() }
    LaunchedEffect(name, first) {
        if (memory.wants(name, first)) {
            withFrameNanos { }
            // Not if the remote has gone on to something else meanwhile.
            if (memory.wants(name, first) && runCatching { requester.requestFocus() }.isSuccess) memory.hadFocus = true
        }
    }
    return focusRequester(requester).onFocusChanged {
        if (it.isFocused) memory.focused(name, first) else memory.left(name)
    }
}

/** What last had the focus on this screen; [focused] tells it what has it now. */
class FocusNotes internal constructor(val last: String?, private val tell: (String) -> Unit) {
    fun focused(key: String) = tell(key)
}

/**
 * For a grid with so many things on it that a [remoteFocus] for each is slow to make (the guide): only the one the focus
 * comes back to ([FocusNotes.last], as the grid appears) and the first need it, the others just tell what they are.
 */
@Composable
fun focusNotes(): FocusNotes? {
    val memory = LocalFocusMemory.current ?: return null
    return remember(memory) {
        FocusNotes(memory.key()) { memory.focused(it) }
    }
}

/** Takes the focus as soon as it appears, on a remote: the first choice in a menu, or a dialog's main button. */
@Composable
fun Modifier.startFocus(): Modifier {
    if (!LocalRemoteDevice.current) return this
    val requester = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        withFrameNanos { }
        runCatching { requester.requestFocus() }
    }
    return focusRequester(requester)
}

/**
 * A row that scrolls sideways: the focus stays on its last card rather than jumping up to whatever is nearest, and coming
 * back to the row it returns to the card it left ([first] the first time).
 */
fun Modifier.focusRow(first: FocusRequester = FocusRequester.Default): Modifier =
    focusProperties { onExit = { if (requestedFocusDirection == FocusDirection.Right) cancelFocusChange() } }.focusRestorer(first).focusGroup()

/**
 * A panel over something that can take the focus too, on a remote: the arrows stay among the panel's buttons, rather than
 * going on to what's behind it. Back, or a button of its own, closes it.
 */
@Composable
fun Modifier.holdFocus(): Modifier {
    if (!LocalRemoteDevice.current) return this
    return focusProperties {
        onExit = {
            when (requestedFocusDirection) {
                FocusDirection.Up, FocusDirection.Down, FocusDirection.Left, FocusDirection.Right -> cancelFocusChange()
                else -> {}
            }
        }
    }.focusGroup()
}

/**
 * Text in a dialog that may not fit: scrolls as usual, and on a remote, nothing in it being able to take the focus, it can
 * take it itself when there's more than fits. The arrows then scroll it, until it ends and they move on, and a bar shows
 * where you are. With [start], the focus begins here: for a dialog that's there to be read.
 */
@Composable
fun Modifier.arrowScroll(state: ScrollState, start: Boolean = false): Modifier {
    if (!LocalRemoteDevice.current) return verticalScroll(state)
    val scope = rememberCoroutineScope()
    val requester = remember { FocusRequester() }
    var focused by remember { mutableStateOf(false) }
    val step = with(LocalDensity.current) { ARROW_SCROLL.toPx() }
    val overflows = state.maxValue > 0
    LaunchedEffect(overflows) {
        if (start && overflows) {
            withFrameNanos { }
            runCatching { requester.requestFocus() }
        }
    }
    return focusRequester(requester)
        .focusProperties { canFocus = overflows }
        .onFocusChanged { focused = it.isFocused }
        .onPreviewKeyEvent { event ->
            val by = when (event.key) {
                Key.DirectionDown -> step
                Key.DirectionUp -> -step
                else -> return@onPreviewKeyEvent false
            }
            val more = if (by > 0) state.canScrollForward else state.canScrollBackward
            if (more && event.type == KeyEventType.KeyDown) scope.launch { state.animateScrollBy(by) }
            more
        }
        .focusable()
        .drawWithContent {
            drawContent()
            if (focused && overflows) {
                val barHeight = size.height * size.height / (size.height + state.maxValue)
                val top = (size.height - barHeight) * state.value / state.maxValue
                val width = 3.dp.toPx()
                drawRoundRect(Palette.Accent, Offset(size.width - width, top), Size(width, barHeight), CornerRadius(width / 2))
            }
        }
        .verticalScroll(state)
}

/**
 * The last card of a grid (or of a section of one), where its row may be cut short: Right stays on it, rather than jumping
 * to whatever is up or down and to the right.
 */
fun Modifier.endOfRow(last: Boolean): Modifier = if (last) focusProperties { right = FocusRequester.Cancel } else this

/**
 * A text box, which on a touch screen is just that. A text box brings up the keyboard as soon as it has the focus, and on
 * a remote the keyboard takes over the screen, so moving past a box would trap you in it. So there the focus lands on
 * this instead, around the box, and OK on it opens the box. [content] puts the modifier it's given on its text box, and
 * [RemoteTextBoxScope.interactions], so that the box's own outline shows the focus; a box without one ([outlined] false)
 * gets the usual ring. [title] is what to type, and [example] what that looks like, for a keyboard that covers the box:
 * a Fire TV's shows the one at its top and the other, faintly, until something's typed.
 * [down] is where Down goes, for a box as wide as the screen: from that, the nearest thing below is whatever is closest to
 * the screen's middle. If it isn't on screen any more, the usual search decides. A button inside the box that empties it
 * (its ✕) gets [RemoteTextBoxScope.clearButton]. With a [handle], the box before it can go on to it
 * ([RemoteTextBoxScope.goOnTo]).
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun RemoteTextBox(
    title: String,
    modifier: Modifier = Modifier,
    example: String? = null,
    opened: Boolean = false,
    outlined: Boolean = true,
    down: FocusRequester? = null,
    handle: RemoteTextBoxHandle? = null,
    content: @Composable RemoteTextBoxScope.(Modifier) -> Unit,
) {
    if (!LocalRemoteDevice.current) {
        val box = remember { FocusRequester() }
        val touch = remember { TouchTextBox() }
        SideEffect { handle?.open = { runCatching { box.requestFocus() } } }
        Box(modifier) { touch.content(Modifier.focusRequester(box)) }
        return
    }
    var open by rememberSaveable { mutableStateOf(opened) } // coming back to the screen, the focus goes where it was
    SideEffect { handle?.open = { open = true } }
    var hadFocus by remember { mutableStateOf(false) }
    var comeBack by remember { mutableStateOf(false) }
    val state = remember {
        object {
            var lastArrowAt = 0L
            var onTheBox = false // rather than a button inside it (Clear)
            var onTheFrame = false // the box while it's shut: the focus on it, not on its ✕
            var goingOn = false // to the next box, with the keyboard's Next
        }
    }
    val inner = remember { FocusRequester() }
    val outer = remember { FocusRequester() }
    val clear = remember { FocusRequester() }
    val view = remember { BringIntoViewRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    // An arrow is noted before it moves the focus, as the box hears that it has lost it during the move.
    val toDown = Modifier.onPreviewKeyEvent { event ->
        if (down == null || event.key != Key.DirectionDown || event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
        state.lastArrowAt = SystemClock.uptimeMillis()
        runCatching { down.requestFocus() }.isSuccess
    }
    // The ✕ is inside the box, where moving the focus never looks from the box itself: Right goes there by hand (when
    // there is one: not with the box empty), and Left back.
    val toClear = Modifier.onPreviewKeyEvent { event ->
        state.onTheFrame && event.key == Key.DirectionRight && event.type == KeyEventType.KeyDown && runCatching { clear.requestFocus() }.isSuccess
    }
    val scope = remember {
        object : RemoteTextBoxScope {
            override val interactions = MutableInteractionSource()

            override fun goOnTo(next: RemoteTextBoxHandle) {
                state.goingOn = true
                next.open()
            }

            override fun Modifier.clearButton(): Modifier = focusRequester(clear).onPreviewKeyEvent { event ->
                when (event.key) {
                    Key.DirectionLeft -> {
                        if (event.type == KeyEventType.KeyDown) runCatching { outer.requestFocus() }
                        true
                    }
                    Key.DirectionRight -> true
                    // It goes once the box is empty, taking the focus with it: back to the box after its click.
                    Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> {
                        if (event.type == KeyEventType.KeyUp) comeBack = true
                        false
                    }
                    else -> false
                }
            }
        }
    }
    Box(
        modifier.bringIntoViewRequester(view).focusRequester(outer).focusProperties { canFocus = !open }.then(toDown).then(toClear)
            .onFocusChanged { state.onTheFrame = it.isFocused }
            .clickable(if (outlined) scope.interactions else null, if (outlined) null else LocalIndication.current) { open = true },
    ) {
        InterceptPlatformTextInput(remember(title, example) { TitledKeyboard(title, example) }) {
        scope.content(
            Modifier
                .focusProperties { canFocus = open }
                .focusRequester(inner)
                .onFocusChanged {
                    state.onTheBox = it.isFocused
                    if (it.hasFocus) {
                        hadFocus = true
                        state.goingOn = false
                    } else if (hadFocus) { // not when it's only just been opened and is yet to get the focus
                        hadFocus = false
                        open = false
                        // Android lets go of the focus when the keyboard goes away, and it lands on the sidebar: back
                        // here, unless it was an arrow key or the keyboard's Next that moved it on.
                        comeBack = !state.goingOn && SystemClock.uptimeMillis() - state.lastArrowAt > ARROW_MOVED_FOCUS_MS
                    }
                }
                .onPreviewKeyEvent { event ->
                    when (event.key) {
                        Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> {
                            if (state.onTheBox && event.type == KeyEventType.KeyUp) keyboard?.show()
                            state.onTheBox
                        }
                        // The arrows move on rather than along the text in it.
                        else -> {
                            if (event.key in ARROWS) state.lastArrowAt = SystemClock.uptimeMillis()
                            val sideways = event.key == Key.DirectionLeft || event.key == Key.DirectionRight
                            when {
                                !state.onTheBox && sideways -> false // on the ✕, which has its own (clearButton)
                                event.key == Key.DirectionRight && event.type == KeyEventType.KeyDown && runCatching { clear.requestFocus() }.isSuccess -> {
                                    open = false // as when the ✕ is reached from the frame: the focus can go back to that
                                    true
                                }
                                else -> keepFocus(event, focus)
                            }
                        }
                    }
                },
        )
        }
    }
    LaunchedEffect(open) {
        if (open) {
            withFrameNanos { }
            runCatching { inner.requestFocus() }
            view.bringIntoView() // reached with Next, it may be under the keyboard, which is up already
        }
    }
    LaunchedEffect(comeBack) {
        if (comeBack) {
            withFrameNanos { }
            runCatching { outer.requestFocus() }
            comeBack = false
        }
    }
}

/** Another box's way to a [RemoteTextBox], to open it: remembered by what holds them both. */
class RemoteTextBoxHandle {
    internal var open: () -> Unit = {}
}

/** What a [RemoteTextBox]'s content has besides its text box's modifier. */
interface RemoteTextBoxScope {
    /** For the text box's `interactionSource`: it then looks the same with the focus on it as when it's typed in. */
    val interactions: MutableInteractionSource

    /** For the keyboard's Next: on to the box with this handle, to type in that. */
    fun goOnTo(next: RemoteTextBoxHandle)

    /** For the button inside the box that empties it (its ✕), so a remote can reach it: Right from the box. */
    fun Modifier.clearButton(): Modifier
}

private class TouchTextBox : RemoteTextBoxScope {
    override val interactions = MutableInteractionSource()
    override fun goOnTo(next: RemoteTextBoxHandle) = next.open()
    override fun Modifier.clearButton(): Modifier = this
}

/** Tells the keyboard what's being typed, which Compose's own text boxes don't. */
@OptIn(ExperimentalComposeUiApi::class)
private class TitledKeyboard(private val title: String, private val example: String?) : PlatformTextInputInterceptor {
    override suspend fun interceptStartInputMethod(request: PlatformTextInputMethodRequest, nextHandler: PlatformTextInputSession): Nothing =
        nextHandler.startInputMethod(
            PlatformTextInputMethodRequest { info ->
                request.createInputConnection(info).also {
                    info.label = title
                    info.hintText = example
                }
            },
        )
}

/**
 * Pull down to refresh, on a touch screen. Not on a remote: nothing can pull, and the focus scrolling a page looks like a
 * finger doing so, bringing the indicator down. These pages follow Reelhouse's changes by themselves anyway.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RefreshBox(refreshing: Boolean, onRefresh: () -> Unit, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    if (LocalRemoteDevice.current) {
        Box(modifier) { content() }
    } else {
        PullToRefreshBox(isRefreshing = refreshing, onRefresh = onRefresh, modifier = modifier) { content() }
    }
}

/**
 * For the whole app on a remote: an arrow key that finds nowhere to go leaves the focus where it is. Left to itself
 * Android takes the focus away, and then OK does nothing.
 */
fun keepFocus(event: KeyEvent, focus: FocusManager): Boolean {
    val direction = when (event.key) {
        Key.DirectionUp -> FocusDirection.Up
        Key.DirectionDown -> FocusDirection.Down
        Key.DirectionLeft -> FocusDirection.Left
        Key.DirectionRight -> FocusDirection.Right
        else -> return false
    }
    if (event.type == KeyEventType.KeyDown) focus.moveFocus(direction)
    return true
}
