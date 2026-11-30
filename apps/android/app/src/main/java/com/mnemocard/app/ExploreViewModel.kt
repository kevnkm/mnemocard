package com.mnemocard.app

import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.firestore.DocumentSnapshot
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Explore's search, category and results. Results are kept per filter so going back to a
 * category or the latest list shows it again without refetching.
 */
class ExploreViewModel : ViewModel() {
    sealed interface Filter {
        data object Latest : Filter
        data class Category(val id: String) : Filter
        data class Search(val token: String) : Filter
    }

    sealed interface Phase {
        data object Loading : Phase
        data class Loaded(val decks: List<CommunityDeck>) : Phase
        data object Failed : Phase
    }

    var query by mutableStateOf("")
        private set
    var category by mutableStateOf<String?>(null)
        private set
    var refreshing by mutableStateOf(false)
        private set
    /** Whether the latest list has another page to load. */
    var hasMore by mutableStateOf(false)
        private set

    private val phases = mutableStateMapOf<Filter, Phase>()
    private val inFlight = mutableSetOf<Filter>()
    private var cursor: DocumentSnapshot? = null
    private var loadingMore = false
    private var debounce: Job? = null

    val filter: Filter
        get() = CommunityDecks.searchToken(query)?.let { Filter.Search(it) }
            ?: category?.let { Filter.Category(it) }
            ?: Filter.Latest

    val phase: Phase get() = phases[filter] ?: Phase.Loading

    val latestPhase: Phase get() = phases[Filter.Latest] ?: Phase.Loading

    /** Loads the current filter if it hasn't been loaded yet. */
    fun start() {
        load(filter)
    }

    /** Loads the latest community decks for the For You feed if not already loaded. */
    fun loadLatest(force: Boolean = false) {
        load(Filter.Latest, force = force)
    }

    fun onQueryChange(text: String) {
        query = text
        debounce?.cancel()
        val target = filter
        if (target is Filter.Search) {
            // Wait for typing to pause before querying.
            debounce = viewModelScope.launch {
                delay(300)
                load(target)
            }
        } else {
            load(target)
        }
    }

    fun onCategoryChange(id: String?) {
        category = id
        load(filter)
    }

    fun retry() {
        load(filter, force = true)
    }

    fun refresh() {
        viewModelScope.launch {
            refreshing = true
            load(filter, force = true)?.join()
            refreshing = false
        }
    }

    /** Appends the next page of the latest list. */
    fun loadMore() {
        val after = cursor ?: return
        if (!hasMore || loadingMore || phases[Filter.Latest] !is Phase.Loaded) return
        loadingMore = true
        viewModelScope.launch {
            try {
                val page = CommunityDecks.latest(after)
                val current = (phases[Filter.Latest] as? Phase.Loaded)?.decks ?: return@launch
                val known = current.map { it.deck.id }.toSet()
                phases[Filter.Latest] =
                    Phase.Loaded(current + page.decks.filterNot { it.deck.id in known })
                cursor = page.cursor
                hasMore = page.hasMore
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "Loading more community decks failed", e)
            } finally {
                loadingMore = false
            }
        }
    }

    /** A loaded community deck, for opening it after Explore leaves the screen. */
    fun deck(id: String): Deck? = phases.values.asSequence()
        .filterIsInstance<Phase.Loaded>()
        .flatMap { it.decks }
        .firstOrNull { it.deck.id == id }
        ?.deck

    /**
     * Fetches a filter's decks unless they're already loaded. `force` refetches them, keeping
     * what's shown if that fails.
     */
    private fun load(target: Filter, force: Boolean = false): Job? {
        if (!CommunityDecks.isAvailable || target in inFlight) return null
        if (phases[target] is Phase.Loaded) {
            if (!force) return null
        } else {
            phases[target] = Phase.Loading
        }
        inFlight += target
        return viewModelScope.launch {
            try {
                val decks = when (target) {
                    Filter.Latest -> CommunityDecks.latest().also {
                        cursor = it.cursor
                        hasMore = it.hasMore
                    }.decks
                    is Filter.Category -> CommunityDecks.inCategory(target.id)
                    is Filter.Search -> CommunityDecks.search(target.token).also {
                        // Only the current search's results are worth keeping.
                        phases.keys.filter { it is Filter.Search && it != target }
                            .forEach(phases::remove)
                    }
                }
                phases[target] = Phase.Loaded(decks)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "Loading community decks failed", e)
                if (phases[target] !is Phase.Loaded) phases[target] = Phase.Failed
            } finally {
                inFlight -= target
            }
        }
    }

    private companion object {
        const val TAG = "ExploreViewModel"
    }
}
