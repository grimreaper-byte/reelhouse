package app.reelhouse.android.ui.livetv

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.focus.FocusRequester
import app.reelhouse.android.data.model.Programme
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/** Something in the guide's grid a remote can be on: a programme, a channel itself (no [programme]), or [NO_GUIDE]. */
internal data class Spot(val channel: String, val programme: Long? = null)

/** The [Spot.programme] of a channel without guide information: its whole row. */
internal const val NO_GUIDE = -1L

/**
 * Up and Down in the guide's grid on a remote: straight to the channel above or below, at the time kept to ([KeptTime]).
 * Looking for what's nearest on screen instead, as focus does of its own accord, drifted along the hours with every long
 * programme, and measured everything in the grid for each press. Presses that come faster than the screen is drawn (the
 * button held down) are taken together, so the highlight keeps up and stops when the button is let go.
 */
internal class GuideKeys(private val list: LazyListState, private val scope: CoroutineScope) {
    var rows: List<GuideRow> = emptyList()
    var now = 0L

    /** Where the hours on screen start. */
    var visibleFrom: () -> Long = { 0L }
    private val requesters = HashMap<Spot, FocusRequester>()
    private var on: Spot? = null
    private var goingTo: Spot? = null
    private var kept: KeptTime? = null

    /** Where the presses so far lead, once the next frame comes: a row's number, and what's there. */
    private var next: Pair<Int, Spot>? = null
    private var frame: Job? = null

    fun requester(spot: Spot): FocusRequester = requesters.getOrPut(spot) { FocusRequester() }

    /** Another day, or the minute's reload: what's gone from the guide is forgotten. */
    fun show(rows: List<GuideRow>, now: Long) {
        if (rows !== this.rows) {
            val there = rows.flatMapTo(HashSet()) { row ->
                row.programmes.map { Spot(row.channel.uuid, it.id) } + Spot(row.channel.uuid) + Spot(row.channel.uuid, NO_GUIDE)
            }
            requesters.keys.retainAll(there)
            this.rows = rows
            next = null
        }
        this.now = now
    }

    /** [spot] has the focus now; whether Up or Down brought it there. */
    fun focused(spot: Spot): Boolean {
        on = spot
        if (spot == goingTo) return true
        goingTo = null
        return false
    }

    /** Something other than Up or Down brought the focus to [p], which is in sight now: its time is the one to keep to. */
    fun keep(p: Programme) {
        kept = keptTime(p, now, visibleFrom())
    }

    /** One channel down (1) or up (-1), with rows [rowPx] high; false for what's above the grid. */
    fun move(step: Int, rowPx: Int): Boolean {
        val from = next?.second ?: on ?: return false
        val i = next?.first ?: rows.indexOfFirst { it.channel.uuid == from.channel }
        if (i < 0 || i + step < 0) return false
        val row = rows.getOrNull(i + step) ?: return true // the last one: the highlight stays
        val time = (kept ?: KeptTime(true, now).also { kept = it }).at(now)
        next = i + step to Spot(row.channel.uuid, if (from.programme == null) null else row.at(time)?.id ?: NO_GUIDE)
        if (frame?.isActive != true) {
            frame = scope.launch {
                withFrameNanos { }
                go(rowPx)
            }
        }
        return true
    }

    /** Goes where the presses lead: at the next frame, or at once when another button is pressed. */
    fun go(rowPx: Int) {
        val (index, spot) = next ?: return
        next = null
        reveal(index, rowPx)
        goingTo = spot
        if (runCatching { requester(spot).requestFocus() }.getOrDefault(false)) on = spot else goingTo = null
    }

    /** Into the grid from above it: back to what was highlighted there, if it's in sight. */
    fun enter(spot: Spot): Boolean = runCatching { requester(spot).requestFocus() }.getOrDefault(false)

    /** Scrolls at once, so the row is there to take the focus, with the next one in sight beyond it. */
    private fun reveal(index: Int, rowPx: Int) {
        val height = list.layoutInfo.viewportSize.height
        val top = (index - list.firstVisibleItemIndex) * rowPx - list.firstVisibleItemScrollOffset
        val beyond = if (height >= 3 * rowPx) rowPx else 0
        val above = if (index > 0) beyond else 0
        val below = if (index < rows.lastIndex) beyond else 0
        val by = when {
            top < above -> top - above
            top + rowPx + below > height -> top + rowPx + below - height
            else -> 0
        }
        if (by != 0) list.dispatchRawDelta(by.toFloat())
    }
}
