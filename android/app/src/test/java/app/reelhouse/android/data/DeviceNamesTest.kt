package app.reelhouse.android.data

import app.reelhouse.android.data.model.MeResponse
import app.reelhouse.android.data.model.OwnDevice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DeviceNamesTest {
    @Test
    fun `a typed name loses line breaks, tabs and doubled spaces, as Reelhouse would take them out`() {
        assertEquals("Living room TV", cleanDeviceName("  Living\nroom \t TV  "))
        assertEquals("Bedroom", cleanDeviceName("Bedroom"))
    }

    @Test
    fun `empty or too long is said before anything is sent`() {
        assertEquals("A name is required", deviceNameProblem("   "))
        assertEquals("A name can be up to 80 characters", deviceNameProblem("x".repeat(DEVICE_NAME_MAX + 1)))
        assertNull(deviceNameProblem("x".repeat(DEVICE_NAME_MAX)))
        assertNull(deviceNameProblem(" ${"x".repeat(DEVICE_NAME_MAX)}  "))
    }

    @Test
    fun `GET api me names this app's own sign-in, and an older Reelhouse leaves it out`() {
        val me = AppJson.decodeFromString(
            MeResponse.serializer(),
            """{"user":{"id":1,"username":"dave"},"device":{"id":"0123456789abcdef","name":"Pixel 8 (2)"}}""",
        )
        assertEquals(OwnDevice("0123456789abcdef", "Pixel 8 (2)"), me.device)
        assertNull(AppJson.decodeFromString(MeResponse.serializer(), """{"user":{"id":1,"username":"dave"}}""").device)
        assertNull(AppJson.decodeFromString(MeResponse.serializer(), """{"user":{"id":1,"username":"dave"},"device":null}""").device)
    }
}
