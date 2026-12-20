package app.reelhouse.android.data.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.sin
import kotlin.math.sqrt

class VolumeShaperTest {
    private val rate = 48_000

    /** Stereo, the right channel half as loud: [seconds] of a 440 Hz tone with peaks of [db] dBFS. */
    private fun tone(db: Float, seconds: Int = 3): ByteBuffer {
        val frames = rate * seconds
        val top = VolumeShaper.decibels(db) * 32767
        val out = ByteBuffer.allocate(frames * 4).order(ByteOrder.nativeOrder())
        for (n in 0 until frames) {
            val v = top * sin(2 * PI * 440 * n / rate)
            out.putShort(v.toInt().toShort()).putShort((v / 2).toInt().toShort())
        }
        return out.apply { flip() }
    }

    private fun shape(input: ByteBuffer, settings: VolumeSettings): ShortArray {
        val shaper = VolumeShaper(rate, 2)
        val out = ByteBuffer.allocate(input.remaining()).order(ByteOrder.nativeOrder())
        // In uneven pieces, as the player hands it over.
        while (input.hasRemaining()) shaper.shape(input, out, minOf(1021, input.remaining() / 4), settings)
        out.flip()
        return ShortArray(out.remaining() / 2) { out.getShort() }
    }

    /** The last second's loudness (dB) of one channel. */
    private fun level(sound: ShortArray, channel: Int = 0): Double {
        var sum = 0.0
        val from = sound.size / 2 - rate
        for (n in from until sound.size / 2) sum += (sound[2 * n + channel] / 32768.0).let { it * it }
        return 10 * log10(sum / rate)
    }

    private fun peak(sound: ShortArray) = sound.maxOf { abs(it.toInt()) } / 32768f

    @Test
    fun quietComesUpAndLoudStaysPut() {
        val on = VolumeSettings(normalise = true)
        val quiet = level(shape(tone(-40f), on))
        val loud = level(shape(tone(-10f), on))
        // 30 dB apart, and as ffmpeg's filters give it: about −43 dB in, −28 out; −13 in, −17 out.
        assertEquals(-28.0, quiet, 2.0)
        assertEquals(-17.0, loud, 2.0)
        assertTrue("loud is still louder", loud > quiet + 6)
    }

    @Test
    fun amplifiesByTheDecibelsAskedUntilItWouldClip() {
        val before = level(shape(tone(-40f), VolumeSettings()))
        assertEquals(12.0, level(shape(tone(-40f), VolumeSettings(boostDb = 12))) - before, 0.1)
        for (s in listOf(VolumeSettings(boostDb = 30), VolumeSettings(boostDb = 30, normalise = true))) {
            val sound = shape(tone(-3f), s)
            assertTrue("peak ${peak(sound)}", peak(sound) <= 0.841f)
            // Held back as a whole, so the channels keep their balance.
            assertEquals(6.0, level(sound, 0) - level(sound, 1), 0.1)
        }
    }

    @Test
    fun aJumpIntoLoudSoundDoesNotStartWithAPop() {
        val sound = shape(tone(-6f), VolumeSettings(normalise = true))
        val start = peak(sound.copyOf(rate / 50)) // the first 10 ms
        assertEquals(peak(sound.copyOfRange(sound.size / 2, sound.size)), start, 0.03f)
    }

    @Test
    fun silenceStaysSilent() {
        val silent = ByteBuffer.allocate(rate * 4).order(ByteOrder.nativeOrder())
        assertEquals(0, shape(silent, VolumeSettings(boostDb = 30, normalise = true)).maxOf { abs(it.toInt()) })
        assertTrue(sqrt(VolumeShaper.evenedGain(0f)) == 1f)
    }

    @Test
    fun theCurveHasNoStep() {
        var last = -200.0
        for (db10 in -600..0) {
            val x = VolumeShaper.decibels(db10 / 10f)
            val out = 20 * log10((x * VolumeShaper.evenedGain(x)).toDouble())
            assertTrue("at ${db10 / 10f} dB", out > last && (last < -100 || out - last < 0.11))
            last = out
        }
        assertEquals(-27.0, last, 0.1) // full scale: −36 + 36/4
    }
}
