package com.mnemocard.app.ui

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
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
import com.mnemocard.app.CardLabels
import com.mnemocard.app.Deck
import com.mnemocard.app.R
import com.mnemocard.app.isLatexLabel
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.Job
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
 * Shows a deck as a reel of full-height cards, like skim mode in monic-app: drag up for the next
 * card and down for the previous one, and swipe sideways or tap a side to step through a card's
 * faces (term, definition, notes).
 */
@Composable
fun DeckScreen(deck: Deck, onBack: () -> Unit) {
    val state = rememberSaveable(deck.id, saver = ReelState.Saver) { ReelState(0) }
    val count = deck.cards.size
    val colors = MaterialTheme.colorScheme
    val dark = isSystemInDarkTheme()
    Scaffold(
        topBar = { ReelTopBar(position = minOf(state.index + 1, count), count, onBack) },
        containerColor = if (dark) colors.surface else colors.surfaceContainer,
    ) { padding ->
        if (count == 0) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                Text("This deck doesn't have any cards yet.", color = colors.onSurfaceVariant)
            }
        } else {
            Reel(
                deck = deck,
                state = state,
                cardColor = if (dark) colors.surfaceContainerHigh else colors.surfaceContainerLowest,
                modifier = Modifier.padding(padding),
            )
        }
    }
}

@Composable
private fun ReelTopBar(position: Int, count: Int, onBack: () -> Unit) {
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
    }
}

@Composable
private fun Reel(deck: Deck, state: ReelState, cardColor: Color, modifier: Modifier) {
    val count = deck.cards.size
    val labels = deck.labels ?: CardLabels()
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    val advance = with(density) { AdvanceDistance.toPx() }
    val flickMin = with(density) { FlickMinDistance.toPx() }
    val flickVelocity = FlickVelocityDp * density.density
    fun faceCount(): Int = if (state.index < count) deck.cards[state.index].faces(labels).size else 0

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
            state.cardMotion?.cancel()
            state.faceMotion?.cancel()
            state.faceByCard.clear()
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
                            EndCard(count, cardColor, onRestart = ::restart)
                        } else {
                            ReelCard(
                                faces = deck.cards[slot].faces(labels),
                                color = cardColor,
                                progress = {
                                    if (slot == state.index) state.faceProgress
                                    else (state.faceByCard[slot] ?: 0).toFloat()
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
private fun ReelCard(faces: List<CardFace>, color: Color, progress: () -> Float) {
    Column(
        Modifier
            .fillMaxSize()
            .clip(CardShape)
            .background(color)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f), CardShape),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 22.dp).height(6.dp),
            horizontalArrangement = Arrangement.End,
        ) {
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
                    FaceSlide(face, Modifier.width(slideWidth).fillMaxHeight())
                }
            }
        }
        Spacer(Modifier.height(18.dp))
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
private fun FaceSlide(face: CardFace, modifier: Modifier) {
    val typography = MaterialTheme.typography
    // Smaller type for longer text, like the reel cards in monic-app.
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
        MathText(
            face.text,
            style = style,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
            isLatex = face.label.isLatexLabel,
        )
    }
}

@Composable
private fun EndCard(count: Int, color: Color, onRestart: () -> Unit) {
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
        Button(onClick = onRestart) { Text("Start over") }
    }
}
