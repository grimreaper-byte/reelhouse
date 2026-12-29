package app.reelhouse.android.data.playback

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.pow

/**
 * The viewer's volume settings on this device, for everything played here: [normalise] evens out quiet and loud, and
 * [boostDb] makes it all louder (0 to [MAX_BOOST_DB] dB), as Kodi's volume amplification does.
 */
data class VolumeSettings(val boostDb: Int = 0, val normalise: Boolean = false) {
    val on: Boolean get() = normalise || boostDb > 0
}

const val MAX_BOOST_DB = 30

/**
 * The same sound as the server makes for players that can't do it themselves (server/transcode/volume.js, through
 * ffmpeg's acompressor), and the web player (web/js/volume-shaper.js): sound over −36 dBFS grows by only a quarter as
 * much, and all of it is made 16 dB louder, so quiet speech comes up and loud scenes stay put. Then the amplification,
 * and a limiter that keeps it from clipping. All channels move together. One per stream: it remembers the last moments.
 */
class VolumeShaper(sampleRate: Int, private val channels: Int) {
    private val attack = coefficient(ATTACK_MS, sampleRate)
    private val release = coefficient(RELEASE_MS, sampleRate)
    private val letGo = 1 - exp(-1f / (LIMITER_RELEASE_S * sampleRate))
    private var level = 0f
    private var evened = 1f
    private var limit = 1f
    private var frame = 0

    /** Shapes [frames] frames of 16-bit sound from [input] into [output] (both at their positions, which move on). */
    fun shape(input: ByteBuffer, output: ByteBuffer, frames: Int, settings: VolumeSettings) {
        val gain = decibels(settings.boostDb + if (settings.normalise) MAKEUP_DB else 0f)
        // Starting (a jump, too): at the level of the sound coming, or its first instant would be made too loud.
        if (!settings.normalise) level = 0f else if (level == 0f) level = loudest(input, frames * channels)
        repeat(frames) {
            val at = input.position()
            var peak = 0
            for (c in 0 until channels) peak = maxOf(peak, abs(input.getShort(at + 2 * c).toInt()))
            val p = peak / 32768f
            if (settings.normalise) {
                level += (p - level) * (if (p > level) attack else release)
                // The curve changes slowly beside the sound: worked out for every eighth frame.
                if (frame++ and 7 == 0) evened = evenedGain(level)
            }
            val g = gain * if (settings.normalise) evened else 1f
            val most = if (p * g > CEILING) CEILING / (p * g) else 1f
            limit = if (most < limit) most else minOf(most, limit + (1 - limit) * letGo)
            for (c in 0 until channels) {
                val v = input.getShort(at + 2 * c) * g * limit
                output.putShort(Math.round(v).coerceIn(-32768, 32767).toShort())
            }
            input.position(at + 2 * channels)
        }
    }

    private fun loudest(input: ByteBuffer, samples: Int): Float {
        var peak = 0
        for (n in 0 until samples) peak = maxOf(peak, abs(input.getShort(input.position() + 2 * n).toInt()))
        return peak / 32768f
    }

    companion object {
        private const val THRESHOLD_DB = -36f
        private const val RATIO = 4f
        private const val MAKEUP_DB = 16.2f
        private const val ATTACK_MS = 10f
        private const val RELEASE_MS = 400f
        private const val KNEE = 2.8f
        private const val CEILING = 0.84f // −1.5 dBFS
        private const val LIMITER_RELEASE_S = 0.1f

        private val threshold = ln(decibels(THRESHOLD_DB))
        private val kneeStart = threshold - ln(KNEE) / 2
        private val kneeEnd = threshold + ln(KNEE) / 2

        fun decibels(db: Float): Float = 10f.pow(db / 20)

        // ffmpeg's own timing: its attack and release reach their mark about four times sooner than their name says.
        private fun coefficient(ms: Float, sampleRate: Int) = minOf(1f, 4000f / (ms * sampleRate))

        /** How much sound at this level is turned down (1: not at all), without the makeup. */
        fun evenedGain(level: Float): Float {
            if (level <= 0f) return 1f
            val x = ln(level)
            if (x <= kneeStart) return 1f
            val y = if (x < kneeEnd) knee(x) else (x - threshold) / RATIO + threshold
            return exp(y - x)
        }

        /** Round the corner of the curve: from its one slope to the other without a step (a Hermite curve). */
        private fun knee(x: Float): Float {
            val width = kneeEnd - kneeStart
            val t = (x - kneeStart) / width
            val from = kneeStart
            val to = (kneeEnd - threshold) / RATIO + threshold
            val a = width
            val b = width / RATIO
            val c2 = -3 * from - 2 * a + 3 * to - b
            val c3 = 2 * from + a - 2 * to + b
            return c3 * t * t * t + c2 * t * t + a * t + from
        }
    }
}

/**
 * [VolumeShaper] in the player's sound path. Always there, passing the sound on as it is while the settings are off, so
 * switching them on works at once, without starting the film again.
 */
@OptIn(UnstableApi::class)
class VolumeProcessor(settings: VolumeSettings, turnedDown: Boolean) : BaseAudioProcessor() {
    /** Set from the screen, read on the player's thread. */
    @Volatile
    var settings: VolumeSettings = settings

    /** The player's own volume is below 100, which the player sees to itself, but only in sound decoded here. */
    @Volatile
    var turnedDown = turnedDown

    /** Sound has to be decoded here to be as loud as it was set. */
    val needsDecoding: Boolean get() = settings.on || turnedDown

    /**
     * The sound playing goes out undecoded (Dolby or DTS to the TV or receiver), past this, though this device could
     * decode it: see SyncedAudioSink.
     */
    @Volatile
    var passedThrough = false

    private var shaper: VolumeShaper? = null

    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
        if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT) throw AudioProcessor.UnhandledAudioFormatException(inputAudioFormat)
        return inputAudioFormat
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val size = inputBuffer.remaining()
        if (size == 0) return
        val output = replaceOutputBuffer(size)
        val s = settings
        if (s.on) {
            val shaper = shaper ?: VolumeShaper(inputAudioFormat.sampleRate, inputAudioFormat.channelCount).also { shaper = it }
            shaper.shape(inputBuffer, output, size / inputAudioFormat.bytesPerFrame, s)
        } else {
            shaper = null
            output.put(inputBuffer)
        }
        output.flip()
    }

    // A seek, or another format: the sound before it has nothing to say about what comes.
    override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) {
        shaper = null
    }

    override fun onReset() {
        shaper = null
    }
}
