package app.reelhouse.android.data.events

import org.junit.Assert.assertEquals
import org.junit.Test

/** The notes in the corner when something is added: one at a time, and not for ever. */
class NewTitlesTest {
    private fun titles(vararg names: String) = names.map { NewTitle(title = it) }
    private fun names(list: List<WaitingTitle>) = list.map { it.title.title }

    @Test
    fun `they wait their turn, each told apart`() {
        val first = enqueue(emptyList(), titles("A", "B"), 0)
        val more = enqueue(first, titles("A"), 2)
        assertEquals(listOf("A", "B", "A"), names(more))
        assertEquals(listOf(0, 1, 2), more.map { it.n })
    }

    @Test
    fun `too many - the latest, after the one on screen`() {
        val many = ('A'..'J').map { it.toString() }.toTypedArray()
        assertEquals(('C'..'J').map(Char::toString), names(enqueue(emptyList(), titles(*many), 0)))
        val showing = enqueue(emptyList(), titles("Now", "Next"), 0)
        assertEquals(listOf("Now") + ('D'..'J').map(Char::toString), names(enqueue(showing, titles(*many), 2)))
    }
}
