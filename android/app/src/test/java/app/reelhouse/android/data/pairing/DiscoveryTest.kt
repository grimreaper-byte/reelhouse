package app.reelhouse.android.data.pairing

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.io.IOException
import java.net.InetAddress
import kotlin.concurrent.thread

class DiscoveryTest {
    private fun parse(text: String, from: String = "192.168.0.3") = text.toByteArray().let { Discovery.parse(it, it.size, from) }

    @Test
    fun `an answer gives the address it came from and the server's port`() {
        val s = parse("""{"reelhouse":1,"id":"abc","name":"Home","version":"0.30.0","port":8484}""")!!
        assertEquals(FoundServer("abc", "Home", "0.30.0", "http://192.168.0.3:8484"), s)
        assertEquals("Reelhouse", parse("""{"reelhouse":1,"id":"abc","name":"","port":9000}""")!!.name)
    }

    @Test
    fun `anything else is ignored`() {
        assertNull(parse("hello"))
        assertNull(parse("""{"reelhouse":2,"id":"abc","port":8484}"""))
        assertNull(parse("""{"reelhouse":1,"id":"","port":8484}"""))
        assertNull(parse("""{"reelhouse":1,"id":"abc","port":0}"""))
    }

    @Test
    fun `looking collects each Reelhouse once`() = runTest {
        // A stand-in for Reelhouse's answerer, on this machine: answers the question twice (as a broadcast to two
        // addresses would be), and anything else not at all.
        val responder = DatagramSocket(0, InetAddress.getLoopbackAddress())
        val questions = mutableListOf<String>()
        val t = thread {
            val buf = ByteArray(256)
            runCatching {
                repeat(3) {
                    val p = DatagramPacket(buf, buf.size)
                    responder.receive(p)
                    val q = String(p.data, 0, p.length)
                    synchronized(questions) { questions += q }
                    if (q.startsWith("reelhouse-discover")) {
                        val a = """{"reelhouse":1,"id":"abc","name":"Home","version":"1","port":8484}""".toByteArray()
                        responder.send(DatagramPacket(a, a.size, p.address, p.port))
                    }
                }
            }
        }
        try {
            val lo = InetAddress.getLoopbackAddress()
            val found = Discovery.look(targets = listOf(lo, lo), port = responder.localPort, waitMs = 800)
            assertEquals(listOf(FoundServer("abc", "Home", "1", "http://127.0.0.1:8484")), found)
            assertEquals(listOf(Discovery.QUESTION, Discovery.QUESTION), synchronized(questions) { questions.toList() })
        } finally {
            responder.close()
            t.join(2000)
        }
    }

    @Test
    fun `a look that fails finds nothing`() = runTest {
        assertEquals(emptyList<FoundServer>(), Discovery.lookOrNone { throw IOException("no network") })
    }

    @Test
    fun `a look cancelled by Back stays cancelled`() = runTest {
        // Back on the TV cancels the look while its socket waits; what follows the look (the address form, "Reelhouse
        // didn't answer") mustn't run once the look ends.
        val waiting = CompletableDeferred<Unit>()
        var carriedOn = false
        val job = launch(Dispatchers.Default) {
            Discovery.lookOrNone {
                withContext(Dispatchers.IO) {
                    waiting.complete(Unit)
                    Thread.sleep(300) // a socket's wait: not cut short by the cancel
                    emptyList()
                }
            }
            carriedOn = true
        }
        waiting.await()
        job.cancel()
        job.join()
        assertFalse(carriedOn)
    }
}
