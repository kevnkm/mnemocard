package com.mnemocard.app.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.mnemocard.app.Card as Flashcard
import com.mnemocard.app.CreateViewModel
import com.mnemocard.app.DeckStore
import com.mnemocard.app.MediaStorage
import com.mnemocard.app.R
import com.mnemocard.app.RemoteImage
import com.mnemocard.app.VoiceRecorder
import com.mnemocard.app.rememberCardSpeaker
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Items above the card editors in the list: details, Generate with AI and Import, and the card count. */
private const val ITEMS_BEFORE_CARDS = 3

/**
 * Builds a deck by hand: a title and description, then cards
 * with a term, definition and mnemonic. Generate with AI adds cards to the draft from a topic,
 * and Import adds them from pasted spreadsheet rows or a CSV / TSV / text file.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateScreen(draft: CreateViewModel, onGenerate: () -> Unit, onImport: () -> Unit, onSaved: () -> Unit) {
    val existingDecks by DeckStore.decks.collectAsState()
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    // The card whose term should take focus once it's on screen.
    var focusCardId by remember { mutableStateOf<String?>(null) }
    var cardMissingTerm by remember { mutableStateOf<Int?>(null) }

    Scaffold(topBar = { TopAppBar(title = { Text("Create") }) }) { padding ->
        if (existingDecks.size >= DeckStore.MAX_DECKS) {
            Column(
                Modifier.fillMaxSize().padding(padding).padding(32.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    "Deck limit reached (${DeckStore.MAX_DECKS} decks)",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    "You can have up to ${DeckStore.MAX_DECKS} decks at a time. Delete an existing deck in Library to create a new one.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            return@Scaffold
        }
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
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    FilledTonalButton(onClick = onGenerate, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
                        Text("Generate with AI")
                    }
                    FilledTonalButton(onClick = onImport, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
                        Text("Import")
                    }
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
                    onBusyChange = { busy -> draft.setCardBusy(card.id, busy) },
                    onChange = { transform -> draft.updateCard(card.id, transform) },
                    onRemove = { draft.removeCard(card.id) },
                )
            }
            if (draft.cards.size < DeckStore.MAX_CARDS_PER_DECK) {
                item(key = "add") {
                    AddCardButton {
                        focusCardId = draft.addCard()
                        scope.launch { listState.animateScrollToItem(ITEMS_BEFORE_CARDS + draft.cards.size - 1) }
                    }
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
    onBusyChange: (Boolean) -> Unit,
    onChange: ((Flashcard) -> Flashcard) -> Unit,
    onRemove: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val speaker = rememberCardSpeaker()
    val recorder = remember(context) { VoiceRecorder(context) }
    val sessionUploaded = remember(card.id) { mutableSetOf<String>() }

    var uploadingImage by remember(card.id) { mutableStateOf(false) }
    var uploadingAudio by remember(card.id) { mutableStateOf(false) }
    var recording by remember(card.id) { mutableStateOf(false) }
    var recordSec by remember(card.id) { mutableIntStateOf(0) }
    var audioMenuOpen by remember(card.id) { mutableStateOf(false) }
    var mediaError by remember(card.id) { mutableStateOf<String?>(null) }

    val isBusy = uploadingImage || uploadingAudio || recording
    LaunchedEffect(isBusy) { onBusyChange(isBusy) }
    LaunchedEffect(recording) {
        if (!recording) return@LaunchedEffect
        recordSec = 0
        while (recording) {
            delay(1000)
            recordSec += 1
        }
    }
    DisposableEffect(card.id) {
        onDispose {
            recorder.stop(discard = true)
            onBusyChange(false)
        }
    }

    fun startRecording() {
        mediaError = null
        speaker.stop()
        runCatching {
            recorder.start()
            recording = true
        }.onFailure { err ->
            mediaError = err.message ?: "Couldn't start recording."
        }
    }

    fun stopAndUploadRecording() {
        recording = false
        val file = recorder.stop(discard = false) ?: return
        scope.launch {
            mediaError = null
            uploadingAudio = true
            try {
                val url = MediaStorage.uploadAudioFile(context, file)
                val old = card.audioUrl
                if (old != null && old != url && sessionUploaded.remove(old)) {
                    scope.launch { MediaStorage.deleteIfOwned(context, old) }
                }
                sessionUploaded.add(url)
                onChange { it.copy(audioUrl = url) }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                mediaError = e.message ?: "Upload failed."
            } finally {
                uploadingAudio = false
                file.delete()
            }
        }
    }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            mediaError = null
            uploadingImage = true
            try {
                val url = MediaStorage.uploadImage(context, uri)
                val old = card.imageUrl
                if (old != null && old != url && sessionUploaded.remove(old)) {
                    scope.launch { MediaStorage.deleteIfOwned(context, old) }
                }
                sessionUploaded.add(url)
                onChange { it.copy(imageUrl = url) }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                mediaError = e.message ?: "Upload failed."
            } finally {
                uploadingImage = false
            }
        }
    }

    val audioPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            mediaError = null
            uploadingAudio = true
            try {
                val url = MediaStorage.uploadAudio(context, uri)
                val old = card.audioUrl
                if (old != null && old != url && sessionUploaded.remove(old)) {
                    scope.launch { MediaStorage.deleteIfOwned(context, old) }
                }
                sessionUploaded.add(url)
                onChange { it.copy(audioUrl = url) }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                mediaError = e.message ?: "Upload failed."
            } finally {
                uploadingAudio = false
            }
        }
    }

    val micPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) startRecording() else mediaError = "Microphone access was denied."
    }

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
            modifier = Modifier.fillMaxWidth(),
        )
        HorizontalDivider(Modifier.padding(horizontal = 16.dp))
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // Image chip
                val imageUrl = card.imageUrl
                if (uploadingImage) {
                    MediaPill {
                        CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp)
                        Text("Uploading…", style = MaterialTheme.typography.labelMedium)
                    }
                } else if (!imageUrl.isNullOrEmpty()) {
                    MediaPill {
                        RemoteImage(
                            url = imageUrl,
                            contentDescription = "Card image",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(width = 36.dp, height = 26.dp)
                                .clip(RoundedCornerShape(6.dp))
                                .clickable {
                                    imagePicker.launch(
                                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                                    )
                                },
                        )
                        Icon(
                            painterResource(R.drawable.ic_close),
                            contentDescription = "Remove image",
                            modifier = Modifier
                                .size(18.dp)
                                .clickable {
                                    if (sessionUploaded.remove(imageUrl)) {
                                        scope.launch { MediaStorage.deleteIfOwned(context, imageUrl) }
                                    }
                                    onChange { it.copy(imageUrl = null) }
                                },
                        )
                    }
                } else {
                    MediaPill(
                        onClick = {
                            imagePicker.launch(
                                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                            )
                        },
                    ) {
                        Icon(painterResource(R.drawable.ic_add), contentDescription = null, modifier = Modifier.size(16.dp))
                        Text("Image", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                    }
                }

                // Audio chip
                val audioUrl = card.audioUrl
                if (uploadingAudio) {
                    MediaPill {
                        CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp)
                        Text("Uploading…", style = MaterialTheme.typography.labelMedium)
                    }
                } else if (recording) {
                    MediaPill(
                        containerColor = MaterialTheme.colorScheme.errorContainer,
                        onClick = ::stopAndUploadRecording,
                    ) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(MaterialTheme.colorScheme.error))
                        Text(
                            "%d:%02d · Stop".format(recordSec / 60, recordSec % 60),
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onErrorContainer,
                        )
                    }
                } else if (!audioUrl.isNullOrEmpty()) {
                    val isPlaying = speaker.speakingText == audioUrl
                    MediaPill(containerColor = MaterialTheme.colorScheme.primaryContainer) {
                        Row(
                            Modifier.clickable { speaker.playAudio(audioUrl, toggle = true) },
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                painterResource(if (isPlaying) R.drawable.ic_volume_up else R.drawable.ic_play),
                                contentDescription = if (isPlaying) "Stop audio" else "Play audio",
                                tint = MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                if (isPlaying) "Stop" else "Audio",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.onPrimaryContainer,
                            )
                        }
                        Icon(
                            painterResource(R.drawable.ic_close),
                            contentDescription = "Remove audio",
                            tint = MaterialTheme.colorScheme.onPrimaryContainer,
                            modifier = Modifier
                                .size(18.dp)
                                .clickable {
                                    speaker.stop()
                                    if (sessionUploaded.remove(audioUrl)) {
                                        scope.launch { MediaStorage.deleteIfOwned(context, audioUrl) }
                                    }
                                    onChange { it.copy(audioUrl = null) }
                                },
                        )
                    }
                } else {
                    Box {
                        MediaPill(onClick = { audioMenuOpen = true }) {
                            Icon(painterResource(R.drawable.ic_volume_up), contentDescription = null, modifier = Modifier.size(16.dp))
                            Text("Audio", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                        }
                        DropdownMenu(expanded = audioMenuOpen, onDismissRequest = { audioMenuOpen = false }) {
                            DropdownMenuItem(
                                text = { Text("Record audio") },
                                onClick = {
                                    audioMenuOpen = false
                                    val granted = ContextCompat.checkSelfPermission(
                                        context, Manifest.permission.RECORD_AUDIO,
                                    ) == PackageManager.PERMISSION_GRANTED
                                    if (granted) startRecording() else micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                },
                            )
                            DropdownMenuItem(
                                text = { Text("Choose audio file") },
                                onClick = {
                                    audioMenuOpen = false
                                    audioPicker.launch("audio/*")
                                },
                            )
                        }
                    }
                }
            }
            mediaError?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
            }
        }
    }
}

@Composable
private fun MediaPill(
    containerColor: Color = MaterialTheme.colorScheme.surfaceContainerHighest,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val base = Modifier
        .clip(CircleShape)
        .background(containerColor)
        .let { if (onClick != null) it.clickable(onClick = onClick) else it }
        .padding(horizontal = 12.dp, vertical = 6.dp)
    Row(
        base,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        content()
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
