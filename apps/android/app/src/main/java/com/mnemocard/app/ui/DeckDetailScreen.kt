package com.mnemocard.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.CircleShape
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
import com.mnemocard.app.HybridAI
import com.mnemocard.app.OnboardingStore
import com.mnemocard.app.StudyStore
import com.mnemocard.app.cardMnemonic
import com.mnemocard.app.dueCards
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.TextButton
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import com.mnemocard.app.RemoteImage
import com.mnemocard.app.rememberCardSpeaker
import kotlinx.coroutines.launch

/**
 * A deck's detail page: its title, source and description, Study and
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
    onReviewDue: () -> Unit,
) {
    val progress by StudyStore.progress.collectAsState()
    val mnemonics by StudyStore.mnemonics.collectAsState()
    val dueCount = progress.dueCards(deck).size
    val speaker = rememberCardSpeaker()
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
                    dueCount = dueCount,
                    onStudy = onStudy,
                    onTest = onTest,
                    onReviewDue = onReviewDue,
                )
            }
            // Positions as keys: nothing guarantees card ids are unique within a deck.
            items(deck.cards) { card ->
                CardTile(
                    card = card,
                    labels = deck.labels ?: CardLabels(),
                    personal = mnemonics[card.id],
                    playingAudioUrl = speaker.speakingText,
                    onToggleAudio = { url -> speaker.playAudio(url, toggle = true) },
                )
            }
        }
    }
}

@Composable
private fun Header(
    deck: Deck,
    source: String,
    dueCount: Int,
    onStudy: () -> Unit,
    onTest: () -> Unit,
    onReviewDue: () -> Unit,
) {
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
            if (dueCount > 0) {
                Text("$dueCount due", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            }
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
        if (dueCount > 0) {
            OutlinedButton(onClick = onReviewDue, modifier = Modifier.fillMaxWidth().heightIn(min = 46.dp)) {
                Text(if (dueCount == 1) "Review 1 due card" else "Review $dueCount due cards")
            }
        }
        HorizontalDivider(Modifier.padding(vertical = 8.dp))
    }
}

@Composable
private fun CardTile(
    card: Flashcard,
    labels: CardLabels,
    personal: String?,
    playingAudioUrl: String?,
    onToggleAudio: (String) -> Unit,
) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var generating by remember(card.id) { mutableStateOf(false) }
    var error by remember(card.id) { mutableStateOf<String?>(null) }
    // Asks for a mnemonic built around the learner's onboarding interests.
    fun generate() {
        generating = true
        error = null
        scope.launch {
            try {
                val text = HybridAI.cardMnemonic(
                    context, card.term, card.definition, OnboardingStore.profile.value.interests,
                )
                StudyStore.setMnemonic(card.id, text)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                error = e.message ?: "Couldn't make a mnemonic. Try again."
            } finally {
                generating = false
            }
        }
    }
    OutlinedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp)) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (card.term.isNotEmpty()) {
                MathText(
                    card.term,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                    isLatex = labels.term.isLatexLabel,
                )
            }
            if (!card.imageUrl.isNullOrEmpty()) {
                RemoteImage(
                    url = card.imageUrl,
                    contentDescription = "Card image",
                    modifier = Modifier
                        .padding(top = 4.dp)
                        .fillMaxWidth()
                        .heightIn(max = 180.dp)
                        .clip(RoundedCornerShape(12.dp)),
                )
            }
            if (!card.audioUrl.isNullOrEmpty()) {
                val isPlaying = playingAudioUrl == card.audioUrl
                Row(
                    Modifier
                        .padding(top = 4.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.primaryContainer)
                        .clickable { onToggleAudio(card.audioUrl) }
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        painterResource(if (isPlaying) R.drawable.ic_volume_up else R.drawable.ic_play),
                        contentDescription = if (isPlaying) "Stop audio" else "Play audio",
                        tint = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        if (isPlaying) "Stop audio" else "Play audio",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                    )
                }
            }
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
            if (personal != null) {
                Text(
                    "✨ $personal",
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier
                        .padding(top = 4.dp)
                        .fillMaxWidth()
                        .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.1f), RoundedCornerShape(12.dp))
                        .padding(10.dp),
                )
            }
            error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
            if (card.definition.isNotEmpty()) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (generating) {
                        CircularProgressIndicator(Modifier.padding(8.dp).size(18.dp), strokeWidth = 2.dp)
                    } else {
                        TextButton(onClick = ::generate) {
                            Text(if (personal == null) "✨ Make my mnemonic" else "✨ New mnemonic")
                        }
                        if (personal != null) {
                            TextButton(onClick = { StudyStore.setMnemonic(card.id, null) }) {
                                Text("Remove", color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                }
            }
        }
    }
}
