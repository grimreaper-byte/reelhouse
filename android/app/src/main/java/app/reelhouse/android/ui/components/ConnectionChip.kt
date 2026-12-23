package app.reelhouse.android.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import app.reelhouse.android.data.connection.ConnectionManager
import app.reelhouse.android.data.connection.ConnectionManager.Phase
import app.reelhouse.android.data.connection.Route
import app.reelhouse.android.ui.theme.Palette

/** How the app reaches Reelhouse, in words. */
fun routeLabel(state: ConnectionManager.State): String = when (state.phase) {
    Phase.SignedOut -> "Not paired"
    Phase.Connecting -> "Connecting…"
    Phase.Offline -> "Offline"
    Phase.Connected -> when (state.route) {
        is Route.Home -> "At home"
        is Route.Tunnel -> "Tunnel"
        is Route.Web -> "Web"
        null -> "Connected"
    }
}

private fun routeColor(state: ConnectionManager.State): Color = when (state.phase) {
    Phase.Connected -> if (state.route is Route.Home) Palette.Ok else Palette.Accent
    Phase.Offline -> Palette.Danger
    else -> Palette.TextFaint
}

/**
 * How the app reaches Reelhouse: a coloured dot and the words. [compact] (the top bar): the dot alone, with the words
 * for screen readers. It's only to look at: nothing to touch, and a remote passes it by. Settings shows it in full.
 */
@Composable
fun ConnectionChip(state: ConnectionManager.State, modifier: Modifier = Modifier, compact: Boolean = false) {
    if (compact) {
        Box(
            modifier.size(32.dp).semantics { contentDescription = "Connection: " + routeLabel(state) },
            contentAlignment = Alignment.Center,
        ) {
            Box(Modifier.size(10.dp).clip(CircleShape).background(routeColor(state)))
        }
        return
    }
    Row(
        modifier.clip(RoundedCornerShape(12.dp)).background(Palette.Elevated2).padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(routeColor(state)))
        Text(routeLabel(state), style = MaterialTheme.typography.labelMedium, color = Palette.TextDim)
    }
}
