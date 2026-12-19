package app.reelhouse.android.data.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Subtitles read once from the file, and read again when they're made later (DelayedTextRenderer). */
class SubtitleMemoryTest {
    private val memory = SubtitleMemory().apply { for (s in listOf(2L, 5, 9, 14)) add(s * SECOND, byteArrayOf(s.toByte())) }

    private fun readAgain(): List<Long> = buildList {
        while (true) {
            add((memory.peek() ?: break).timeUs / SECOND)
            memory.taken()
        }
    }

    @Test
    fun `nothing to read again until it goes back`() {
        assertEquals(0, memory.waiting)
        assertNull(memory.peek())
    }

    @Test
    fun `back to a time - those from then on, in order, then the file again`() {
        memory.rewind(4 * SECOND)
        assertEquals(3, memory.waiting)
        assertEquals(listOf(5L, 9L, 14L), readAgain())
        assertNull(memory.peek())
        memory.add(20 * SECOND, byteArrayOf(20)) // the file went on
        assertEquals(0, memory.waiting)
        memory.rewind(14 * SECOND)
        assertEquals(listOf(14L, 20L), readAgain())
    }

    @Test
    fun `looking at one leaves it there`() {
        memory.rewind(0)
        assertEquals(2 * SECOND, memory.peek()?.timeUs)
        assertEquals(2 * SECOND, memory.peek()?.timeUs)
        memory.taken()
        assertEquals(5 * SECOND, memory.peek()?.timeUs)
    }

    @Test
    fun `back to after the last one, or after a jump - nothing`() {
        memory.rewind(15 * SECOND)
        assertEquals(0, memory.waiting)
        memory.clear()
        memory.rewind(0)
        assertEquals(0, memory.waiting)
    }

    private companion object {
        const val SECOND = 1_000_000L
    }
}
