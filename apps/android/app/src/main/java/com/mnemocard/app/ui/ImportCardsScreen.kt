package com.mnemocard.app.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.mnemocard.app.Card
import com.mnemocard.app.CardImport
import com.mnemocard.app.DeckStore
import com.mnemocard.app.R

/** How many parsed cards the preview shows before "+N more". */
private const val PREVIEW_COUNT = 5

/**
 * Imports cards from pasted spreadsheet rows or a CSV / TSV / text file, previews them, then
 * hands them to the deck editor through `onImport`. `room` is how many more cards fit in the deck.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ImportCardsScreen(room: Int, onClose: () -> Unit, onImport: (List<Card>) -> Unit) {
    val context = LocalContext.current
    var text by remember { mutableStateOf("") }
    var hasHeader by remember { mutableStateOf(false) }
    var fileError by remember { mutableStateOf<String?>(null) }

    val parsed = remember(text, hasHeader) { CardImport.cards(CardImport.parse(text, hasHeader)) }
    val tooMany = parsed.cards.size > room

    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        fileError = null
        runCatching { CardImport.readFile(context, uri) }
            .onSuccess { text = it }
            .onFailure { fileError = it.message ?: "Couldn't read that file." }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Import cards") },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(painterResource(R.drawable.ic_arrow_back), contentDescription = "Back")
                    }
                },
                actions = {
                    TextButton(
                        onClick = { onImport(parsed.cards) },
                        enabled = parsed.cards.isNotEmpty() && !tooMany,
                    ) {
                        Text(if (parsed.cards.isEmpty()) "Import" else "Import ${parsed.cards.size}")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                "Paste rows from a spreadsheet, or choose a CSV, TSV or text file. Each row becomes a card: " +
                    "term, definition, then an optional mnemonic, separated by tabs, commas or semicolons.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedButton(
                onClick = {
                    filePicker.launch(
                        arrayOf(
                            "text/*",
                            "text/csv",
                            "text/comma-separated-values",
                            "text/tab-separated-values",
                            "application/csv",
                        ),
                    )
                },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("Choose file")
            }
            fileError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
            OutlinedTextField(
                value = text,
                onValueChange = {
                    text = it
                    fileError = null
                },
                placeholder = { Text("perro, dog, mnemonic") },
                textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false),
                minLines = 5,
                maxLines = 12,
                modifier = Modifier.fillMaxWidth(),
            )
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("First row is a header", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                Switch(checked = hasHeader, onCheckedChange = { hasHeader = it })
            }

            if (parsed.cards.isNotEmpty() || parsed.skipped > 0) {
                HorizontalDivider()
                Text(
                    "PREVIEW",
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.ExtraBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                parsed.cards.take(PREVIEW_COUNT).forEach { card ->
                    Column(Modifier.padding(vertical = 4.dp)) {
                        Text(card.term, fontWeight = FontWeight.SemiBold)
                        if (card.definition.isNotEmpty()) Text(card.definition)
                        if (card.mnemonic.isNotEmpty()) {
                            Text(
                                card.mnemonic,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
                val more = parsed.cards.size - PREVIEW_COUNT
                if (more > 0) {
                    Text(
                        if (more == 1) "+1 more card" else "+$more more cards",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (parsed.skipped > 0) {
                    Text(
                        if (parsed.skipped == 1) {
                            "1 row has no term and will be skipped."
                        } else {
                            "${parsed.skipped} rows have no term and will be skipped."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (tooMany) {
                    Text(
                        "The deck has room for $room more cards (limit ${DeckStore.MAX_CARDS_PER_DECK}). Remove some rows to import.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
        }
    }
}
