package app.reelhouse.android.ui.components

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.reelhouse.android.data.model.User
import app.reelhouse.android.ui.theme.Palette

private const val MAX_FACES = 3 // pictures on a line of people (their names all follow)

/**
 * People under a cover, as Requests shows who asked: their pictures (overlapping when there are several, each ringed
 * in the page's colour), then [label] (their names, by default). Manage Recordings' who set it, Home's Watched by
 * Others. [nobody] shows instead when there's no one.
 */
@Composable
fun PeopleLine(people: List<User>, label: String = people.joinToString(", ") { it.username }, nobody: String = "") {
    if (people.isEmpty()) {
        if (nobody.isNotEmpty()) Text(nobody, style = MaterialTheme.typography.bodySmall, color = Palette.TextFaint, modifier = Modifier.padding(top = 4.dp))
        return
    }
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy((-6).dp)) {
            people.take(MAX_FACES).forEach { AvatarCircle(it, 18, Modifier.border(1.dp, Palette.Background, CircleShape)) }
        }
        Spacer(Modifier.width(6.dp))
        Text(label, style = MaterialTheme.typography.bodySmall, color = Palette.TextDim, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
