package com.mnemocard.app.ui

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.mnemocard.app.Card
import com.mnemocard.app.CardFace
import com.mnemocard.app.CardLabels
import com.mnemocard.app.CommunityDeck
import com.mnemocard.app.CommunityDecks
import com.mnemocard.app.Deck
import com.mnemocard.app.ExploreViewModel
import com.mnemocard.app.R
import com.mnemocard.app.ScrollSettings
import com.mnemocard.app.rememberCardSpeaker
import kotlin.math.roundToInt
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

private val FeedAdvanceDistance = 72.dp
private val FeedFlickMinDistance = 20.dp
private const val FeedFlickVelocityDp = 500f
private val FeedCardGap = 16.dp
private const val FeedRubberBand = 0.2f

// monic's reel timings: a quick ease-in-out settle onto the next card, a faster snap-back.
private val FeedSettleEasing = CubicBezierEasing(0.455f, 0.03f, 0.515f, 0.955f)
private const val FeedSettleMs = 170
private const val FeedSnapBackMs = 140
private val FeedCardShape = RoundedCornerShape(30.dp)

private const val MAX_FEED_ITEMS = 60
private const val MAX_PERSONAL_PER_DECK = 12
private const val MAX_RECOMMENDED_PER_DECK = 4

private enum class FeedSource(val badge: String) {
    Personal("Your deck"),
    Recommended("For you"),
}

private data class ForYouFeedItem(
    val id: String,
    val card: Card,
    val deck: Deck,
    val icon: String,
    val source: FeedSource,
) {
    val faces: List<CardFace>
        get() = card.faces(deck.labels ?: CardLabels(), deck.langs)
}

private fun <T> interleave(groups: List<List<T>>): List<T> {
    val longest = groups.maxOfOrNull { it.size } ?: 0
    val out = ArrayList<T>()
    for (i in 0 until longest) {
        for (group in groups) {
            if (i < group.size) out.add(group[i])
        }
    }
    return out
}

private fun buildForYouFeed(
    personalDecks: List<Deck>,
    communityDecks: List<CommunityDeck>,
): List<ForYouFeedItem> {
    val personalIds = personalDecks.mapTo(HashSet()) { it.id }

    val personalGroups = personalDecks.map { deck ->
        val labels = deck.labels ?: CardLabels()
        val icon = deck.icon?.takeIf { it.isNotEmpty() } ?: "📚"
        deck.cards
            .filter { it.faces(labels).isNotEmpty() }
            .take(MAX_PERSONAL_PER_DECK)
            .map { card ->
                ForYouFeedItem(
                    id = "personal:${deck.id}:${card.id}",
                    card = card,
                    deck = deck,
                    icon = icon,
                    source = FeedSource.Personal,
                )
            }
    }
    val personal = interleave(personalGroups)

    val recommendedGroups = communityDecks
        .filter { it.deck.id !in personalIds }
        .map { entry ->
            val labels = entry.deck.labels ?: CardLabels()
            entry.deck.cards
                .filter { it.faces(labels).isNotEmpty() }
                .take(MAX_RECOMMENDED_PER_DECK)
                .map { card ->
                    ForYouFeedItem(
                        id = "recommended:${entry.deck.id}:${card.id}",
                        card = card,
                        deck = entry.deck,
                        icon = entry.icon,
                        source = FeedSource.Recommended,
                    )
                }
        }
    val recommended = interleave(recommendedGroups)

    return interleave(listOf(personal, recommended)).take(MAX_FEED_ITEMS)
}

@Stable
private class FeedReelState(index: Int) {
    var index by mutableIntStateOf(index)
    var offset by mutableFloatStateOf(0f)
    var faceProgress by mutableFloatStateOf(0f)
    val faceByCard = mutableStateMapOf<Int, Int>()

    var pull = 0f
    var faceAtDragStart = 0f
    var faceDrag = 0f
    var cardMotion: Job? = null

    /** True while a card settles into place; drags that start then are ignored until lift. */
    var settling = false
    var dragIgnored = false
    var faceMotion: Job? = null

