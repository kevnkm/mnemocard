package com.mnemocard.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.mnemocard.app.Card as Flashcard
import com.mnemocard.app.CardLabels
import com.mnemocard.app.Deck
import com.mnemocard.app.R
import com.mnemocard.app.TestQuestion
import com.mnemocard.app.isLatexLabel

/**
 * A deck's page, like the deck screen in monic-app: its title, source and description, Study and
 * Test buttons, then every card. Home, My Decks and Explore all open decks here.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeckDetailScreen(
    deck: Deck,
    isOwn: Boolean,
    onBack: () -> Unit,
    onStudy: () -> Unit,
    onTest: () -> Unit,
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = {},
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(painterResource(R.drawable.ic_arrow_back), contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(
            Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 40.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                Header(
                    deck = deck,
                    source = when {
                        isOwn -> "Your deck"
                        deck.isOfficial -> "Official"
                        else -> "Community"
                    },
                    onStudy = onStudy,
                    onTest = onTest,
                )
            }
            // Positions as keys: nothing guarantees card ids are unique within a deck.
            items(deck.cards) { CardTile(it, deck.labels ?: CardLabels()) }
        }
    }
}

@Composable
private fun Header(deck: Deck, source: String, onStudy: () -> Unit, onTest: () -> Unit) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(deck.icon ?: "🧠", style = MaterialTheme.typography.headlineSmall)
            Text(
                deck.title,
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.ExtraBold,
                modifier = Modifier.semantics { heading() },
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(source, style = MaterialTheme.typography.labelLarge, color = muted)
            Box(Modifier.width(1.dp).height(13.dp).background(muted.copy(alpha = 0.3f)))
            Text(
                if (deck.cards.size == 1) "1 card" else "${deck.cards.size} cards",
                style = MaterialTheme.typography.labelLarge,
                color = muted,
            )
        }
        if (deck.summary.isNotEmpty()) {
            Text(deck.summary, style = MaterialTheme.typography.bodyMedium, color = muted)
        }
        Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = onStudy,
                enabled = deck.cards.isNotEmpty(),
                modifier = Modifier.weight(1f).heightIn(min = 46.dp),
            ) {
                Icon(painterResource(R.drawable.ic_play), contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Study")
            }
            OutlinedButton(
                onClick = onTest,
                enabled = TestQuestion.testable(deck.cards).isNotEmpty(),
                modifier = Modifier.weight(1f).heightIn(min = 46.dp),
            ) {
                Icon(painterResource(R.drawable.ic_trophy), contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Test")
            }
        }
        HorizontalDivider(Modifier.padding(vertical = 8.dp))
    }
}

@Composable
private fun CardTile(card: Flashcard, labels: CardLabels) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    OutlinedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp)) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            MathText(
                card.term,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
                isLatex = labels.term.isLatexLabel,
            )
            if (card.definition.isNotEmpty()) {
                MathText(
                    card.definition,
                    style = MaterialTheme.typography.bodyMedium,
                    color = muted,
                    isLatex = labels.definition.isLatexLabel,
                )
            }
            if (card.mnemonic.isNotEmpty()) {
                MathText(card.mnemonic, style = MaterialTheme.typography.bodySmall, color = muted)
            }
        }
    }
}
