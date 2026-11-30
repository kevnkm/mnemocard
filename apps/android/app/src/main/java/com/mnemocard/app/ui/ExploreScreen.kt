package com.mnemocard.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.mnemocard.app.CommunityDeck
import com.mnemocard.app.CommunityDecks
import com.mnemocard.app.Deck
import com.mnemocard.app.ExploreViewModel
import com.mnemocard.app.ExploreViewModel.Filter
import com.mnemocard.app.ExploreViewModel.Phase
import com.mnemocard.app.LibraryCategory
import com.mnemocard.app.R

/**
 * Browse decks people have published to `decks/{deckId}`. Read-only: decks open in the
 * flashcard viewer but can't be saved or edited from here.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ExploreScreen(model: ExploreViewModel, onOpen: (Deck) -> Unit) {
    LaunchedEffect(model) { model.start() }

    Scaffold(topBar = { TopAppBar(title = { Text("Explore") }) }) { padding ->
        if (!CommunityDecks.isAvailable) {
            Message(
                title = "Explore is unavailable",
                body = "This build isn't connected to MnemoCard's cloud.",
                modifier = Modifier.padding(padding),
            )
            return@Scaffold
        }
        Column(Modifier.fillMaxSize().padding(padding)) {
            SearchField(model.query, model::onQueryChange)
            if (model.filter !is Filter.Search) {
                CategoryChips(selected = model.category, onSelect = model::onCategoryChange)
            }
            PullToRefreshBox(
                isRefreshing = model.refreshing,
                onRefresh = model::refresh,
                modifier = Modifier.weight(1f),
            ) {
                when (val phase = model.phase) {
                    Phase.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                    Phase.Failed -> Message(
                        title = "Couldn't load decks",
                        body = "Check your connection and try again.",
                        action = "Try again" to model::retry,
                    )
                    is Phase.Loaded -> if (phase.decks.isEmpty()) {
                        if (model.filter is Filter.Search) {
                            Message("No results", "No decks match “${model.query.trim()}”.")
                        } else {
                            Message("No decks yet", "Nobody has published a deck here yet.")
                        }
                    } else {
                        // Each filter keeps its own scroll position.
                        key(model.filter) {
                            DeckList(
                                decks = phase.decks,
                                canLoadMore = model.filter == Filter.Latest && model.hasMore,
                                onLoadMore = model::loadMore,
                                onOpen = onOpen,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SearchField(query: String, onQueryChange: (String) -> Unit) {
    val focusManager = LocalFocusManager.current
    OutlinedTextField(
        value = query,
        onValueChange = onQueryChange,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        placeholder = { Text("Search decks") },
        leadingIcon = { Icon(painterResource(R.drawable.ic_search), contentDescription = null) },
        trailingIcon = if (query.isEmpty()) null else {
            {
                IconButton(onClick = { onQueryChange("") }) {
                    Icon(painterResource(R.drawable.ic_close), contentDescription = "Clear search")
                }
            }
        },
        singleLine = true,
        shape = RoundedCornerShape(28.dp),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { focusManager.clearFocus() }),
    )
}

@Composable
private fun CategoryChips(selected: String?, onSelect: (String?) -> Unit) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            FilterChip(selected = selected == null, onClick = { onSelect(null) }, label = { Text("All") })
        }
        items(LibraryCategory.all, key = { it.id }) { category ->
            FilterChip(
                selected = selected == category.id,
                onClick = { onSelect(category.id) },
                label = { Text("${category.emoji} ${category.label}") },
            )
        }
    }
}

@Composable
private fun DeckList(
    decks: List<CommunityDeck>,
    canLoadMore: Boolean,
    onLoadMore: () -> Unit,
    onOpen: (Deck) -> Unit,
) {
    LazyColumn(Modifier.fillMaxSize(), state = rememberLazyListState()) {
        items(decks, key = { it.deck.id }) { entry ->
            DeckRow(entry, onClick = { onOpen(entry.deck) })
        }
        if (canLoadMore) {
            item(key = "load-more") {
                // Runs each time this row scrolls into view, so a failed page retries.
                LaunchedEffect(decks.size) { onLoadMore() }
                Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(24.dp))
                }
            }
        }
    }
}

@Composable
private fun DeckRow(entry: CommunityDeck, onClick: () -> Unit) {
    val cards = entry.deck.cards.size
    val details = listOfNotNull(if (cards == 1) "1 card" else "$cards cards", entry.category)
        .joinToString(" · ")
    ListItem(
        leadingContent = {
            Box(
                Modifier
                    .size(48.dp)
                    .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Text(entry.icon, style = MaterialTheme.typography.titleLarge)
            }
        },
        supportingContent = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (entry.deck.summary.isNotEmpty()) {
                    Text(entry.deck.summary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                Text(details, style = MaterialTheme.typography.labelMedium)
            }
        },
        modifier = Modifier.clickable(onClick = onClick),
    ) {
        Text(entry.deck.title, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Message(
    title: String,
    body: String,
    modifier: Modifier = Modifier,
    action: Pair<String, () -> Unit>? = null,
) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(32.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleLarge)
            Text(body, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (action != null) {
                FilledTonalButton(onClick = action.second, modifier = Modifier.padding(top = 8.dp)) {
                    Text(action.first)
                }
            }
        }
    }
}
