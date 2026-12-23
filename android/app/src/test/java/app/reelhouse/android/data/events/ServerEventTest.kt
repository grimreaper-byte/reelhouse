package app.reelhouse.android.data.events

import app.reelhouse.android.data.model.Defaults
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The events server/events.js sends, as the app reads them. */
class ServerEventTest {
    @Test
    fun `a library change names its library`() {
        assertEquals(ServerEvent.LibraryChanged(2), parseServerEvent("library", """{"libraryId":2,"version":17,"added":3}"""))
        assertEquals(ServerEvent.LibraryChanged(2), parseServerEvent("library", """{"libraryId":2,"version":18,"metadata":true}"""))
    }

    @Test
    fun `a deleted library concerns every screen`() {
        assertEquals(ServerEvent.LibraryChanged(null), parseServerEvent("library", """{"libraryId":2,"version":19,"deleted":true}"""))
    }

    @Test
    fun `watch state changes list the items`() {
        assertEquals(ServerEvent.StateChanged(setOf(11L, 12L)), parseServerEvent("state", """{"itemIds":[11,12]}"""))
    }

    @Test
    fun `changed defaults carry the new values`() {
        assertEquals(
            ServerEvent.DefaultsChanged(Defaults(remoteQuality = "2m-720", allowDownloads = false)),
            parseServerEvent("defaults", """{"remoteQuality":"2m-720","allowDownloads":false}"""),
        )
    }

    @Test
    fun `Live TV turned on or off asks for the account's access again`() {
        assertEquals(ServerEvent.LiveTvChanged, parseServerEvent("livetv", "{}"))
    }

    @Test
    fun `a change to the requests carries how many there are`() {
        assertEquals(ServerEvent.RequestsChanged(3), parseServerEvent("requests", """{"count":3}"""))
        assertEquals(ServerEvent.RequestsChanged(0), parseServerEvent("requests", "{}"))
    }

    @Test
    fun `what was added comes ready worded`() {
        val one = NewTitle("New film", "Agent 327", "2017", "/api/images/61/poster?v=7")
        val rest = NewTitle("Also new", "3 more films")
        assertEquals(
            ServerEvent.TitlesAdded(listOf(one, rest)),
            parseServerEvent(
                "added",
                """{"libraryId":1,"notes":[{"heading":"New film","title":"Agent 327","text":"2017","image":"/api/images/61/poster?v=7"},""" +
                    """{"heading":"Also new","title":"3 more films","text":"","image":null}]}""",
            ),
        )
        assertNull(parseServerEvent("added", """{"libraryId":1}"""))
    }

    @Test
    fun `other events and broken data are ignored`() {
        assertNull(parseServerEvent("hello", """{"version":1}"""))
        assertNull(parseServerEvent("something-new", """{}"""))
        assertNull(parseServerEvent("library", "not json"))
    }

    @Test
    fun `Home is loaded again for what it shows, not for every few seconds of someone's film`() {
        val state = """{"targetId":"t1","state":{"itemId":5,"title":"Heat","state":"playing","position":600},"controls":null}"""
        val playing = parseServerEvent("remote-state", state)
        assertTrue(playing is ServerEvent.RemoteStateChanged)
        assertFalse(changesHome(playing!!))
        for (type in listOf("remote-targets", "remote-hello")) assertFalse(type, changesHome(parseServerEvent(type, "{}")!!))
        assertFalse(changesHome(parseServerEvent("requests", """{"enabled":true,"count":3}""")!!))
        assertTrue(changesHome(parseServerEvent("library", """{"libraryId":2,"version":17,"added":3}""")!!))
        assertTrue(changesHome(parseServerEvent("state", """{"itemIds":[11]}""")!!))
        assertTrue(changesHome(parseServerEvent("state", """{"itemIds":[]}""")!!)) // a channel in Continue Watching
        assertTrue(changesHome(ServerEvent.LiveTvChanged))
    }
}
