package app.reelhouse.android.data.pairing

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException

// Finding Reelhouse on the home network (server/remote/discovery.js): a question sent as a broadcast to UDP 8484,
// answered by each Reelhouse there with its id, name and HTTP port, from its own address.

/** A Reelhouse that answered: reach it at [base]. */
data class FoundServer(val id: String, val name: String, val version: String, val base: String)

@Serializable
private data class DiscoveryAnswer(val reelhouse: Int = 0, val id: String = "", val name: String = "", val version: String = "", val port: Int = 0)

object Discovery {
    const val PORT = 8484
    const val QUESTION = "reelhouse-discover v1"
    const val WAIT_MS = 1_500L
    private val json = Json { ignoreUnknownKeys = true }

    /** An answer from [address], or null for anything else. */
    fun parse(bytes: ByteArray, length: Int, address: String): FoundServer? {
        val a = runCatching { json.decodeFromString(DiscoveryAnswer.serializer(), String(bytes, 0, length, Charsets.UTF_8)) }.getOrNull()
            ?: return null
        if (a.reelhouse != 1 || a.id.isBlank() || a.port !in 1..65535) return null
        return FoundServer(a.id, a.name.ifBlank { "Reelhouse" }, a.version, "http://$address:${a.port}")
    }

    /** Where to ask: everyone on the network, and each of this device's networks' own broadcast address. */
    fun broadcastAddresses(): List<InetAddress> {
        val out = mutableListOf<InetAddress>(InetAddress.getByName("255.255.255.255"))
        runCatching {
            for (nif in NetworkInterface.getNetworkInterfaces()) {
                if (!nif.isUp || nif.isLoopback) continue
                for (ia in nif.interfaceAddresses) {
                    val b = ia.broadcast ?: continue
                    if (ia.address is Inet4Address && b !in out) out += b
                }
            }
        }
        return out
    }

    /**
     * Asks and collects the answers for [waitMs]: each Reelhouse once (by its id), in the order they answered.
     * [targets] and [port] are for tests.
     */
    suspend fun look(targets: List<InetAddress> = broadcastAddresses(), port: Int = PORT, waitMs: Long = WAIT_MS): List<FoundServer> =
        withContext(Dispatchers.IO) {
            val found = LinkedHashMap<String, FoundServer>()
            DatagramSocket().use { socket ->
                socket.broadcast = true
                val question = QUESTION.toByteArray()
                for (t in targets) runCatching { socket.send(DatagramPacket(question, question.size, t, port)) }
                val until = System.currentTimeMillis() + waitMs
                val buf = ByteArray(1024)
                while (true) {
                    val left = until - System.currentTimeMillis()
                    if (left <= 0) break
                    socket.soTimeout = left.toInt().coerceAtLeast(1)
                    val packet = DatagramPacket(buf, buf.size)
                    try {
                        socket.receive(packet)
                    } catch (_: SocketTimeoutException) {
                        break
                    }
                    val from = packet.address?.hostAddress ?: continue
                    parse(packet.data, packet.length, from)?.let { found.putIfAbsent(it.id, it) }
                }
            }
            found.values.toList()
        }

    /**
     * [look]'s answers, or none when it fails. A look cancelled meanwhile (Back) stays cancelled, so nothing after it
     * runs (runCatching would have caught the cancel as a failure). [look] is for tests.
     */
    suspend fun lookOrNone(look: suspend () -> List<FoundServer> = { Discovery.look() }): List<FoundServer> =
        try {
            look()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            emptyList()
        }
}
