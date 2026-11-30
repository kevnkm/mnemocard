package com.mnemocard.app

import java.time.Instant
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

enum class CardFaceKind { TEXT, IMAGE, AUDIO }

data class Card(
    val id: String = UUID.randomUUID().toString(),
    val term: String,
    val definition: String,
    val mnemonic: String,
    val imageUrl: String? = null,
    val audioUrl: String? = null,
) {
    /** The sides a card steps through: term, optional image/audio, then definition and notes. */
    fun faces(labels: CardLabels, langs: CardLanguages? = null): List<CardFace> = buildList {
        if (term.isNotEmpty()) add(CardFace(labels.term, term, langs?.term, CardFaceKind.TEXT))
        if (!imageUrl.isNullOrEmpty()) add(CardFace("Image", imageUrl, null, CardFaceKind.IMAGE))
        if (!audioUrl.isNullOrEmpty()) add(CardFace("Audio", audioUrl, null, CardFaceKind.AUDIO))
        if (definition.isNotEmpty()) add(CardFace(labels.definition, definition, langs?.definition, CardFaceKind.TEXT))
        if (mnemonic.isNotEmpty()) add(CardFace(labels.notes, mnemonic, langs?.notes, CardFaceKind.TEXT))
    }
}

class CardFace(
    val label: String,
    val text: String,
    val lang: String? = null,
    val kind: CardFaceKind = CardFaceKind.TEXT,
)

/** What a deck calls each side of its cards, from its field labels. */
data class CardLabels(
    val term: String = "Term",
    val definition: String = "Definition",
    val notes: String = "Mnemonics",
)

/** Optional BCP-47 language hints per card side, from Firestore `fieldConfigs`. */
data class CardLanguages(
    val term: String? = null,
    val definition: String? = null,
    val notes: String? = null,
)

/**
 * Whether this field label marks a field holding one LaTeX expression, like
 * `toFieldLabelId(label) === 'latex'` in the web app.
 */
val String.isLatexLabel: Boolean get() = lowercase() == "latex"

/** The Firebase user behind the decks. Anonymous until a sign-in provider is linked. */
data class Account(
    val uid: String,
    val displayName: String?,
    val email: String?,
    val isAnonymous: Boolean,
)

data class Deck(
    val id: String = UUID.randomUUID().toString(),
    val title: String,
    val summary: String,
    val cards: List<Card>,
    /** The library category id (`LIBRARY_CATEGORIES` in packages/core); null means "other". */
    val category: String? = null,
    /** One of the category's subject ids; null or "" when none fits. */
    val subject: String? = null,
    /** ISO 8601 strings, matching the web app's StudyDeck. */
    val createdAt: String = Instant.now().toString(),
    val updatedAt: String = createdAt,
    /** Set for decks read from Firestore; generated decks use the default labels. */
    val labels: CardLabels? = null,
    /** Optional per-side language hints read from Firestore `fieldConfigs`. */
    val langs: CardLanguages? = null,
    /** The deck's emoji, for decks read from Firestore. */
    val icon: String? = null,
    /** Whether MnemoCard publishes the deck, for decks read from Firestore. */
    val isOfficial: Boolean = false,
)

// Local file format.

internal fun Deck.toJson(): JSONObject = JSONObject()
    .put("id", id)
    .put("title", title)
    .put("summary", summary)
    .put("category", category)
    .put("subject", subject)
    .put("createdAt", createdAt)
    .put("updatedAt", updatedAt)
    .put(
        "cards",
        JSONArray(cards.map {
            JSONObject()
                .put("id", it.id)
                .put("term", it.term)
                .put("definition", it.definition)
                .put("mnemonic", it.mnemonic)
                .put("imageUrl", it.imageUrl)
                .put("audioUrl", it.audioUrl)
        }),
    )

internal fun JSONObject.toDeck(): Deck {
    val cards = getJSONArray("cards")
    val createdAt = optString("createdAt").ifEmpty { Instant.now().toString() }
    return Deck(
        id = getString("id"),
        title = getString("title"),
        summary = optString("summary"),
        category = optString("category").ifEmpty { null },
        subject = optString("subject").ifEmpty { null },
        createdAt = createdAt,
        updatedAt = optString("updatedAt").ifEmpty { createdAt },
        cards = (0 until cards.length()).map { i ->
            val card = cards.getJSONObject(i)
            Card(
                id = card.getString("id"),
                term = card.getString("term"),
                definition = card.optString("definition"),
                mnemonic = card.optString("mnemonic"),
                imageUrl = card.optString("imageUrl").ifEmpty { null },
                audioUrl = card.optString("audioUrl").ifEmpty { null },
            )
        },
    )
}

// Firestore format: the StudyDeck shape from packages/core/src/types.ts,
// with cards as [term, definition, mnemonic] plus optional image/audio columns.

