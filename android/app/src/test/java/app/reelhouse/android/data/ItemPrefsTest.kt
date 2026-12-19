package app.reelhouse.android.data

import app.reelhouse.android.data.store.ItemChoices
import app.reelhouse.android.data.store.withChoices
import app.reelhouse.android.data.store.withDelay
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the player remembers per film (the web player's itemPrefs). */
class ItemPrefsTest {
    @Test
    fun `a delay per track, and none is kept for 0`() {
        val one = withDelay(emptyMap(), "1", 250)
        assertEquals(mapOf("1" to 250), one)
        val two = withDelay(one, "2", -50)
        assertEquals(mapOf("1" to 250, "2" to -50), two)
        assertEquals(mapOf("2" to -50), withDelay(two, "1", 0))
        assertTrue(withDelay(emptyMap(), "1", 0).isEmpty())
    }

    @Test
    fun `the latest are kept, and the longest unchanged go`() {
        var all = emptyMap<Long, ItemChoices>()
        for (id in 1L..5L) all = withChoices(all, id, ItemChoices(audio = id.toInt()), now = 100 + id, max = 5)
        all = withChoices(all, 1, ItemChoices(audio = 9), now = 200, max = 5) // changed again: not the oldest now
        all = withChoices(all, 6, ItemChoices(audio = 6), now = 201, max = 5)
        assertEquals(setOf(1L, 3L, 4L, 5L, 6L), all.keys)
        assertEquals(9, all[1]?.audio)
        assertNull(all[2])
    }

    @Test
    fun `they survive being written and read`() {
        val all = withChoices(emptyMap(), 58, ItemChoices(audio = 2, audioDelay = mapOf("2" to 120), subDelay = mapOf("s3" to -1500)), now = 7)
        val text = AppJson.encodeToString(all)
        assertEquals(all, AppJson.decodeFromString<Map<Long, ItemChoices>>(text))
    }
}
