package app.reelhouse.android.data.events

import app.reelhouse.android.data.store.Prefs
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable

/**
 * What was added to Reelhouse, worded by it (server/added.js), so every app says the same: "New film" · "Spring" ·
 * "2019", with its poster's address (null: none, as for "3 more films").
 */
@Serializable
data class NewTitle(
    val heading: String = "",
    val title: String = "",
    val text: String = "",
    val image: String? = null,
)

/** A [NewTitle] waiting its turn; [n] tells two with the same words apart. */
data class WaitingTitle(val n: Int, val title: NewTitle)

/** Adds [new] after what's [waiting], keeping the latest [MOST_WAITING]: after a busy hour nobody reads them all. */
fun enqueue(waiting: List<WaitingTitle>, new: List<NewTitle>, from: Int): List<WaitingTitle> {
    val all = waiting + new.mapIndexed { i, t -> WaitingTitle(from + i, t) }
    if (all.size <= MOST_WAITING) return all
    // The one on screen stays until its time is up.
    return if (waiting.isEmpty()) all.takeLast(MOST_WAITING) else all.take(1) + all.drop(1).takeLast(MOST_WAITING - 1)
}

const val MOST_WAITING = 8

/** How long each one shows. */
const val SHOW_MS = 3_000L

/**
 * The notes in the top right corner when a film or episode is added (ui/NewTitleNote.kt shows them, one at a time),
 * over whatever is on screen. Off until switched on in Settings, per device. The web and Vega apps do the same.
 */
class NewTitles(private val prefs: Prefs) {
    private val _on = MutableStateFlow(prefs.newTitles)
    val on: StateFlow<Boolean> = _on.asStateFlow()

    private val _waiting = MutableStateFlow<List<WaitingTitle>>(emptyList())

    /** The one to show now, and those after it. */
    val waiting: StateFlow<List<WaitingTitle>> = _waiting.asStateFlow()
    private var count = 0

    /** Switched on or off; on shows what they look like, off takes away what's there. */
    fun set(on: Boolean) {
        prefs.newTitles = on
        _on.value = on
        clear()
        if (on) show(listOf(EXAMPLE))
    }

    /** The server says these were added (the live updates' "added" event). */
    fun added(titles: List<NewTitle>) {
        if (_on.value) show(titles)
    }

    /** [shown] has had its time. */
    fun done(shown: WaitingTitle) = _waiting.update { list -> list.filter { it.n != shown.n } }

    fun clear() {
        _waiting.value = emptyList()
    }

    private fun show(titles: List<NewTitle>) {
        val from = count
        count += titles.size
        _waiting.update { enqueue(it, titles, from) }
    }

    companion object {
        val EXAMPLE = NewTitle(heading = "New films and episodes", title = "They show up here", text = "When they’re added to Reelhouse")
    }
}
