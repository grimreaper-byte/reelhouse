package app.reelhouse.android.data.api

import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class ReelhouseApiTest {
    private val server = MockWebServer()
    private lateinit var base: String
    private var unauthorized = 0

    @Before
    fun setUp() {
        server.start()
        base = server.url("/").toString().trimEnd('/')
    }

    @After
    fun tearDown() = server.close()

    /** The client signs requests to [base] only, like the app's (AppContainer.tokenFor). */
    private fun api() = ReelhouseApi(
        Http.client { url -> "tok".takeIf { url.toString().startsWith("$base/") } },
        base = { base },
        onUnauthorized = { unauthorized++ },
    )

    private fun json(code: Int, body: String) = MockResponse.Builder().code(code).addHeader("Content-Type", "application/json").body(body).build()

    @Test
    fun `library queries are encoded, and requests carry the sign-in`() = runTest {
        server.enqueue(json(200, """{"library":{"id":3,"name":"Shows","type":"show"},"items":[]}"""))
        api().libraryItems(3, "added", descending = true, filter = "unwatched", genre = "Sci-Fi & Fantasy")
        val req = server.takeRequest()
        assertEquals("/api/libraries/3/items", req.url.encodedPath)
        assertEquals("Sci-Fi & Fantasy", req.url.queryParameter("genre"))
        assertEquals("desc", req.url.queryParameter("order"))
        assertEquals("unwatched", req.url.queryParameter("filter"))
        assertEquals("Bearer tok", req.headers["Authorization"])
        assertEquals("reelhouse", req.headers["X-Requested-With"])
    }

    @Test
    fun `a report sent late says how old it is, and live ones don't`() = runTest {
        server.enqueue(json(200, """{"watched":false,"position":1200}"""))
        server.enqueue(json(200, """{"watched":false,"position":600}"""))
        api().progress(7, 1200.0, 3000.0, "stopped", null, "download", "original", ageMs = 172_800_000)
        api().progress(7, 600.0, 3000.0, "paused", "p1", "direct", "original")
        assertTrue(server.takeRequest().body!!.utf8().contains(""""age":172800000"""))
        assertTrue(!server.takeRequest().body!!.utf8().contains("age"))
    }

    @Test
    fun `marking watched posts the flag`() = runTest {
        server.enqueue(json(200, """{"ok":true,"count":3}"""))
        api().setWatched(9, watched = false)
        val req = server.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/api/items/9/watched", req.url.encodedPath)
        assertEquals("""{"watched":false}""", req.body?.utf8())
    }

    @Test
    fun `search text is passed as is`() = runTest {
        server.enqueue(json(200, """{"movies":[],"shows":[],"episodes":[],"people":[]}"""))
        api().search("Tom & Jerry 50%")
        assertEquals("Tom & Jerry 50%", server.takeRequest().url.queryParameter("q"))
    }

    @Test
    fun `server errors come back as messages, and a refused sign-in is reported`() = runTest {
        server.enqueue(json(404, """{"error":"Not found"}"""))
        val e = assertThrows(ApiException::class.java) { kotlinx.coroutines.runBlocking { api().item(1) } }
        assertEquals("Not found", e.message)
        assertEquals(0, unauthorized)

        server.enqueue(json(401, """{"error":"Sign in required"}"""))
        assertThrows(ApiException::class.java) { kotlinx.coroutines.runBlocking { api().home() } }
        assertEquals(1, unauthorized)
    }

    @Test
    fun `no route means no request`() = runTest {
        val offline = ReelhouseApi(Http.client { null }, base = { null })
        assertThrows(OfflineException::class.java) { kotlinx.coroutines.runBlocking { offline.home() } }
        assertTrue(server.requestCount == 0)
    }

    @Test
    fun `the token never goes to another address`() = runTest {
        server.enqueue(json(200, """{"id":"x","name":"Other","version":"1"}"""))
        // A probe of some other address (as when checking a home address): built from a different base.
        val other = ReelhouseApi(Http.client { url -> "tok".takeIf { url.toString().startsWith("http://192.0.2.1/") } }, base = { null })
        other.serverInfo(base)
        assertNull(server.takeRequest().headers["Authorization"])
    }

    @Test
    fun `changing channel names the stream it leaves, and a live stream is waited for until it has its first seconds`() = runTest {
        server.enqueue(json(200, """{"playId":"abc","url":"/api/live/abc/index.m3u8","radio":false,"quality":"original","qualities":["original","4m-720"]}"""))
        val info = api().playLive("ch1", "original", previousSession = "old")
        val body = server.takeRequest()
        assertEquals("/api/livetv/play/ch1", body.url.encodedPath)
        assertTrue(body.body!!.utf8().contains(""""previousSession":"old""""))
        assertEquals(listOf("original", "4m-720"), info.qualities)

        server.enqueue(MockResponse.Builder().code(404).body("Not ready").build())
        server.enqueue(MockResponse.Builder().code(200).body("#EXTM3U").build())
        server.enqueue(MockResponse.Builder().code(404).body("Session expired").build())
        assertEquals(false, api().livePlaylistReady(info.url))
        assertEquals(true, api().livePlaylistReady(info.url))
        val e = assertThrows(ApiException::class.java) { kotlinx.coroutines.runBlocking { api().livePlaylistReady(info.url) } }
        assertEquals("Session expired", e.message)
    }

    @Test
    fun `a film that isn't on the server - its page, what goes with it, and someone in its cast`() = runTest {
        server.enqueue(json(200, """{"film":{"type":"movie","tmdbId":9361,"title":"The Last of the Mohicans","year":1992,"duration":6720,"genres":["Action"],
            "cast":[{"name":"Daniel Day-Lewis","role":"Hawkeye","profile":null,"tmdbId":11856}],"images":{"poster":"/api/tmdb-image/poster/m.jpg","backdrop":null,"thumb":null}},
            "itemId":null,"request":{"id":5,"username":"kid","mine":false,"canRemove":true},"requests":{"enabled":true,"limit":{"max":3,"open":1}}}"""))
        val page = api().film(9361)
        assertEquals("/api/films/9361", server.takeRequest().url.encodedPath)
        assertEquals("The Last of the Mohicans", page.film.title)
        assertEquals(11856L, page.film.cast.single().tmdbId)
        assertNull(page.itemId)
        assertTrue(page.request!!.canRemove)
        assertEquals(3, page.requests.limit?.max)

        server.enqueue(json(200, """{"similar":[],"byCast":[]}"""))
        api().filmRelated(9361)
        assertEquals("/api/films/9361/related", server.takeRequest().url.encodedPath)

        server.enqueue(json(200, """{"name":"Daniel Day-Lewis","others":{"status":"ok","items":[{"tmdbId":9361,"title":"The Last of the Mohicans"}]},"filmPages":true}"""))
        assertTrue(api().person("Daniel Day-Lewis", null, 11856).filmPages)
        server.takeRequest().url.let {
            assertEquals("11856", it.queryParameter("tmdb"))
            assertNull(it.queryParameter("item"))
        }

        // A server from before these pages: the films are listed, with nothing to open.
        server.enqueue(json(200, """{"name":"Daniel Day-Lewis","others":{"status":"ok","items":[]}}"""))
        assertEquals(false, api().person("Daniel Day-Lewis", 7).filmPages)
    }

    @Test
    fun `Home asks for Coming soon, and a show in it has its own page and request`() = runTest {
        server.enqueue(json(200, """{"hubs":[],"libraries":[]}"""))
        api().home()
        assertEquals("channels=1&soon=1", server.takeRequest().url.encodedQuery)
        server.enqueue(json(200, """{"film":{"type":"show","tmdbId":7,"title":"A Show","comingOn":"2027-01-06"},"itemId":null,"request":null,"requests":{"enabled":true,"limit":null}}"""))
        assertEquals("2027-01-06", api().film(7, show = true).film.comingOn)
        assertEquals("/api/shows/7", server.takeRequest().url.encodedPath)
        server.enqueue(json(200, """{"similar":[],"byCast":[]}"""))
        api().filmRelated(7, show = true)
        assertEquals("/api/shows/7/related", server.takeRequest().url.encodedPath)
        val asked = """{"request":{"id":3,"type":"show","tmdbId":7,"title":"A Show","requestedAt":1,"user":{"id":2,"username":"sam"}}}"""
        server.enqueue(json(201, asked))
        assertEquals("show", api().addRequest(7, show = true).type)
        assertEquals("""{"tmdbId":7,"type":"show"}""", server.takeRequest().body?.utf8())
    }

    @Test
    fun `requests - the list, finding films, asking and removing`() = runTest {
        server.enqueue(json(200, """{"available":true,"requests":[{"id":4,"tmdbId":949,"title":"Heat","year":1995,"poster":"/api/tmdb-image/poster/heat.jpg",
            "overview":null,"requestedAt":1793145600000,"user":{"id":2,"username":"sam","avatar":null},"canRemove":true}]}"""))
        val list = api().requests()
        assertEquals("Heat", list.requests.single().title)
        assertEquals("sam", list.requests.single().user.username)

        server.enqueue(json(200, """{"results":[{"tmdbId":949,"title":"Heat","year":1995,"poster":null,"onServer":7,"request":null},
            {"type":"show","tmdbId":949,"title":"Heat","year":2023,"onServer":null,"request":{"id":5,"username":"kid","mine":false}}]}"""))
        val films = api().searchFilms("heat & dust 1995")
        assertEquals(7L, films[0].onServer)
        assertEquals("kid", films[1].request?.username)
        server.takeRequest() // the list
        val found = server.takeRequest().url
        assertEquals("heat & dust 1995", found.queryParameter("q"))
        assertEquals("1", found.queryParameter("shows"))
        assertEquals(listOf("movie-949", "show-949"), films.map { it.key }) // TMDB numbers them separately

        server.enqueue(json(201, """{"request":{"id":6,"tmdbId":9361,"title":"The Last of the Mohicans","requestedAt":1,"user":{"id":1,"username":"me"},"canRemove":true}}"""))
        assertEquals(6L, api().addRequest(9361).id)
        val asked = server.takeRequest()
        assertEquals("POST", asked.method)
        assertEquals("""{"tmdbId":9361}""", asked.body!!.utf8())

        server.enqueue(json(200, """{"ok":true}"""))
        api().removeRequest(6)
        assertEquals("DELETE /api/requests/6", server.takeRequest().let { "${it.method} ${it.url.encodedPath}" })
        server.enqueue(json(200, """{"removed":2}"""))
        assertEquals(2, api().removeAllRequests())

        server.enqueue(json(409, """{"error":"sam has already asked for it"}"""))
        val e = assertThrows(ApiException::class.java) { kotlinx.coroutines.runBlocking { api().addRequest(949) } }
        assertEquals("sam has already asked for it", e.message)
    }

    @Test
    fun `renaming this app patches its sign-in, and another app's name comes back as Reelhouse's reason`() = runTest {
        server.enqueue(json(200, """{"name":"Living room"}"""))
        assertEquals("Living room", api().renameDevice("ab/c", "Living room"))
        val req = server.takeRequest()
        assertEquals("PATCH", req.method)
        assertEquals("/api/me/devices/ab%2Fc", req.url.encodedPath)
        assertEquals("""{"name":"Living room"}""", req.body?.utf8())
        assertEquals("Bearer tok", req.headers["Authorization"])
        server.enqueue(json(409, """{"error":"Another of your apps is already called that"}"""))
        val e = assertThrows(ApiException::class.java) { kotlinx.coroutines.runBlocking { api().renameDevice("abc", "Pixel 8") } }
        assertEquals("Another of your apps is already called that", e.message)
    }
}
