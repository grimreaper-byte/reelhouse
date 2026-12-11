package app.reelhouse.android.ui.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PipLogicTest {
    private val androidWidest = 2.39f // what Android allows, compared as floats
    private fun ratio(s: PipShape) = s.width.toFloat() / s.height

    @Test
    fun `the window takes the picture's own shape`() {
        assertEquals(PipShape(1920, 1080), pipShape(1920, 1080))
        assertEquals(PipShape(720, 576), pipShape(720, 576))
        assertEquals(PipShape(1920, 816), pipShape(1920, 816)) // a 2.35:1 film, just inside Android's limit
    }

    @Test
    fun `anamorphic pixels widen the shape`() {
        // A 720×576 DVD-style picture with 16:9 pixels shows 1024 wide.
        assertEquals(PipShape(1024, 576), pipShape(720, 576, pixelRatio = 1024f / 720f))
        // A ratio of 0 or less (unknown) counts as square pixels.
        assertEquals(PipShape(720, 576), pipShape(720, 576, pixelRatio = 0f))
    }

    @Test
    fun `shapes past Android's limits stay just inside them`() {
        val wide = pipShape(1920, 800) // 2.4:1
        assertTrue(ratio(wide) < androidWidest)
        assertEquals(PipShape(238, 100), wide)
        val veryWide = pipShape(4000, 1000)
        assertEquals(PipShape(238, 100), veryWide)
        val tall = pipShape(500, 1920)
        assertTrue(ratio(tall) > 1 / androidWidest)
        assertEquals(PipShape(100, 238), tall)
    }

    @Test
    fun `an unknown size is 16 by 9`() {
        assertEquals(PipShape(16, 9), pipShape(0, 0))
        assertEquals(PipShape(16, 9), pipShape(1920, 0))
    }

    @Test
    fun `a wider view puts bars at the sides`() {
        // A 4:3 picture in a 2400×1080 phone screen: 1440 wide, centred.
        assertEquals(PipBounds(480, 0, 1920, 1080), pictureBounds(PipBounds(0, 0, 2400, 1080), PipShape(4, 3)))
    }

    @Test
    fun `a taller view puts bars above and below`() {
        // A 16:9 picture in a portrait tablet (1200×1920, starting 50 px down): 675 tall, centred.
        assertEquals(PipBounds(0, 672, 1200, 1347), pictureBounds(PipBounds(0, 50, 1200, 1970), PipShape(16, 9)))
    }

    @Test
    fun `a view with no size yet gives nothing`() {
        assertNull(pictureBounds(PipBounds(0, 0, 0, 0), PipShape(16, 9)))
        assertNull(pictureBounds(PipBounds(10, 10, 10, 500), PipShape(16, 9)))
    }
}
