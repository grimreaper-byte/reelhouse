package app.reelhouse.android.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.reelhouse.android.container
import app.reelhouse.android.data.events.NewTitle
import app.reelhouse.android.data.events.SHOW_MS
import app.reelhouse.android.ui.common.LocalRemoteDevice
import app.reelhouse.android.ui.components.RemoteImage
import app.reelhouse.android.ui.player.rememberInPip
import app.reelhouse.android.ui.theme.Palette
import kotlinx.coroutines.delay

private const val SLIDE_MS = 250

/**
 * A film or episode was just added (data/events/NewTitles.kt): a note in the top right corner for a few seconds, over
 * the page or the player. Under the page's top bar, which has its buttons there; [overPlayer], the corner itself. It's
 * only there to be read: it never takes the focus, and taps go to what's under it.
 */
@Composable
fun NewTitleNote(overPlayer: Boolean) {
    val notes = LocalContext.current.container.newTitles
    val waiting by notes.waiting.collectAsState()
    val remote = LocalRemoteDevice.current
    val note = waiting.firstOrNull()
    LaunchedEffect(note) {
        if (note == null) return@LaunchedEffect
        delay(SHOW_MS)
        notes.done(note)
    }
    if (rememberInPip()) return // a small window has no room for it
    Box(
        Modifier
            .fillMaxSize()
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
            .padding(
                top = if (overPlayer) (if (remote) 24.dp else 12.dp) else 68.dp,
                start = 12.dp,
                end = if (remote) 24.dp else 12.dp,
            ),
        contentAlignment = Alignment.TopEnd,
    ) {
        AnimatedContent(
            note,
            transitionSpec = {
                (fadeIn(tween(SLIDE_MS)) + slideInHorizontally(tween(SLIDE_MS)) { it / 6 }) togetherWith
                    (fadeOut(tween(SLIDE_MS)) + slideOutHorizontally(tween(SLIDE_MS)) { it / 6 }) using null
            },
            contentAlignment = Alignment.TopEnd,
            label = "new title",
        ) { shown ->
            if (shown != null) Card(shown.title)
        }
    }
}

@Composable
private fun Card(title: NewTitle) {
    val shape = RoundedCornerShape(8.dp)
    Row(
        Modifier
            .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }
            .shadow(12.dp, shape)
            .clip(shape)
            .background(Palette.Elevated2)
            .border(1.dp, Palette.Border, shape)
            .widthIn(max = 340.dp)
            .height(IntrinsicSize.Min),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.width(3.dp).fillMaxHeight().background(Palette.Accent))
        Box(
            Modifier.padding(10.dp).size(44.dp, 66.dp).clip(RoundedCornerShape(4.dp)).background(Palette.Elevated3),
            contentAlignment = Alignment.Center,
        ) {
            if (title.image != null) RemoteImage(title.image, 44.dp, contentDescription = null, modifier = Modifier.fillMaxSize(), placeholder = Palette.Elevated3)
            else Icon(Icons.Filled.Movie, contentDescription = null, tint = Palette.TextFaint)
        }
        Column(Modifier.padding(top = 10.dp, bottom = 10.dp, end = 18.dp), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(title.heading, style = MaterialTheme.typography.labelMedium, color = Palette.Accent, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(title.title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = Palette.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (title.text.isNotEmpty()) Text(title.text, style = MaterialTheme.typography.bodyMedium, color = Palette.TextDim, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