internal fun Deck.toFirestore(): Map<String, Any?> {
    val hasImage = cards.any { !it.imageUrl.isNullOrEmpty() }
    val hasAudio = cards.any { !it.audioUrl.isNullOrEmpty() }
    val fieldConfigs = buildList {
        add(mapOf("label" to "term", "type" to "text", "lang" to "en", "role" to "subject"))
        add(mapOf("label" to "definition", "type" to "text", "lang" to "en", "role" to "target"))
        add(mapOf("label" to "mnemonics", "type" to "text", "lang" to "en", "role" to "none"))
        if (hasImage) add(mapOf("label" to "image", "type" to "image", "lang" to "en", "role" to "none"))
        if (hasAudio) add(mapOf("label" to "audio", "type" to "audio", "lang" to "en", "role" to "none"))
    }
    return mapOf(
        "title" to title,
        "description" to summary,
        "icon" to "🧠",
        "color" to "#FF7060",
        "category" to (category ?: "other"),
        "subject" to (subject ?: ""),
        "tags" to listOf(category ?: "other"),
        "fieldConfigs" to fieldConfigs,
        "cards" to cards.mapIndexed { index, card ->
            val content = buildList {
                add(card.term)
                add(card.definition)
                add(card.mnemonic)
                if (hasImage) add(card.imageUrl ?: "")
                if (hasAudio) add(card.audioUrl ?: "")
            }
            mapOf(
                "id" to card.id,
                "deckId" to id,
                "content" to content,
                "orderIndex" to index,
                "mnemonic" to null,
                "createdAt" to createdAt,
                "updatedAt" to updatedAt,
            )
        },
        "isOfficial" to false,
        "inMyDecks" to true,
        "createdAt" to createdAt,
        "updatedAt" to updatedAt,
    )
}

internal fun firestoreToDeck(id: String, data: Map<String, Any?>): Deck? {
    val title = data["title"] as? String ?: return null
    val rawCards = data["cards"] as? List<*> ?: return null
    val createdAt = data["createdAt"] as? String ?: Instant.now().toString()
    val layout = FieldLayout((data["fieldConfigs"] as? List<*>).orEmpty().map { it as? Map<*, *> })
    return Deck(
        id = id,
        title = title,
        summary = data["description"] as? String ?: "",
        category = data["category"] as? String,
        subject = data["subject"] as? String,
        createdAt = createdAt,
        updatedAt = data["updatedAt"] as? String ?: createdAt,
        labels = layout.labels,
        langs = layout.langs,
        icon = (data["icon"] as? String)?.ifEmpty { null },
        isOfficial = data["isOfficial"] as? Boolean ?: false,
        cards = rawCards.mapNotNull { raw ->
            val card = raw as? Map<*, *> ?: return@mapNotNull null
            val content = (card["content"] as? List<*>)?.map { it as? String ?: "" }.orEmpty()
            val faces = layout.faces(content) ?: return@mapNotNull null
            Card(
                id = card["id"] as? String ?: UUID.randomUUID().toString(),
                term = faces.term,
                definition = faces.definition,
                mnemonic = faces.notes,
                imageUrl = faces.imageUrl,
                audioUrl = faces.audioUrl,
            )
        },
    )
}

/**
 * Which of a deck's fields hold each card's term (the `subject` field), definition (the
 * `target` field), notes (other text fields), and optional image/audio URLs, like
 * `buildSkimFaces` in packages/core/src/skim.ts.
 */
private class FieldLayout(private val fields: List<Map<*, *>?>) {
    private val subject: Int
    private val target: Int

    init {
        val roles = List(maxOf(fields.size, 2)) { i ->
            fields.getOrNull(i)?.get("role") as? String
                ?: when (i) { 0 -> "subject"; 1 -> "target"; else -> "none" }
        }
        subject = roles.indexOf("subject").coerceAtLeast(0)
        target = roles.indices.firstOrNull { it != subject && roles[it] == "target" }
            ?: if (subject == 0) 1 else 0
    }

    val labels: CardLabels
        get() {
            val notes = fields.indices
                .filter { it != subject && it != target && isText(it) }
                .mapNotNull(::label)
            val defaults = CardLabels()
            return CardLabels(
                term = label(subject) ?: defaults.term,
                definition = label(target) ?: defaults.definition,
                notes = if (notes.isEmpty()) defaults.notes else notes.joinToString(" · "),
            )
        }

    fun faces(content: List<String>): CardFaces? {
        val count = maxOf(fields.size, content.size, 2)
        val text = List(count) { i ->
            if (isText(i)) content.getOrElse(i) { "" }.trim() else ""
        }
        val imageUrl = (0 until count).firstNotNullOfOrNull { i ->
            if (fieldType(i) == "image") content.getOrElse(i) { "" }.trim().ifEmpty { null } else null
        }
        val audioUrl = (0 until count).firstNotNullOfOrNull { i ->
            if (fieldType(i) == "audio") content.getOrElse(i) { "" }.trim().ifEmpty { null } else null
        }
        var term = text[subject]
        var definition = text[target]
        if (term.isEmpty()) {
            term = definition
            definition = ""
        }
        if (term.isEmpty() && imageUrl == null && audioUrl == null) return null
        val notes = text.indices
            .filter { it != subject && it != target && text[it].isNotEmpty() }
            .joinToString("\n") { text[it] }
        return CardFaces(term, definition, notes, imageUrl, audioUrl)
    }

    val langs: CardLanguages
        get() {
            val notesLang = fields.indices
                .firstOrNull { it != subject && it != target && isText(it) }
                ?.let(::lang)
            return CardLanguages(
                term = lang(subject),
                definition = lang(target),
                notes = notesLang,
            )
        }

    private fun fieldType(i: Int): String =
        if (i >= fields.size) "text" else (fields[i]?.get("type") as? String ?: "text")

    private fun isText(i: Int): Boolean = fieldType(i) == "text"

    private fun label(i: Int): String? =
        (fields.getOrNull(i)?.get("label") as? String)?.takeIf { it.isNotEmpty() }

    private fun lang(i: Int): String? =
        (fields.getOrNull(i)?.get("lang") as? String)?.takeIf { it.isNotEmpty() }
}

private class CardFaces(
    val term: String,
    val definition: String,
    val notes: String,
    val imageUrl: String?,
    val audioUrl: String?,
)