    val faceIndex: Int get() = faceByCard[index] ?: 0

    companion object {
        val Saver = Saver<FeedReelState, Int>(save = { it.index }, restore = { FeedReelState(it) })
    }
}

/**
 * Reels-style "For You" flashcard feed on Home.
 */
@Composable
fun ForYouFeedScreen(
    decks: List<Deck>,
    explore: ExploreViewModel,
    onOpenDeck: (Deck) -> Unit,
    onCreate: () -> Unit,
    onExplore: () -> Unit,
) {
    LaunchedEffect(Unit) {
        if (CommunityDecks.isAvailable) explore.loadLatest()
    }

    val latestPhase = explore.latestPhase
    val communityDecks = (latestPhase as? ExploreViewModel.Phase.Loaded)?.decks.orEmpty()
    val loadingCommunity = CommunityDecks.isAvailable && latestPhase is ExploreViewModel.Phase.Loading

    val deckSignature = remember(decks, communityDecks) {
        val local = decks.joinToString("|") { "${it.id}:${it.cards.size}" }
        val remote = communityDecks.joinToString("|") { "${it.deck.id}:${it.deck.cards.size}" }
        "$local#$remote"
    }

    var builtSignature by remember { mutableStateOf("") }
    var feed by remember { mutableStateOf<List<ForYouFeedItem>>(emptyList()) }
    val state = rememberSaveable(saver = FeedReelState.Saver) { FeedReelState(0) }

    LaunchedEffect(deckSignature) {
        if (deckSignature != builtSignature) {
            builtSignature = deckSignature
            feed = buildForYouFeed(decks, communityDecks)
            if (state.index > feed.size) {
                state.index = 0
                state.faceProgress = 0f
                state.faceByCard.clear()
            }
        }
    }

    val isDark = isSystemInDarkTheme()
    val background = if (isDark) Color(0xFF000000) else Color(0xFFF2F2F7)
    val cardColor = if (isDark) Color(0xFF1C1C1E) else Color.White

    Scaffold(
        containerColor = background,
        contentWindowInsets = WindowInsets(0),
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .windowInsetsPadding(WindowInsets.statusBars),
        ) {
            FeedTopBar(
                position = if (feed.isEmpty()) null else minOf(state.index + 1, feed.size),
                count = feed.size,
                onRefresh = {
                    if (CommunityDecks.isAvailable) explore.loadLatest(force = true)
                    builtSignature = deckSignature
                    feed = buildForYouFeed(decks, communityDecks)
                    state.cardMotion?.cancel()
                    state.faceMotion?.cancel()
                    state.faceByCard.clear()
                    state.offset = 0f
                    state.faceProgress = 0f
                    state.index = 0
                },
            )

            when {
                loadingCommunity && feed.isEmpty() -> {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                }
                feed.isEmpty() -> {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.padding(32.dp),
                        ) {
                            Text("Your feed is empty", style = MaterialTheme.typography.titleLarge)
                            Text(
                                "Create a deck or explore the library to fill your For You feed.",
                                textAlign = TextAlign.Center,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                modifier = Modifier.padding(top = 8.dp),
                            ) {
                                Button(onClick = onCreate) { Text("Create a deck") }
                                OutlinedButton(onClick = onExplore) { Text("Explore") }
                            }
                        }
                    }
                }
                else -> {
                    FeedReel(
                        feed = feed,
                        state = state,
                        cardColor = cardColor,
                        onOpenDeck = onOpenDeck,
                        onRefresh = {
                            if (CommunityDecks.isAvailable) explore.loadLatest(force = true)
                            builtSignature = deckSignature
                            feed = buildForYouFeed(decks, communityDecks)
                            state.cardMotion?.cancel()
                            state.faceMotion?.cancel()
                            state.faceByCard.clear()
                            state.offset = 0f
                            state.faceProgress = 0f
                            state.index = 0
                        },
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .padding(start = 12.dp, end = 12.dp, bottom = 12.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun FeedTopBar(
    position: Int?,
    count: Int,
    onRefresh: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.weight(1f))
        if (position != null) {
            Text(
                "$position / $count",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.width(12.dp))
        }
        Text(
            "Refresh",
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .clickable(onClick = onRefresh)
                .padding(horizontal = 8.dp, vertical = 6.dp),
        )
    }
}

@Composable
private fun FeedReel(
    feed: List<ForYouFeedItem>,
    state: FeedReelState,
    cardColor: Color,
    onOpenDeck: (Deck) -> Unit,
    onRefresh: () -> Unit,
    modifier: Modifier,
) {
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val haptics = LocalHapticFeedback.current
    val speaker = rememberCardSpeaker()
    val count = feed.size
    // The user's scroll sensitivity eases or tightens how far/fast a swipe must go.
    val sensitivity = ScrollSettings.sensitivity
    val advance = with(density) { FeedAdvanceDistance.toPx() } / sensitivity
    val flickMin = with(density) { FeedFlickMinDistance.toPx() } / sensitivity
    val flickVelocity = FeedFlickVelocityDp * density.density / sensitivity
    val gap = with(density) { FeedCardGap.toPx() }

    fun faceCount() = if (state.index < count) feed[state.index].faces.size else 0

    BoxWithConstraints(modifier.clipToBounds()) {
        val width = constraints.maxWidth.toFloat().coerceAtLeast(1f)
        val stride = constraints.maxHeight.toFloat() + gap

        fun move(step: Int) {
            val target = state.index + step
            if (step != 0 && state.settling) return
            val moving = step != 0 && target in 0..count
            if (moving) speaker.stop()
            state.cardMotion?.cancel()
            state.cardMotion = scope.launch {
                if (moving) {
                    state.settling = true
                    state.offset += step * stride
                    state.index = target
                    state.faceProgress = 0f
                    state.faceByCard[target] = 0
                    haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
                }
                try {
                    animate(
                        initialValue = state.offset,
                        targetValue = 0f,
                        animationSpec = tween(
                            if (moving) FeedSettleMs else FeedSnapBackMs,
                            easing = FeedSettleEasing,
                        ),
                    ) { value, _ -> state.offset = value }
                } finally {
                    if (moving) state.settling = false
                }
            }
        }

        fun showFace(target: Int) {
            if (target != state.faceIndex) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
            state.faceByCard[state.index] = target
            state.faceMotion?.cancel()
            state.faceMotion = scope.launch {
                animate(
                    initialValue = state.faceProgress,
                    targetValue = target.toFloat(),
                    animationSpec = tween(185, easing = FastOutSlowInEasing),
                ) { value, _ -> state.faceProgress = value }
            }
        }

        fun stepFace(step: Int) {
            val faces = faceCount()
            if (faces < 2) return
            val target = (state.faceIndex + step).coerceIn(0, faces - 1)
            if (target != state.faceIndex) showFace(target)
        }

        val vertical = rememberDraggableState { delta ->
            if (state.dragIgnored) return@rememberDraggableState
            state.pull += delta
            val atLimit = if (state.pull > 0) state.index == 0 else state.index == count
            state.offset = if (atLimit) state.pull * FeedRubberBand else state.pull
        }
        val sideways = rememberDraggableState { delta ->
            if (state.dragIgnored) return@rememberDraggableState
            state.faceDrag += delta
            val raw = state.faceAtDragStart - state.faceDrag / width
            val last = (faceCount() - 1).coerceAtLeast(0).toFloat()
            state.faceProgress = when {
                raw < 0 -> raw * 0.22f
                raw > last -> last + (raw - last) * 0.22f
                else -> raw
            }
        }

        Box(
            Modifier
                .fillMaxSize()
                .draggable(
                    state = vertical,
                    orientation = Orientation.Vertical,
                    onDragStarted = {
                        state.dragIgnored = state.settling
                        if (!state.dragIgnored) {
                            state.cardMotion?.cancel()
                            state.pull = state.offset
                        }
                    },
                    onDragStopped = { velocity ->
                        if (state.dragIgnored) {
                            state.dragIgnored = false
                            return@draggable
                        }
                        val pull = state.pull
                        move(
                            when {
                                pull < 0 && (-pull >= advance || (-velocity >= flickVelocity && -pull >= flickMin)) -> 1
                                pull > 0 && (pull >= advance || velocity >= flickVelocity) -> -1
                                else -> 0
                            },
                        )
                    },
                )
                .draggable(
                    state = sideways,
                    orientation = Orientation.Horizontal,
                    enabled = faceCount() > 1,
                    onDragStarted = {
                        state.dragIgnored = state.settling
                        if (!state.dragIgnored) {
                            state.faceMotion?.cancel()
                            state.faceAtDragStart = state.faceProgress
                            state.faceDrag = 0f
                        }
                    },
                    onDragStopped = { velocity ->
                        if (state.dragIgnored) {
                            state.dragIgnored = false
                            return@draggable
                        }
                        val last = (faceCount() - 1).coerceAtLeast(0)
                        val start = state.faceAtDragStart.roundToInt().coerceIn(0, last)
                        val moved = state.faceDrag
                        val threshold = minOf(with(density) { 44.dp.toPx() }, width * 0.16f)
                        val slow = 220 * density.density
                        val fast = 380 * density.density
                        val target = when {
                            ((moved < -threshold && velocity <= slow) || velocity < -fast) && start < last -> start + 1
                            ((moved > threshold && velocity >= -slow) || velocity > fast) && start > 0 -> start - 1
                            else -> state.faceProgress.roundToInt().coerceIn(0, last)
                        }
                        showFace(target)
                    },
                )
                .pointerInput(feed) {
                    detectTapGestures { tap -> stepFace(if (tap.x < size.width / 2) -1 else 1) }
                }
                .semantics {
                    customActions = listOf(
                        CustomAccessibilityAction("Next card") { move(1); true },
                        CustomAccessibilityAction("Previous card") { move(-1); true },
                        CustomAccessibilityAction("Next side") { stepFace(1); true },
                        CustomAccessibilityAction("Previous side") { stepFace(-1); true },
                    )
                },
        ) {
            for (slot in maxOf(0, state.index - 1)..minOf(count, state.index + 1)) {
                key(slot) {
                    Box(
                        Modifier
                            .fillMaxSize()
                            .graphicsLayer { translationY = (slot - state.index) * stride + state.offset },
                    ) {
                        if (slot == count) {
                            FeedEndCard(count = count, color = cardColor, onRefresh = onRefresh)
                        } else {
                            val item = feed[slot]
                            ReelCard(
                                faces = item.faces,
                                color = cardColor,
                                progress = {
                                    if (slot == state.index) state.faceProgress
                                    else (state.faceByCard[slot] ?: 0).toFloat()
                                },
                                speakingText = if (slot == state.index) speaker.speakingText else null,
                                onSpeak = { face ->
                                    speaker.speak(face.text, face.label, face.lang, toggle = true)
                                },
                                badge = item.source.badge,
                                footer = {
                                    Row(
                                        Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(14.dp))
                                            .background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.05f))
                                            .clickable {
                                                speaker.stop()
                                                onOpenDeck(item.deck)
                                            }
                                            .padding(horizontal = 14.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(item.icon, style = MaterialTheme.typography.bodyMedium)
                                        Spacer(Modifier.width(8.dp))
                                        Text(
                                            item.deck.title,
                                            style = MaterialTheme.typography.bodyMedium,
                                            fontWeight = FontWeight.Medium,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Icon(
                                            painterResource(R.drawable.ic_chevron_right),
                                            contentDescription = null,
                                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                            modifier = Modifier.size(16.dp),
                                        )
                                    }
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FeedEndCard(count: Int, color: Color, onRefresh: () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .clip(FeedCardShape)
            .background(color)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f), FeedCardShape)
            .padding(28.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            "You're all caught up",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
        )
        Text(
            if (count == 1) "You went through 1 card in your feed."
            else "You went through all $count cards in your feed.",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Button(onClick = onRefresh) { Text("Refresh feed") }
    }
}
