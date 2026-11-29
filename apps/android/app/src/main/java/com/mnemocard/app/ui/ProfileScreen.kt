package com.mnemocard.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.mnemocard.app.Account
import com.mnemocard.app.Deck
import com.mnemocard.app.R

/** Account summary plus links to the user's own content. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileScreen(
    account: Account?,
    deckCount: Int,
    onBack: () -> Unit,
    onMyDecks: () -> Unit,
) {
    val title = when {
        account == null -> "Not signed in"
        account.isAnonymous -> "Guest"
        else -> account.displayName ?: account.email ?: "Signed in"
    }
    val subtitle = when {
        account == null -> "Decks are saved on this device only."
        account.isAnonymous -> "ID ${account.uid.take(8)}"
        account.displayName != null -> account.email
        else -> null
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Profile") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(painterResource(R.drawable.ic_arrow_back), contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            ListItem(
                leadingContent = {
                    Icon(
                        painterResource(R.drawable.ic_person),
                        contentDescription = null,
                        modifier = Modifier.size(40.dp),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                },
                headlineContent = { Text(title, style = MaterialTheme.typography.titleMedium) },
                supportingContent = subtitle?.let { { Text(it) } },
            )
            HorizontalDivider()
            ListItem(
                leadingContent = { Icon(painterResource(R.drawable.ic_library), contentDescription = null) },
                headlineContent = { Text("My Decks") },
                trailingContent = {
                    Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null)
                },
                supportingContent = { Text(if (deckCount == 1) "1 deck" else "$deckCount decks") },
                modifier = Modifier.clickable(onClickLabel = "Open My Decks", onClick = onMyDecks),
            )
        }
    }
}

/** Decks the user created, newest first. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MyDecksScreen(
    decks: List<Deck>,
    onBack: () -> Unit,
    onOpen: (Deck) -> Unit,
    onDelete: (Deck) -> Unit,
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("My Decks") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(painterResource(R.drawable.ic_arrow_back), contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        if (decks.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.padding(32.dp),
                ) {
                    Text("No decks yet", style = MaterialTheme.typography.titleLarge)
                    Text(
                        "Decks you generate show up here.",
                        textAlign = TextAlign.Center,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        } else {
            LazyColumn(Modifier.fillMaxSize().padding(padding)) {
                items(decks, key = { it.id }) { deck ->
                    ListItem(
                        headlineContent = { Text(deck.title) },
                        supportingContent = { Text("${deck.cards.size} cards") },
                        trailingContent = {
                            IconButton(onClick = { onDelete(deck) }) {
                                Icon(painterResource(R.drawable.ic_delete), contentDescription = "Delete ${deck.title}")
                            }
                        },
                        modifier = Modifier.clickable { onOpen(deck) },
                    )
                }
            }
        }
    }
}
