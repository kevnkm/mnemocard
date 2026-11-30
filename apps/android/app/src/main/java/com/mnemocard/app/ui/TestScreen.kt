package com.mnemocard.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mnemocard.app.Answer
import com.mnemocard.app.Card as Flashcard
import com.mnemocard.app.CardLabels
import com.mnemocard.app.Deck
import com.mnemocard.app.R
import com.mnemocard.app.TestQuestion
import com.mnemocard.app.isLatexLabel

private val Correct = Color(0xFF16A34A)

private enum class OptionStatus { Idle, Correct, Wrong, Dimmed }

/**
 * Tests a deck one question at a time with instant feedback, then shows the score and the cards
 * to review, like the test screen in monic-app.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TestScreen(deck: Deck, onBack: () -> Unit) {
    val labels = deck.labels ?: CardLabels()
    val haptics = LocalHapticFeedback.current
    var questions by remember(deck.id) { mutableStateOf(TestQuestion.make(deck.cards)) }
    var index by remember(deck.id) { mutableIntStateOf(0) }
    // Whether each answered question was right.
    val results = remember(deck.id) { mutableStateMapOf<String, Boolean>() }
    var finished by remember(deck.id) { mutableStateOf(false) }

    fun grade(question: TestQuestion, correct: Boolean) {
        if (question.id in results) return
        results[question.id] = correct
        haptics.performHapticFeedback(if (correct) HapticFeedbackType.Confirm else HapticFeedbackType.Reject)
    }

    fun start(cards: List<Flashcard>) {
        questions = TestQuestion.make(cards, count = minOf(10, cards.size))
        index = 0
        results.clear()
        finished = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Test") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(painterResource(R.drawable.ic_arrow_back), contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding).imePadding()) {
            when {
                questions.isEmpty() -> Text(
                    "Cards need a term and a definition to be tested.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.align(Alignment.Center).padding(32.dp),
                )
                finished -> Summary(
                    questions = questions,
                    results = results,
                    labels = labels,
                    onRetakeMissed = { missed -> start(missed) },
                    onRetakeAll = { start(deck.cards) },
                    onDone = onBack,
                )
                else -> {
                    val question = questions[index]
                    // A fresh composition per question resets its answer and focus.
                    key(question.id) {
                        QuestionPage(
                            question = question,
                            labels = labels,
                            position = index,
                            total = questions.size,
                            result = results[question.id],
                            onAnswer = { correct -> grade(question, correct) },
                            onNext = { if (index == questions.size - 1) finished = true else index += 1 },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun QuestionPage(
    question: TestQuestion,
    labels: CardLabels,
    position: Int,
    total: Int,
    result: Boolean?,
    onAnswer: (Boolean) -> Unit,
    onNext: () -> Unit,
) {
    val revealed = result != null
    var picked by remember { mutableStateOf<Int?>(null) }
    var saidTrue by remember { mutableStateOf<Boolean?>(null) }
    var typed by remember { mutableStateOf("") }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Question ${position + 1} of $total", style = MaterialTheme.typography.labelLarge, color = muted)
            LinearProgressIndicator(
                progress = { (position + if (revealed) 1 else 0).toFloat() / total },
                modifier = Modifier.fillMaxWidth(),
            )
        }
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    when (question.kind) {
                        is TestQuestion.Kind.MultipleChoice -> "Choose the definition"
                        is TestQuestion.Kind.TrueFalse -> "True or false?"
                        TestQuestion.Kind.Written -> "Type the definition"
                    }.uppercase(),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 1.2.sp,
                    color = muted,
                )
                MathText(
                    question.card.term,
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.Bold,
                    isLatex = labels.term.isLatexLabel,
                )
            }

            when (val kind = question.kind) {
                is TestQuestion.Kind.MultipleChoice -> Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    kind.options.forEachIndexed { option, text ->
                        OptionRow(
                            text = text,
                            isLatex = labels.definition.isLatexLabel,
                            status = when {
                                !revealed -> OptionStatus.Idle
                                option == kind.answer -> OptionStatus.Correct
                                option == picked -> OptionStatus.Wrong
                                else -> OptionStatus.Dimmed
                            },
                            enabled = !revealed,
                        ) {
                            picked = option
                            onAnswer(option == kind.answer)
                        }
                    }
                }
                is TestQuestion.Kind.TrueFalse -> Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    MathText(
                        kind.shown,
                        style = MaterialTheme.typography.titleMedium,
                        isLatex = labels.definition.isLatexLabel,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(MaterialTheme.colorScheme.surfaceContainer)
                            .padding(16.dp),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        listOf(true, false).forEach { choice ->
                            OptionRow(
                                text = if (choice) "True" else "False",
                                status = when {
                                    !revealed -> OptionStatus.Idle
                                    choice == kind.isMatch -> OptionStatus.Correct
                                    choice == saidTrue -> OptionStatus.Wrong
                                    else -> OptionStatus.Dimmed
                                },
                                enabled = !revealed,
                                centered = true,
                                modifier = Modifier.weight(1f),
                            ) {
                                saidTrue = choice
                                onAnswer(choice == kind.isMatch)
                            }
                        }
                    }
                }
                TestQuestion.Kind.Written -> {
                    val focus = remember { FocusRequester() }
                    LaunchedEffect(Unit) { focus.requestFocus() }
                    fun check() {
                        if (!revealed && typed.isNotBlank()) onAnswer(Answer.isCorrect(typed, question.card.definition))
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = typed,
                            onValueChange = { typed = it },
                            placeholder = { Text("Your answer") },
                            singleLine = true,
                            enabled = !revealed,
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = { check() }),
                            modifier = Modifier.fillMaxWidth().focusRequester(focus),
                        )
                        if (!revealed) {
                            FilledTonalButton(
                                onClick = ::check,
                                enabled = typed.isNotBlank(),
                                modifier = Modifier.align(Alignment.End),
                            ) { Text("Check") }
                        }
                    }
                }
            }

            if (result != null) {
                Feedback(
                    correct = result,
                    answer = question.card.definition,
                    isLatex = labels.definition.isLatexLabel,
                )
            }
        }
        if (revealed) {
            Button(onClick = onNext, modifier = Modifier.fillMaxWidth().padding(20.dp).heightIn(min = 48.dp)) {
                Text(if (position == total - 1) "See results" else "Continue")
            }
        }
    }
}

@Composable
private fun OptionRow(
    text: String,
    status: OptionStatus,
    enabled: Boolean,
    modifier: Modifier = Modifier,
    isLatex: Boolean = false,
    centered: Boolean = false,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(14.dp)
    val border = when (status) {
        OptionStatus.Correct -> BorderStroke(1.5.dp, Correct)
        OptionStatus.Wrong -> BorderStroke(1.5.dp, colors.error)
        else -> BorderStroke(1.dp, colors.outlineVariant)
    }
    val background = when (status) {
        OptionStatus.Correct -> Correct.copy(alpha = 0.12f)
        OptionStatus.Wrong -> colors.error.copy(alpha = 0.12f)
        else -> colors.surfaceContainerLow
    }
    Row(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .background(background)
            .border(border, shape)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .alpha(if (status == OptionStatus.Dimmed) 0.5f else 1f)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MathText(
            text,
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = FontWeight.Medium,
            textAlign = if (centered) TextAlign.Center else TextAlign.Start,
            isLatex = isLatex,
            modifier = Modifier.weight(1f),
        )
        when (status) {
            OptionStatus.Correct -> Icon(painterResource(R.drawable.ic_check), contentDescription = "Correct", tint = Correct)
            OptionStatus.Wrong -> Icon(painterResource(R.drawable.ic_close), contentDescription = "Wrong", tint = colors.error)
            else -> {}
        }
    }
}

@Composable
private fun Feedback(correct: Boolean, answer: String, isLatex: Boolean) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Icon(
            painterResource(if (correct) R.drawable.ic_check else R.drawable.ic_close),
            contentDescription = null,
            tint = if (correct) Correct else MaterialTheme.colorScheme.error,
        )
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(if (correct) "Correct" else "Not quite", style = MaterialTheme.typography.titleMedium)
            if (!correct) {
                MathText(
                    answer,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    isLatex = isLatex,
                )
            }
        }
    }
}

@Composable
private fun Summary(
    questions: List<TestQuestion>,
    results: Map<String, Boolean>,
    labels: CardLabels,
    onRetakeMissed: (List<Flashcard>) -> Unit,
    onRetakeAll: () -> Unit,
    onDone: () -> Unit,
) {
    val correct = results.values.count { it }
    val fraction = correct.toFloat() / questions.size.coerceAtLeast(1)
    val missed = questions.filter { results[it.id] == false }.map { it.card }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Box(Modifier.padding(top = 12.dp).size(140.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(
                progress = { fraction },
                modifier = Modifier.fillMaxSize(),
                strokeWidth = 12.dp,
                trackColor = MaterialTheme.colorScheme.surfaceContainerHighest,
            )
            Text("${(fraction * 100).toInt()}%", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold)
        }
        Text(
            if (missed.isEmpty()) "Perfect score!" else "$correct of ${questions.size} correct",
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
        )
        if (missed.isNotEmpty()) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "TO REVIEW",
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 1.2.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                missed.forEach { card ->
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(MaterialTheme.colorScheme.surfaceContainer)
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        MathText(
                            card.term,
                            style = MaterialTheme.typography.titleMedium,
                            isLatex = labels.term.isLatexLabel,
                        )
                        MathText(
                            card.definition,
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            isLatex = labels.definition.isLatexLabel,
                        )
                    }
                }
            }
        }
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (missed.isNotEmpty()) {
                Button(onClick = { onRetakeMissed(missed) }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                    Text("Retake missed")
                }
            }
            OutlinedButton(onClick = onRetakeAll, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                Text("Retake all")
            }
            TextButton(onClick = onDone, modifier = Modifier.fillMaxWidth()) { Text("Done") }
        }
    }
}
