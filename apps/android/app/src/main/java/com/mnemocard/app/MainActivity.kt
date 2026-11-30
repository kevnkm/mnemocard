package com.mnemocard.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.lifecycle.viewmodel.compose.viewModel
import com.mnemocard.app.ui.CreateScreen
import com.mnemocard.app.ui.DeckDetailScreen
import com.mnemocard.app.ui.DeckScreen
import com.mnemocard.app.ui.ExploreScreen
import com.mnemocard.app.ui.ForYouFeedScreen
import com.mnemocard.app.ui.GenerateDeckScreen
import com.mnemocard.app.ui.ImportCardsScreen
import com.mnemocard.app.ui.MyDecksScreen
import com.mnemocard.app.ui.OnboardingScreen
import com.mnemocard.app.ui.ProfileScreen
import com.mnemocard.app.ui.TestScreen
import com.mnemocard.app.ui.MnemoCardTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent { MnemoCardTheme { MnemoCardApp() } }
    }
}

@Composable
private fun MnemoCardApp() {
    val context = LocalContext.current
    LaunchedEffect(Unit) { RemoteSettings.load(context) }

    val decks by DeckStore.decks.collectAsState()
    val account by DeckStore.account.collectAsState()
    val onboarding by OnboardingStore.profile.collectAsState()
    val explore: ExploreViewModel = viewModel()
    val draft: CreateViewModel = viewModel()
    var tab by rememberSaveable { mutableStateOf(Tab.Home) }
    var generating by rememberSaveable { mutableStateOf(false) }
    var importing by rememberSaveable { mutableStateOf(false) }
    var showingMyDecks by rememberSaveable { mutableStateOf(false) }
    // An open deck covers the tabs. It's the user's own deck or one loaded in Explore.
    var openDeckId by rememberSaveable { mutableStateOf<String?>(null) }
    // What the open deck shows: its page, or studying or testing it from there.
    var deckMode by rememberSaveable { mutableStateOf(DeckMode.Page) }
    // The due cards when Review was tapped, fixed so reviewing doesn't reshuffle the session.
    var reviewCardIds by rememberSaveable { mutableStateOf(emptyList<String>()) }
    fun openDeck(deck: Deck) {
        openDeckId = deck.id
        deckMode = DeckMode.Page
    }
    val openDeck = openDeckId?.let { id -> decks.firstOrNull { it.id == id } ?: explore.deck(id) }
    // A deck that can't be found (say, an Explore deck after the process restarts) shouldn't
    // pop open later once Explore loads it again.
    LaunchedEffect(openDeckId, openDeck == null) {
        if (openDeck == null) openDeckId = null
    }
    // Keeps each tab's scroll position while another tab or a deck is showing.
    val tabStates = rememberSaveableStateHolder()

    when {
        !onboarding.onboardingCompleted -> {
            OnboardingScreen(
                initialProfile = onboarding,
                account = account,
                onComplete = { subjectIds, motivation, dailyGoalMinutes, interests ->
                    OnboardingStore.complete(subjectIds, motivation, dailyGoalMinutes, interests)
                },
            )
        }
        generating -> {
            BackHandler { generating = false }
            GenerateDeckScreen(
                initialTopic = draft.title.trim(),
                onClose = { generating = false },
                onAdd = {
                    draft.addGenerated(it)
                    generating = false
                },
            )
        }
        importing -> {
            BackHandler { importing = false }
            ImportCardsScreen(
                room = draft.room,
                onClose = { importing = false },
                onImport = {
                    draft.addImported(it)
                    importing = false
                },
            )
        }
        openDeck != null -> when (deckMode) {
            DeckMode.Page -> {
                BackHandler { openDeckId = null }
                DeckDetailScreen(
                    deck = openDeck,
                    isOwn = decks.any { it.id == openDeck.id },
                    onBack = { openDeckId = null },
                    onStudy = { deckMode = DeckMode.Study },
                    onTest = { deckMode = DeckMode.Test },
                    onReviewDue = {
                        reviewCardIds = StudyStore.progress.value.dueCards(openDeck).map { it.id }
                        deckMode = DeckMode.Review
                    },
                )
            }
            DeckMode.Review -> {
                BackHandler { deckMode = DeckMode.Page }
                val byId = openDeck.cards.associateBy { it.id }
                DeckScreen(
                    deck = openDeck.copy(cards = reviewCardIds.mapNotNull { byId[it] }),
                    onBack = { deckMode = DeckMode.Page },
                )
            }
            DeckMode.Study -> {
                BackHandler { deckMode = DeckMode.Page }
                DeckScreen(deck = openDeck, onBack = { deckMode = DeckMode.Page })
            }
            DeckMode.Test -> {
                BackHandler { deckMode = DeckMode.Page }
                TestScreen(deck = openDeck, onBack = { deckMode = DeckMode.Page })
            }
        }
        showingMyDecks -> {
            BackHandler { showingMyDecks = false }
            MyDecksScreen(
                decks = decks,
                onBack = { showingMyDecks = false },
                onOpen = ::openDeck,
                onDelete = { DeckStore.delete(it.id) },
            )
        }
        else -> {
            BackHandler(enabled = tab != Tab.Home) { tab = Tab.Home }
            Scaffold(
                bottomBar = {
                    NavigationBar {
                        TabItem("Home", R.drawable.ic_home, tab == Tab.Home) { tab = Tab.Home }
                        TabItem("Explore", R.drawable.ic_explore, tab == Tab.Explore) { tab = Tab.Explore }
                        TabItem("Create", R.drawable.ic_add_circle, tab == Tab.Create) { tab = Tab.Create }
                        TabItem("Profile", R.drawable.ic_person, tab == Tab.Profile) { tab = Tab.Profile }
                    }
                },
                // Each tab's own Scaffold handles the status bar.
                contentWindowInsets = WindowInsets(0),
            ) { padding ->
                Box(Modifier.padding(padding).consumeWindowInsets(padding)) {
                    tabStates.SaveableStateProvider(tab.name) {
                        when (tab) {
                            Tab.Home -> ForYouFeedScreen(
                                decks = decks,
                                explore = explore,
                                onOpenDeck = ::openDeck,
                                onCreate = { tab = Tab.Create },
                                onExplore = { tab = Tab.Explore },
                            )
                            Tab.Explore -> ExploreScreen(explore, onOpen = ::openDeck)
                            Tab.Create -> CreateScreen(
                                draft = draft,
                                onGenerate = { generating = true },
                                onImport = { importing = true },
                                // Show the new deck where it lands.
                                onSaved = { tab = Tab.Home },
                            )
                            Tab.Profile -> ProfileScreen(
                                account = account,
                                deckCount = decks.size,
                                onMyDecks = { showingMyDecks = true },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RowScope.TabItem(
    label: String,
    @DrawableRes icon: Int,
    selected: Boolean,
    onClick: () -> Unit,
) {
    NavigationBarItem(
        selected = selected,
        onClick = onClick,
        icon = { Icon(painterResource(icon), contentDescription = null) },
        label = { Text(label) },
    )
}

private enum class Tab { Home, Explore, Create, Profile }

private enum class DeckMode { Page, Study, Review, Test }
