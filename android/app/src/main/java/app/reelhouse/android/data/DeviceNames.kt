package app.reelhouse.android.data

// This app's name in Reelhouse (Your account → Apps and devices): a typed name tidied as the server tidies it
// (server/auth.js renameDevice), and what's wrong with it before it's sent. A name another app has is Reelhouse's to
// say (409).

/** The longest name Reelhouse keeps for an app (server/auth.js DEVICE_NAME_MAX). */
const val DEVICE_NAME_MAX = 80

private val CONTROL = Regex("[\\u0000-\\u001f\\u007f]")
private val SPACES = Regex("\\s+")

/** No line breaks or other control characters, single spaces, trimmed. */
fun cleanDeviceName(text: String): String = text.replace(CONTROL, " ").replace(SPACES, " ").trim()

/** What's wrong with a typed name, or null. */
fun deviceNameProblem(text: String): String? {
    val name = cleanDeviceName(text)
    return when {
        name.isEmpty() -> "A name is required"
        name.length > DEVICE_NAME_MAX -> "A name can be up to $DEVICE_NAME_MAX characters"
        else -> null
    }
}
