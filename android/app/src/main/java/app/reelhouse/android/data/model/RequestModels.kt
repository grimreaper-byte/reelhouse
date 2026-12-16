package app.reelhouse.android.data.model

import kotlinx.serialization.Serializable

/** Requested films for the sidebar, from GET /api/me: how many there are, and whether films can be asked for (TMDB is set up). */
@Serializable
data class RequestsAccess(val count: Int = 0, val available: Boolean = false)

/** A film or show someone asked for (server/requests.js): its poster through Reelhouse, who asked and when (ms). */
@Serializable
data class FilmRequest(
    val id: Long,
    /** movie | show (asked for from Home's Coming soon, servers from 0.32.0) */
    val type: String = "movie",
    val tmdbId: Long,
    val title: String,
    val year: Int? = null,
    val poster: String? = null,
    val overview: String? = null,
    val requestedAt: Long,
    val user: User,
    /** Your own, or any for an admin. */
    val canRemove: Boolean = false,
)

/** GET /api/requests */
@Serializable
data class RequestsResponse(val available: Boolean = false, val requests: List<FilmRequest> = emptyList())

/** Who already asked for a film found in a search, or on its page (there also whether you may remove it). */
@Serializable
data class RequestedBy(val id: Long, val username: String, val mine: Boolean = false, val canRemove: Boolean = false)

/** How many requests someone may have waiting at once, and how many they have (Settings → General, set by an admin). */
@Serializable
data class RequestLimit(val max: Int, val open: Int)

/** Whether this account can ask for films, and its limit (none when null). */
@Serializable
data class CanRequest(val enabled: Boolean = false, val limit: RequestLimit? = null)

/**
 * GET /api/films/:tmdbId, /api/shows/:tmdbId — a film or show that isn't on the server: [film] as one on it would be,
 * without an id, a file or a watched state. [itemId] is set when it's on the server after all: that item's page is the
 * one to show.
 */
@Serializable
data class FilmPage(val film: Item, val itemId: Long? = null, val request: RequestedBy? = null, val requests: CanRequest = CanRequest())

/** A film or show found on TMDB to ask for: already on the server (the item to open), already asked for, or neither. */
@Serializable
data class FilmResult(
    /** movie | show (TMDB numbers them separately) */
    val type: String = "movie",
    val tmdbId: Long,
    val title: String,
    val year: Int? = null,
    val poster: String? = null,
    val overview: String? = null,
    val onServer: Long? = null,
    val request: RequestedBy? = null,
) {
    /** Tells it apart from the others found. */
    val key: String get() = "$type-$tmdbId"
}

/** GET /api/requests/search */
@Serializable
data class FilmSearchResponse(val results: List<FilmResult> = emptyList())

/** POST /api/requests */
@Serializable
data class RequestResponse(val request: FilmRequest)

/** DELETE /api/requests (admins) */
@Serializable
data class RemovedResponse(val removed: Int = 0)
