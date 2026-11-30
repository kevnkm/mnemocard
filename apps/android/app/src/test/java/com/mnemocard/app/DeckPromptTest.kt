package com.mnemocard.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Library placement matches `normalizeGeneratedDeck` in packages/ai/src/prompts.ts. */
class DeckPromptTest {
    private fun deck(category: String, subject: String) = DeckPrompt.parse(
        """{"title":"T","category":"$category","subject":"$subject","cards":[{"content":["tempo","speed","metronome"]}]}""",
        topic = "music",
    )

    @Test
    fun matchesLooselyWrittenSubjectsToLibraryIds() {
        assertEquals("other" to "music-theory", DeckPrompt.placeInLibrary("other", "Music Theory"))
        assertEquals("science" to "computer-science", DeckPrompt.placeInLibrary("science", "computer_science"))
        assertEquals("other" to "music-theory", DeckPrompt.placeInLibrary("Other", "Other > Music Theory"))
    }

    @Test
    fun takesASubjectWrittenInTheCategoryField() {
        assertEquals("other" to "music-theory", DeckPrompt.placeInLibrary("music theory", "general"))
    }

    @Test
    fun usesTheSubjectsOwnCategory() {
        assertEquals("math" to "statistics", DeckPrompt.placeInLibrary("science", "statistics"))
    }

    @Test
    fun keepsAKnownCategoryWhenNoSubjectFits() {
        assertEquals("humanities" to "", DeckPrompt.placeInLibrary("Humanities", "geography"))
        assertEquals("languages" to "", DeckPrompt.placeInLibrary("languages", "other"))
        assertEquals("languages" to "japanese", DeckPrompt.placeInLibrary("japanese", "other"))
        assertNull(DeckPrompt.placeInLibrary("music", "jazz"))
        assertEquals("other" to "other", DeckPrompt.placeInLibrary("Other", "geography"))
    }

    @Test
    fun parseFilesTheDeckInTheLibrary() {
        val parsed = deck("music theory", "")
        assertEquals("other", parsed.category)
        assertEquals("music-theory", parsed.subject)
        val unknown = deck("music", "jazz")
        assertEquals("other", unknown.category)
        assertEquals("other", unknown.subject)
    }

    @Test
    fun promptListsTheLibraryAndKeepsColumnsApart() {
        val prompt = DeckPrompt.generate("music theory", 5)
        assertTrue(prompt.contains("- other: music-theory, cooking, business, trivia, other"))
        assertTrue(prompt.contains("Pick the most specific \"category\" and \"subject\""))
        assertTrue(prompt.contains("Use \"other\" / \"other\" only when nothing in the library fits."))
        assertTrue(prompt.contains("no brackets"))
        assertFalse(prompt.contains("\"subject\": \"general\""))
    }

    @Test
    fun blankNoticeNamesEmptySides() {
        val cards = listOf(
            Card(term = "tempo", definition = "speed", mnemonic = ""),
            Card(term = "pitch", definition = "height", mnemonic = "siren"),
        )
        assertEquals("Left blank: Mnemonic (1 of 2 cards).", DeckPrompt.blankNotice(cards))
        assertEquals("Left blank: Mnemonic.", DeckPrompt.blankNotice(cards.map { it.copy(mnemonic = "") }))
        assertNull(DeckPrompt.blankNotice(cards.map { it.copy(mnemonic = "m") }))
    }
}
