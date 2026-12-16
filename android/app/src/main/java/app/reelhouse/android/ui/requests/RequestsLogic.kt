package app.reelhouse.android.ui.requests

import app.reelhouse.android.data.model.FilmRequest
import app.reelhouse.android.data.model.FilmResult
import app.reelhouse.android.data.model.RequestLimit
import app.reelhouse.android.data.model.RequestedBy
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** What a film found in a search offers: opening it (it's on the server), who asked for it, or asking for it. */
sealed interface FilmAction {
    data class Open(val itemId: Long) : FilmAction
    data class AskedFor(val label: String) : FilmAction
    data object Ask : FilmAction
}

fun filmAction(film: FilmResult): FilmAction = when {
    film.onServer != null -> FilmAction.Open(film.onServer)
    film.request != null -> FilmAction.AskedFor(askedFor(film.request))
    else -> FilmAction.Ask
}

/** Who asked for a film. */
fun askedFor(request: RequestedBy): String = if (request.mine) "You asked for it" else "Asked for by ${request.username}"

/** Why someone can't ask for another: they have as many requests waiting as they may. Null when they can. */
fun limitReached(limit: RequestLimit?): String? = limit?.takeIf { it.open >= it.max }?.let {
    "You can have ${it.max} request${if (it.max == 1) "" else "s"} waiting at a time; you have ${it.open}. " +
        "To ask for another, remove one of yours, or wait for one of them to arrive."
}

/** The day a film was asked for, as the phone writes dates: "28 Oct 2026". */
fun requestedDay(request: FilmRequest, locale: Locale = Locale.getDefault(), zone: ZoneId = ZoneId.systemDefault()): String =
    DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).format(Instant.ofEpochMilli(request.requestedAt).atZone(zone))

/** Removing someone else's request (an admin can) asks first; your own goes at once, as on the web. */
fun removalNeedsConfirming(request: FilmRequest, myId: Long?): Boolean = request.user.id != myId
