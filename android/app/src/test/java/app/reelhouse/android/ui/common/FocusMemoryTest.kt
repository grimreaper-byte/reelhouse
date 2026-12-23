package app.reelhouse.android.ui.common

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Where a remote's focus starts on a page whose content arrives after its top bar, and what it comes back to. */
class FocusMemoryTest {
    private var remembered: String? = null

    /** A page being opened, for the first time or again. */
    private fun page() = FocusMemory({ remembered }, { remembered = it })

    private fun FocusMemory.move(from: String, to: String) {
        keyed = true
        left(from)
        focused(to)
    }

    @Test
    fun `the first film takes the focus from what only held it while the page loaded`() {
        val page = page()
        page.focused("top/search") // Android, as the page opens
        assertTrue(page.wants("film-1", first = true))
        assertFalse(page.wants("film-2", first = false))
        page.left("top/search")
        page.focused("film-1", first = true)
        assertEquals("film-1", remembered)
        assertFalse("another first one leaves it alone", page.wants("film-9", first = true))
    }

    @Test
    fun `a key that led nowhere chose nothing`() {
        val page = page()
        page.focused("top/search")
        page.keyed = true
        assertTrue(page.wants("film-1", first = true))
    }

    @Test
    fun `it stays where the remote went while the page loaded`() {
        val page = page()
        page.focused("top/search")
        page.move("top/search", "top/settings")
        assertFalse(page.wants("film-1", first = true))
        page.move("top/settings", "top/search") // chosen this time
        assertFalse(page.wants("film-1", first = true))
    }

    @Test
    fun `it stays in the sidebar if the remote went there while the page loaded`() {
        val page = page()
        page.focused("top/search")
        page.keyed = true
        page.left("top/search")
        assertFalse(page.wants("film-1", first = true))
    }

    @Test
    fun `coming back to a page goes to what was opened from it`() {
        remembered = "top/search"
        val page = page()
        assertTrue(page.wants("top/search", first = false))
        assertFalse(page.wants("film-1", first = true))
    }

    @Test
    fun `coming back while the page loads again still goes to the film that was opened`() {
        remembered = "film-7"
        val page = page()
        page.focused("top/search")
        assertFalse(page.wants("film-1", first = true))
        assertTrue(page.wants("film-7", first = false))
        page.left("top/search")
        page.focused("film-7")
        assertEquals("film-7", remembered)
        assertFalse(page.wants("top/search", first = false))
        assertFalse(page.wants("film-1", first = true))
    }

    @Test
    fun `a button opened while the page loaded is what the page comes back to`() {
        val page = page()
        page.focused("top/search")
        page.keyed = true
        page.left("top/search") // its own page is over this one
        assertTrue(page().wants("top/search", first = false))
    }

    @Test
    fun `a first film that's there at once keeps the focus`() {
        val page = page()
        page.focused("film-1", first = true)
        assertFalse(page.wants("film-9", first = true))
    }
}
