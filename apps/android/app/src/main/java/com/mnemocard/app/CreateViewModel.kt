package com.mnemocard.app

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel

/** The deck being written on the Create tab. Kept here so it survives tab switches. */
class CreateViewModel : ViewModel() {
    var title by mutableStateOf("")
    var summary by mutableStateOf("")
    /** Where the deck is filed in the library, picked by AI generation. */
    private var category: String? = null
    private var subject: String? = null
    val cards = mutableStateListOf(blankCard(), blankCard())
    private val busyCards = mutableStateListOf<String>()

    val canSave: Boolean
        get() = busyCards.isEmpty() &&
            DeckStore.decks.value.size < DeckStore.MAX_DECKS &&
            cards.count { !it.isBlank() } <= DeckStore.MAX_CARDS_PER_DECK &&
            title.isNotBlank() &&
            cards.any { it.term.isNotBlank() }

    fun setCardBusy(id: String, busy: Boolean) {
        if (busy) {
            if (id !in busyCards) busyCards += id
        } else {
            busyCards.remove(id)
        }
    }

    /** Adds an empty card and returns its id. */
    fun addCard(): String = blankCard().also { cards += it }.id

    fun removeCard(id: String) {
        busyCards.remove(id)
        cards.removeAll { it.id == id }
    }

    fun updateCard(id: String, transform: (Card) -> Card) {
        val index = cards.indexOfFirst { it.id == id }
        if (index >= 0) cards[index] = transform(cards[index])
    }

    /**
     * Adds generated cards after the ones already written, dropping blank cards, and uses the
     * generated title, description and library subject where the draft has none.
     */
    fun addGenerated(deck: Deck) {
        if (title.isBlank()) title = deck.title
        if (summary.isBlank()) summary = deck.summary
        if (subject.isNullOrEmpty() && deck.category != null) {
            category = deck.category
            subject = deck.subject
        }
        val written = cards.filterNot { it.isBlank() }
        cards.clear()
        cards += written + deck.cards
    }

    /** How many more cards fit in the deck. */
    val room: Int
        get() = DeckStore.MAX_CARDS_PER_DECK - cards.count { !it.isBlank() }

    /** Adds imported cards after the ones already written, dropping blank cards. */
    fun addImported(imported: List<Card>) {
        val written = cards.filterNot { it.isBlank() }
        cards.clear()
        cards += written + imported
    }

    /**
     * Saves the draft as a deck and starts a new one. Returns null when saved, or the number of
     * a card that has a definition or mnemonic but no term.
     */
    fun save(): Int? {
        val written = cards.map { it.trimmed() }.filterNot { it.isBlank() }
        written.firstOrNull { it.term.isEmpty() }?.let { card ->
            return cards.indexOfFirst { it.id == card.id } + 1
        }
        DeckStore.add(
            Deck(
                title = title.trim(),
                summary = summary.trim(),
                cards = written,
                category = category,
                subject = subject,
            ),
        )
        title = ""
        summary = ""
        category = null
        subject = null
        cards.clear()
        cards += listOf(blankCard(), blankCard())
        return null
    }
}

private fun blankCard() = Card(term = "", definition = "", mnemonic = "")

private fun Card.isBlank() =
    term.isBlank() && definition.isBlank() && mnemonic.isBlank() && imageUrl.isNullOrBlank() && audioUrl.isNullOrBlank()

private fun Card.trimmed() = copy(
    term = term.trim(),
    definition = definition.trim(),
    mnemonic = mnemonic.trim(),
    imageUrl = imageUrl?.trim()?.ifEmpty { null },
    audioUrl = audioUrl?.trim()?.ifEmpty { null },
)
