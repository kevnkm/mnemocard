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

    val canSave: Boolean get() = title.isNotBlank() && cards.any { it.term.isNotBlank() }

    /** Adds an empty card and returns its id. */
    fun addCard(): String = blankCard().also { cards += it }.id

    fun removeCard(id: String) {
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

private fun Card.isBlank() = term.isBlank() && definition.isBlank() && mnemonic.isBlank()

private fun Card.trimmed() =
    copy(term = term.trim(), definition = definition.trim(), mnemonic = mnemonic.trim())
