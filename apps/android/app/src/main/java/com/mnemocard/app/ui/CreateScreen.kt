package com.mnemocard.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mnemocard.app.Card as Flashcard
import com.mnemocard.app.CreateViewModel
import com.mnemocard.app.R
import kotlinx.coroutines.launch

/** Items above the card editors in the list: details, Generate with AI, and the card count. */
private const val ITEMS_BEFORE_CARDS = 3

/**
 * Builds a deck by hand, like the Create tab in monic-app: a title and description, then cards
 * with a term, definition and mnemonic. Generate with AI adds cards to the draft from a topic.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateScreen(draft: CreateViewModel, onGenerate: () -> Unit, onSaved: () -> Unit) {
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    // The card whose term should take focus once it's on screen.
    var focusCardId by remember { mutableStateOf<String?>(null) }
    var cardMissingTerm by remember { mutableStateOf<Int?>(null) }

    Scaffold(topBar = { TopAppBar(title = { Text("Create") }) }) { padding ->
        LazyColumn(
            Modifier.fillMaxSize().padding(padding).imePadding(),
            state = listState,
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 4.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            item(key = "details") {
                Column {
                    TextField(
                        value = draft.title,
                        onValueChange = { draft.title = it },
                        placeholder = { Text("Deck title") },
                        textStyle = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.ExtraBold),
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Sentences,
                            imeAction = ImeAction.Next,
                        ),
                        colors = plainFieldColors(),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    TextField(
                        value = draft.summary,
                        onValueChange = { draft.summary = it },
                        placeholder = { Text("Description (optional)") },
                        textStyle = MaterialTheme.typography.bodyMedium.copy(
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        ),
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                        colors = plainFieldColors(),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
            item(key = "generate") {
                FilledTonalButton(onClick = onGenerate, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                    Icon(painterResource(R.drawable.ic_sparkles), contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Generate with AI")
                }
            }
            item(key = "count") {
                val count = draft.cards.size
                Text(
                    (if (count == 1) "1 card" else "$count cards").uppercase(),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 1.2.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            itemsIndexed(draft.cards, key = { _, card -> card.id }) { index, card ->
                CardEditor(
                    number = index + 1,
                    card = card,
                    canRemove = draft.cards.size > 1,
                    requestFocus = card.id == focusCardId,
                    onFocused = { focusCardId = null },
                    onChange = { transform -> draft.updateCard(card.id, transform) },
                    onRemove = { draft.removeCard(card.id) },
                )
            }
            item(key = "add") {
                AddCardButton {
                    focusCardId = draft.addCard()
                    scope.launch { listState.animateScrollToItem(ITEMS_BEFORE_CARDS + draft.cards.size - 1) }
                }
            }
            item(key = "save") {
                Button(
                    onClick = {
                        val missing = draft.save()
                        if (missing == null) onSaved() else cardMissingTerm = missing
                    },
                    enabled = draft.canSave,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) {
                    Text("Save deck")
                }
            }
        }
    }

    cardMissingTerm?.let { number ->
        AlertDialog(
            onDismissRequest = { cardMissingTerm = null },
            confirmButton = { TextButton(onClick = { cardMissingTerm = null }) { Text("OK") } },
            title = { Text("Card $number needs a term") },
            text = { Text("Add a term, or clear the card's other fields.") },
        )
    }
}

@Composable
private fun CardEditor(
    number: Int,
    card: Flashcard,
    canRemove: Boolean,
    requestFocus: Boolean,
    onFocused: () -> Unit,
    onChange: ((Flashcard) -> Flashcard) -> Unit,
    onRemove: () -> Unit,
) {
    val termFocus = remember { FocusRequester() }
    LaunchedEffect(requestFocus) {
        if (requestFocus) {
            termFocus.requestFocus()
            onFocused()
        }
    }
    Card(shape = RoundedCornerShape(16.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 4.dp).heightIn(min = 40.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "$number",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.ExtraBold,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f),
            )
            if (canRemove) {
                IconButton(onClick = onRemove) {
                    Icon(painterResource(R.drawable.ic_delete), contentDescription = "Remove card $number")
                }
            }
        }
        TextField(
            value = card.term,
            onValueChange = { value -> onChange { it.copy(term = value) } },
            placeholder = { Text("Term") },
            textStyle = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
            colors = plainFieldColors(),
            modifier = Modifier.fillMaxWidth().focusRequester(termFocus),
        )
        HorizontalDivider(Modifier.padding(horizontal = 16.dp))
        TextField(
            value = card.definition,
            onValueChange = { value -> onChange { it.copy(definition = value) } },
            placeholder = { Text("Definition") },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            colors = plainFieldColors(),
            modifier = Modifier.fillMaxWidth(),
        )
        HorizontalDivider(Modifier.padding(horizontal = 16.dp))
        TextField(
            value = card.mnemonic,
            onValueChange = { value -> onChange { it.copy(mnemonic = value) } },
            placeholder = { Text("Mnemonic (optional)") },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            colors = plainFieldColors(),
            modifier = Modifier.fillMaxWidth().padding(bottom = 4.dp),
        )
    }
}

@Composable
private fun AddCardButton(onClick: () -> Unit) {
    val color = MaterialTheme.colorScheme.primary
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clip(RoundedCornerShape(16.dp))
            .drawBehind {
                drawRoundRect(
                    color = color.copy(alpha = 0.5f),
                    cornerRadius = CornerRadius(16.dp.toPx()),
                    style = Stroke(
                        width = 1.5.dp.toPx(),
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx())),
                    ),
                )
            }
            .clickable(onClickLabel = "Add card", onClick = onClick),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(painterResource(R.drawable.ic_add), contentDescription = null, tint = color, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text("Add card", color = color, style = MaterialTheme.typography.titleSmall)
    }
}

/** A text field without a filled background or underline, for writing inline. */
@Composable
private fun plainFieldColors() = TextFieldDefaults.colors(
    focusedContainerColor = Color.Transparent,
    unfocusedContainerColor = Color.Transparent,
    disabledContainerColor = Color.Transparent,
    focusedIndicatorColor = Color.Transparent,
    unfocusedIndicatorColor = Color.Transparent,
    disabledIndicatorColor = Color.Transparent,
)
