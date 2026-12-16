package app.reelhouse.android.ui.item

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import app.reelhouse.android.AppContainer
import app.reelhouse.android.container
import app.reelhouse.android.data.events.ServerEvent
import app.reelhouse.android.data.model.FilmPage
import app.reelhouse.android.data.model.ItemDetails
import app.reelhouse.android.data.model.Related
import app.reelhouse.android.data.model.RequestedBy
import app.reelhouse.android.ui.common.Loadable
import app.reelhouse.android.ui.common.LoadableContent
import app.reelhouse.android.ui.common.errorText
import app.reelhouse.android.ui.common.refreshOnServerEvents
import app.reelhouse.android.ui.common.remoteFocus
import app.reelhouse.android.ui.components.Button
import app.reelhouse.android.ui.requests.askedFor
import app.reelhouse.android.ui.requests.limitReached
import app.reelhouse.android.ui.theme.Palette
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class FilmViewModel(private val c: AppContainer, private val tmdbId: Long, private val show: Boolean) : ViewModel() {
    private val _page = MutableStateFlow(Loadable<FilmPage>())
    val page: StateFlow<Loadable<FilmPage>> = _page.asStateFlow()
    private val _related = MutableStateFlow<Related?>(null)
    val related: StateFlow<Related?> = _related.asStateFlow()
    /** One-off notes for the snackbar. */
    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 4)
    val messages: SharedFlow<String> = _messages.asSharedFlow()
    private var busy = false

    init {
        load()
        // Other people's requests, and the film arriving on the server.
        refreshOnServerEvents(c, { it is ServerEvent.RequestsChanged || it is ServerEvent.LibraryChanged }) { fetch() }
    }

    fun load() {
        _page.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            fetch()
            val found = _page.value.data ?: return@launch
            if (found.itemId != null) return@launch
            try {
                _related.value = c.api.filmRelated(tmdbId, show)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // The page does without those rows.
            }
        }
    }

    private suspend fun fetch() {
        try {
            _page.value = Loadable(c.api.film(tmdbId, show), loading = false)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _page.update { it.copy(loading = false, error = c.errorText(e)) }
        }
    }

    fun ask(title: String) = change("Requested “$title”") { c.api.addRequest(tmdbId, show) }

    fun remove(request: RequestedBy, title: String) = change("Removed the request for “$title”") { c.api.removeRequest(request.id) }

    /** Presses while one is under way do nothing (the button stays as it is, so a remote keeps its place on it). */
    private fun change(done: String, call: suspend () -> Unit) {
        if (busy) return
        busy = true
        viewModelScope.launch {
            try {
                call()
                _messages.emit(done)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _messages.emit(c.errorText(e)) // someone was quicker, say, or the limit is reached: the page then shows it
            } finally {
                busy = false
            }
            fetch()
        }
    }
}

/**
 * A film ([show]: a show) that isn't on the server, from a cast member's page or Home's Coming soon: what TMDB knows of
 * it, laid out as a film's page is, with asking for it in place of playing it. Once it's on the server, [onArrived] opens
 * its own page instead (by item id).
 */
@Composable
fun FilmScreen(tmdbId: Long, show: Boolean, nav: ItemNav, onArrived: (Long) -> Unit) {
    val c = LocalContext.current.container
    val vm = viewModel(key = "film-$show-$tmdbId") { FilmViewModel(c, tmdbId, show) }
    val page by vm.page.collectAsState()
    val related by vm.related.collectAsState()
    val snackbar = remember { SnackbarHostState() }
    var removing by remember { mutableStateOf<RequestedBy?>(null) }
    LaunchedEffect(vm) { vm.messages.collect { snackbar.showSnackbar(it) } }
    val itemId = page.data?.itemId
    LaunchedEffect(itemId) { itemId?.let(onArrived) }

    val film = page.data?.film
    DetailPage(title = film?.title ?: "", backdrop = film?.images?.backdrop, back = nav.back, snackbar = snackbar) { padding, list, toTop ->
        LoadableContent(page, onRetry = vm::load, modifier = Modifier.padding(padding)) { p ->
            if (p.itemId == null) {
                val d = ItemDetails(p.film)
                LazyColumn(Modifier.fillMaxSize().padding(padding), state = list, contentPadding = PaddingValues(bottom = 32.dp)) {
                    item(key = "header") {
                        Header(d, nav, toTop, badges = listOf("Not on this server")) {
                            RequestButton(p, onAsk = { vm.ask(p.film.title) }, onRemove = { if (it.mine) vm.remove(it, p.film.title) else removing = it })
                        }
                    }
                    movieSections(d, related, nav)
                }
            }
        }
    }

    removing?.let { request ->
        val title = film?.title ?: ""
        AlertDialog(
            onDismissRequest = { removing = null },
            title = { Text("Remove this request?") },
            text = { Text("${request.username} asked for “$title”.") },
            confirmButton = { TextButton(onClick = { removing = null; vm.remove(request, title) }) { Text("Remove", color = Palette.Danger) } },
            dismissButton = { TextButton(onClick = { removing = null }) { Text("Cancel") } },
        )
    }
}

/**
 * Request, or who asked for it and taking that back (your own, or any for an admin). It's one button throughout, so the
 * focus of a remote stays on it when what it does changes. Nothing when Requests is off.
 */
@Composable
private fun RequestButton(p: FilmPage, onAsk: () -> Unit, onRemove: (RequestedBy) -> Unit) {
    if (!p.requests.enabled) return
    val request = p.request
    val full = if (request == null) limitReached(p.requests.limit) else null
    if (request != null) {
        Text(askedFor(request), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = Palette.Accent)
    }
    if (request == null || request.canRemove) {
        Button(
            onClick = { if (request == null) onAsk() else onRemove(request) },
            enabled = full == null,
            modifier = Modifier.remoteFocus("request", first = true),
            colors = if (request == null) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors(),
        ) {
            Icon(if (request == null) Icons.Filled.Add else Icons.Filled.Close, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text(if (request == null) "Request" else "Remove request")
        }
    }
    full?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Palette.TextDim, modifier = Modifier.widthIn(max = 560.dp)) }
}
