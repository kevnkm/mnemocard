package com.mnemocard.app.ui

import android.content.Context
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.semantics.Role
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
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mnemocard.app.CardFace
import com.mnemocard.app.CardFaceKind
import com.mnemocard.app.CardLabels
import com.mnemocard.app.CardSpeaker
import com.mnemocard.app.CardSpeech
import com.mnemocard.app.Deck
import com.mnemocard.app.KEY_AUTO_PLAY_AUDIO
import com.mnemocard.app.R
import com.mnemocard.app.RemoteImage
import com.mnemocard.app.ScrollSettings
import com.mnemocard.app.SPEECH_PREFS_NAME
import com.mnemocard.app.Srs
import com.mnemocard.app.StudyStore
import com.mnemocard.app.faces
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.runtime.collectAsState
import com.mnemocard.app.isLatexLabel
import com.mnemocard.app.rememberCardSpeaker
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// Matches packages/core/src/skim.ts.
private val AdvanceDistance = 72.dp // SKIM_CLASSIC_ADVANCE_PX
private val FlickMinDistance = 20.dp // SKIM_FLICK_MIN_PULL_PX
private const val FlickVelocityDp = 500f // SKIM_FLICK_VELOCITY_PX_S
private val CardGap = 16.dp
private const val RubberBand = 0.2f
private val CardShape = RoundedCornerShape(30.dp)

/** Where the reel is. Only the card index survives recreation; the rest is mid-gesture state. */
@Stable
private class ReelState(index: Int) {
    /** The card on screen. The deck's card count is the end card. */
    var index by mutableIntStateOf(index)
    /** How far the stack is dragged vertically, in px. */
    var offset by mutableFloatStateOf(0f)
    /** The current card's face position; fractional while swiping between faces. */
    var faceProgress by mutableFloatStateOf(0f)
    /** The face each visited card was left on, so a card keeps its face as it slides away. */
    val faceByCard = mutableStateMapOf<Int, Int>()
    /** This session's rating for each card, by position. */
    val ratings = mutableStateMapOf<Int, Srs.Rating>()
    /** Slides to the next card; set by the reel once it knows its size. */
    var advance: () -> Unit = {}

    var pull = 0f
    var faceAtDragStart = 0f
    var faceDrag = 0f
    var cardMotion: Job? = null
    var faceMotion: Job? = null

    val faceIndex: Int get() = faceByCard[index] ?: 0

    companion object {
        val Saver = Saver<ReelState, Int>(save = { it.index }, restore = { ReelState(it) })
    }
}

/**
 * Shows a deck as a reel of full-height cards: drag up for the next
 * card and down for the previous one, and swipe sideways or tap a side to step through a card's
 * faces (term, definition, notes). Rating a card schedules its next review with FSRS and moves on;
 * swiping moves on without rating, like skipping on the web.
 */
@Composable
fun DeckScreen(deck: Deck, onBack: () -> Unit) {
    val mnemonics by StudyStore.mnemonics.collectAsState()
    val progress by StudyStore.progress.collectAsState()
    val state = rememberSaveable(deck.id, saver = ReelState.Saver) { ReelState(0) }
    val count = deck.cards.size
    val labels = deck.labels ?: CardLabels()
    val colors = MaterialTheme.colorScheme
    val dark = isSystemInDarkTheme()
    val context = LocalContext.current
    val prefs = remember(context) { context.getSharedPreferences(SPEECH_PREFS_NAME, Context.MODE_PRIVATE) }
    var autoPlayAudio by remember { mutableStateOf(prefs.getBoolean(KEY_AUTO_PLAY_AUDIO, false)) }
    val speaker = rememberCardSpeaker()

    LaunchedEffect(autoPlayAudio, state.index, state.faceIndex, deck.id) {
        if (!autoPlayAudio || state.index >= count) {
            if (!autoPlayAudio) speaker.stop()
            return@LaunchedEffect
        }
        val card = deck.cards[state.index]
        val faces = card.faces(labels, deck.langs, mnemonics[card.id])
        val face = faces.getOrNull(state.faceIndex) ?: return@LaunchedEffect
        if (!CardSpeech.canSpeak(face)) {
            speaker.stop()
            return@LaunchedEffect
        }
        delay(120)
        speaker.speak(face, toggle = false)
    }

    Scaffold(
        topBar = {
            ReelTopBar(
                position = minOf(state.index + 1, count),
                count = count,
                autoPlayAudio = autoPlayAudio,
                onToggleAutoPlay = {
                    autoPlayAudio = !autoPlayAudio
                    prefs.edit().putBoolean(KEY_AUTO_PLAY_AUDIO, autoPlayAudio).apply()
                    if (!autoPlayAudio) speaker.stop()
                },
                onBack = {
                    speaker.stop()
                    onBack()
                },
            )
        },
        bottomBar = {
            if (count > 0) {
                val onCard = state.index < count
                RatingBar(
                    visible = onCard,
                    selected = state.ratings[state.index],
                    intervalFor = { rating ->
                        if (onCard) Srs.intervalLabel(progress[deck.cards[state.index].id]?.item, rating) else ""
                    },
                    onRate = { rating ->
                        if (state.index < count) {
                            StudyStore.record(deck.id, deck.cards[state.index].id, rating)
                            state.ratings[state.index] = rating
                            state.advance()
                        }
                    },
                )
            }
        },
        containerColor = if (dark) colors.surface else colors.surfaceContainer,
    ) { padding ->
        if (count == 0) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                Text("This deck doesn't have any cards yet.", color = colors.onSurfaceVariant)
            }
        } else {
            Reel(
                deck = deck,
                mnemonics = mnemonics,
                state = state,
                speaker = speaker,
                cardColor = if (dark) colors.surfaceContainerHigh else colors.surfaceContainerLowest,
                modifier = Modifier.padding(padding),
            )
        }
    }
}

