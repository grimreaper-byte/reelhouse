package app.reelhouse.android.data.store

import android.content.Context
import app.reelhouse.android.data.AppJson
import kotlinx.serialization.Serializable

/**
 * What was chosen in the player for one film or episode, kept on this device for the next time, as the web player does
 * (itemPrefs in web/js/views/player.js): the sound track (its stream in the file), and how much later the sound and
 * the subtitles come (ms, negative: earlier), each kept per track, as a dub can be out of step differently.
 */
@Serializable
data class ItemChoices(
    val audio: Int? = null,
    val audioDelay: Map<String, Int> = emptyMap(),
    val subDelay: Map<String, Int> = emptyMap(),
    /** When they were last changed (ms): the oldest go first once there are too many. */
    val t: Long = 0,
)

/** How many films and episodes have their choices kept. */
const val ITEM_CHOICES_MAX = 300

/** A copy of a delay per track with one set; 0 takes it out. */
fun withDelay(delays: Map<String, Int>, key: String, ms: Int): Map<String, Int> = if (ms == 0) delays - key else delays + (key to ms)

/** [all] with [choices] for item [id], as of [now]; the longest unchanged go once there are more than [max]. */
fun withChoices(all: Map<Long, ItemChoices>, id: Long, choices: ItemChoices, now: Long, max: Int = ITEM_CHOICES_MAX): Map<Long, ItemChoices> {
    val next = all + (id to choices.copy(t = now))
    if (next.size <= max) return next
    val drop = next.entries.sortedBy { it.value.t }.take(next.size - max).map { it.key }.toSet()
    return next.filterKeys { it !in drop }
}

/** Where they're kept: a preferences file of their own. Cleared when the device signs out (other items, other ids). */
class ItemPrefs(context: Context) {
    private val sp = context.getSharedPreferences("items", Context.MODE_PRIVATE)
    private var all: Map<Long, ItemChoices>? = null

    private fun load(): Map<Long, ItemChoices> = all ?: runCatching {
        sp.getString(KEY, null)?.let { AppJson.decodeFromString<Map<Long, ItemChoices>>(it) }
    }.getOrNull().orEmpty().also { all = it }

    fun get(id: Long): ItemChoices = load()[id] ?: ItemChoices()

    fun set(id: Long, choices: ItemChoices) {
        val next = withChoices(load(), id, choices, System.currentTimeMillis())
        all = next
        sp.edit().putString(KEY, AppJson.encodeToString(next)).apply()
    }

    fun clear() {
        all = emptyMap()
        sp.edit().clear().apply()
    }

    private companion object {
        const val KEY = "choices"
    }
}
