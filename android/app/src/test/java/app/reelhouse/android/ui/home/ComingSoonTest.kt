package app.reelhouse.android.ui.home

import app.reelhouse.android.data.AppJson
import app.reelhouse.android.data.model.HomeResponse
import app.reelhouse.android.data.model.Item
import app.reelhouse.android.data.model.ItemDetails
import app.reelhouse.android.ui.common.dayText
import app.reelhouse.android.ui.components.comingLine
import app.reelhouse.android.ui.item.metaLine
import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Locale

/** Home's Coming soon: films and shows that aren't on the server, so with TMDB's ids and none of Reelhouse's. */
class ComingSoonTest {
    private val row = AppJson.decodeFromString(
        HomeResponse.serializer(),
        """{"hubs":[{"id":"soon","title":"Coming soon","style":"poster","items":[
            {"type":"movie","tmdbId":7,"title":"A Film","year":2026,"airDate":"2026-12-18","images":{"poster":"/api/tmdb-image/poster/a.jpg","backdrop":null,"thumb":null}},
            {"type":"show","tmdbId":7,"title":"A Show","year":2027,"airDate":"2027-01-06","images":{"poster":"/api/tmdb-image/poster/b.jpg","backdrop":null,"thumb":null}}]}]}""",
    ).hubs.single().items

    @Test
    fun `a film and a show with the same TMDB number are two cards`() {
        assertEquals(listOf("movie-7", "show-7"), row.map(::cardKey))
        assertEquals(12L, cardKey(Item(id = 12, type = "movie", title = "Heat")))
    }

    @Test
    fun `what each is, and the day it's out`() {
        assertEquals(listOf("Movie · 18 Dec", "TV show · 6 Jan"), row.map { comingLine(it, Locale.UK) })
        assertEquals("Movie", comingLine(Item(type = "movie", title = "No date"), Locale.UK))
    }

    @Test
    fun `its page says the day while that's still to come, and the year after`() {
        val film = Item(type = "movie", title = "A Film", year = 2026, contentRating = "12A")
        assertEquals("Coming ${dayText("2026-12-18")} · 12A", metaLine(ItemDetails(film.copy(comingOn = "2026-12-18"))))
        assertEquals("2026 · 12A", metaLine(ItemDetails(film)))
        assertEquals("18 Dec 2026", dayText("2026-12-18", Locale.UK))
    }
}