@Composable
private fun ReelTopBar(
    position: Int,
    count: Int,
    autoPlayAudio: Boolean,
    onToggleAutoPlay: () -> Unit,
    onBack: () -> Unit,
) {
    val progress by animateFloatAsState(
        targetValue = if (count == 0) 0f else position.toFloat() / count,
        label = "progress",
    )
    Row(
        Modifier
            .fillMaxWidth()
            .windowInsetsPadding(WindowInsets.statusBars)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        FilledTonalIconButton(onClick = onBack) {
            Icon(painterResource(R.drawable.ic_close), contentDescription = "Close")
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "STUDY",
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 1.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    "$position / $count",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 8.dp),
                )
            }
            LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth())
        }
        FilledTonalIconButton(
            onClick = onToggleAutoPlay,
            colors = if (autoPlayAudio) {
                IconButtonDefaults.filledTonalIconButtonColors(
                    containerColor = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                )
            } else {
                IconButtonDefaults.filledTonalIconButtonColors()
            },
        ) {
            Icon(
                painterResource(if (autoPlayAudio) R.drawable.ic_volume_up else R.drawable.ic_volume_off),
                contentDescription = if (autoPlayAudio) "Turn off auto-play audio" else "Turn on auto-play audio",
            )
        }
    }
}

/** Again, Hard, Good and Easy, each with the wait it would give. Hidden on the end card but keeps its space. */
@Composable
private fun RatingBar(
    visible: Boolean,
    selected: Srs.Rating?,
    intervalFor: (Srs.Rating) -> String,
    onRate: (Srs.Rating) -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val dark = isSystemInDarkTheme()
    Row(
        Modifier
            .fillMaxWidth()
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(start = 12.dp, end = 12.dp, bottom = 8.dp)
            .graphicsLayer { alpha = if (visible) 1f else 0f },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Srs.Rating.entries.forEach { rating ->
            val tint = rating.tint()
            val interval = intervalFor(rating)
            val shape = RoundedCornerShape(16.dp)
            Column(
                Modifier
                    .weight(1f)
                    .heightIn(min = 52.dp)
                    .clip(shape)
                    .background(if (dark) colors.surfaceContainerHigh else colors.surfaceContainerLowest)
                    .border(1.dp, if (selected == rating) tint else colors.outlineVariant.copy(alpha = 0.6f), shape)
                    .clickable(enabled = visible, role = Role.Button, onClickLabel = "${rating.title}, next review in $interval") {
                        onRate(rating)
                    }
                    .padding(vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text(rating.title, color = tint, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleSmall)
                Text(interval, color = colors.onSurfaceVariant, style = MaterialTheme.typography.labelSmall)
            }
        }
    }
}

private fun Srs.Rating.tint(): Color = when (this) {
    Srs.Rating.Again -> Color(0xFFDC2626)
    Srs.Rating.Hard -> Color(0xFFEA580C)
    Srs.Rating.Good -> Color(0xFF16A34A)
    Srs.Rating.Easy -> Color(0xFF2563EB)
}

@Composable
private fun Reel(
    deck: Deck,
    mnemonics: Map<String, String>,
    state: ReelState,
    speaker: CardSpeaker,
    cardColor: Color,
    modifier: Modifier,
) {
    val count = deck.cards.size
    val labels = deck.labels ?: CardLabels()
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    // The user's scroll sensitivity eases or tightens how far/fast a swipe must go.
    val sensitivity = ScrollSettings.sensitivity
    val advance = with(density) { AdvanceDistance.toPx() } / sensitivity
    val flickMin = with(density) { FlickMinDistance.toPx() } / sensitivity
    val flickVelocity = FlickVelocityDp * density.density / sensitivity
    fun facesAt(slot: Int) = deck.cards[slot].let { it.faces(labels, deck.langs, mnemonics[it.id]) }
    fun faceCount(): Int = if (state.index < count) facesAt(state.index).size else 0

    BoxWithConstraints(
        modifier
            .fillMaxSize()
            .padding(start = 12.dp, end = 12.dp, bottom = 12.dp)
            .clipToBounds(),
    ) {
        val width = constraints.maxWidth.toFloat()
        val stride = constraints.maxHeight + with(density) { CardGap.toPx() }

        /** Slides to the next or previous card, or back to rest when there isn't one. */
        fun move(step: Int) {
            val target = state.index + step
            val moving = step != 0 && target in 0..count
            if (moving) speaker.stop()
            state.cardMotion?.cancel()
            state.cardMotion = scope.launch {
                if (moving) {
                    // Keep the new card where the finger left it, then settle it.
                    state.offset += step * stride
                    state.index = target
                    state.faceProgress = 0f
                    state.faceByCard[target] = 0
                    haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
                }
                animate(
                    initialValue = state.offset,
                    targetValue = 0f,
                    animationSpec = tween(if (moving) 200 else 140, easing = FastOutSlowInEasing),
                ) { value, _ -> state.offset = value }
            }
        }

        state.advance = { move(1) }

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

        fun restart() {
            speaker.stop()
            state.cardMotion?.cancel()
            state.faceMotion?.cancel()
            state.faceByCard.clear()
            state.ratings.clear()
            state.offset = 0f
            state.faceProgress = 0f
            state.index = 0
        }

        val vertical = rememberDraggableState { delta ->
            state.pull += delta
            val atLimit = if (state.pull > 0) state.index == 0 else state.index == count
            state.offset = if (atLimit) state.pull * RubberBand else state.pull
        }
        val sideways = rememberDraggableState { delta ->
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
                        state.cardMotion?.cancel()
                        state.pull = state.offset
                    },
                    onDragStopped = { velocity ->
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
                        state.faceMotion?.cancel()
                        state.faceAtDragStart = state.faceProgress
                        state.faceDrag = 0f
                    },
                    onDragStopped = { velocity ->
                        val last = (faceCount() - 1).coerceAtLeast(0)
                        val start = state.faceAtDragStart.roundToInt().coerceIn(0, last)
                        // Negative when the finger moved left, toward the next face.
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
                .pointerInput(deck) {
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
                            EndCard(
                                count = count,
                                rated = state.ratings.size,
                                remembered = state.ratings.values.count { it.value >= Srs.Rating.Good.value },
                                color = cardColor,
                                onRestart = ::restart,
                            )
                        } else {
                            ReelCard(
                                faces = facesAt(slot),
                                color = cardColor,
                                progress = {
                                    if (slot == state.index) state.faceProgress
                                    else (state.faceByCard[slot] ?: 0).toFloat()
                                },
                                speakingText = if (slot == state.index) speaker.speakingText else null,
                                onSpeak = { face ->
                                    speaker.speak(face, toggle = true)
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
internal fun ReelCard(
    faces: List<CardFace>,
    color: Color,
    progress: () -> Float,
    speakingText: String? = null,
    onSpeak: ((CardFace) -> Unit)? = null,
    badge: String? = null,
    footer: (@Composable () -> Unit)? = null,
) {
    Column(
        Modifier
            .fillMaxSize()
            .clip(CardShape)
            .background(color)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f), CardShape),
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(start = 20.dp, end = 20.dp, top = 18.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (badge != null) {
                Box(
                    Modifier
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f))
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                ) {
                    Text(
                        badge.uppercase(),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.8.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            } else {
                Spacer(Modifier.width(1.dp))
            }
            if (faces.size > 1) FaceDots(faces.size, progress)
        }
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().clipToBounds()) {
            val slideWidth = maxWidth
            val slidePx = constraints.maxWidth.toFloat()
            Row(
                Modifier
                    .wrapContentWidth(Alignment.Start, unbounded = true)
                    .fillMaxHeight()
                    .graphicsLayer { translationX = -progress() * slidePx },
            ) {
                faces.forEach { face ->
                    FaceSlide(
                        face = face,
                        isSpeaking = speakingText == face.text,
                        onSpeak = onSpeak?.let { handler -> { handler(face) } },
                        modifier = Modifier.width(slideWidth).fillMaxHeight(),
                    )
                }
            }
        }
        if (footer != null) {
            Box(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 4.dp)) {
                footer()
            }
        }
        Spacer(Modifier.height(14.dp))
    }
}

@Composable
private fun FaceDots(count: Int, progress: () -> Float) {
    val current = progress().coerceIn(0f, (count - 1).toFloat())
    val inactive = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.16f)
    val accent = MaterialTheme.colorScheme.primary
    Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        repeat(count) { i ->
            val active = (1f - abs(current - i)).coerceAtLeast(0f)
            Box(
                Modifier
                    .height(6.dp)
                    .width(6.dp + 12.dp * active)
                    .clip(CircleShape)
                    .background(lerp(inactive, accent, active)),
            )
        }
    }
}

@Composable
private fun FaceSlide(
    face: CardFace,
    isSpeaking: Boolean,
    onSpeak: (() -> Unit)?,
    modifier: Modifier,
) {
    val typography = MaterialTheme.typography
    // Smaller type for longer text.
    val style = when (face.text.length) {
        in 0..40 -> typography.headlineLarge
        in 41..90 -> typography.headlineSmall
        in 91..200 -> typography.titleLarge
        else -> typography.titleMedium
    }
    Column(
        modifier.padding(horizontal = 28.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            face.label.uppercase(),
            style = typography.labelSmall,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 2.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(14.dp))
        when (face.kind) {
            CardFaceKind.IMAGE -> {
                RemoteImage(
                    url = face.text,
                    contentDescription = face.label,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 280.dp)
                        .clip(RoundedCornerShape(16.dp)),
                )
            }
            CardFaceKind.AUDIO -> {
                if (onSpeak != null) {
                    FilledTonalIconButton(
                        onClick = onSpeak,
                        modifier = Modifier.size(84.dp),
                        shape = RoundedCornerShape(24.dp),
                        colors = IconButtonDefaults.filledTonalIconButtonColors(
                            containerColor = MaterialTheme.colorScheme.primary,
                            contentColor = MaterialTheme.colorScheme.onPrimary,
                        ),
                    ) {
                        Icon(
                            painterResource(if (isSpeaking) R.drawable.ic_volume_up else R.drawable.ic_play),
                            contentDescription = if (isSpeaking) "Stop audio" else "Play audio",
                            modifier = Modifier.size(36.dp),
                        )
                    }
                }
            }
            CardFaceKind.TEXT -> {
                MathText(
                    face.text,
                    style = style,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                    isLatex = face.label.isLatexLabel,
                )
                if (onSpeak != null && CardSpeech.canSpeak(face)) {
                    Spacer(Modifier.height(20.dp))
                    FilledTonalIconButton(
                        onClick = onSpeak,
                        colors = if (isSpeaking) {
                            IconButtonDefaults.filledTonalIconButtonColors(
                                containerColor = MaterialTheme.colorScheme.primaryContainer,
                                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                            )
                        } else {
                            IconButtonDefaults.filledTonalIconButtonColors(
                                containerColor = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f),
                                contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        },
                    ) {
                        Icon(
                            painterResource(R.drawable.ic_volume_up),
                            contentDescription = if (isSpeaking) "Stop speaking" else "Speak",
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EndCard(count: Int, rated: Int, remembered: Int, color: Color, onRestart: () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .clip(CardShape)
            .background(color)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f), CardShape)
            .padding(28.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier
                .size(80.dp)
                .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(26.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                painterResource(R.drawable.ic_check),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onPrimary,
                modifier = Modifier.size(40.dp),
            )
        }
        Text(
            "That's the whole deck",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
        )
        Text(
            if (count == 1) "You went through 1 card." else "You went through all $count cards.",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        if (rated > 0) {
            Text(
                "You remembered $remembered of $rated rated. Each one's next review is scheduled.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }
        Button(onClick = onRestart) { Text("Start over") }
    }
}
