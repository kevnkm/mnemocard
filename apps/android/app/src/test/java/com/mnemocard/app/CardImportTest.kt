package com.mnemocard.app

import org.junit.Assert.assertEquals
import org.junit.Test

/** Parsing matches `parseImportText` in packages/core/src/import-cards.ts. */
class CardImportTest {
    @Test
    fun splitsRowsAndCells() {
        assertEquals(listOf(listOf("a", "b"), listOf("c", "d")), CardImport.parseDelimited("a,b\nc,d", ','))
    }

    @Test
    fun keepsDelimitersQuotesAndNewlinesInsideQuotedCells() {
        assertEquals(
            listOf(listOf("a, b", "say \"hi\""), listOf("line 1\nline 2", "x")),
            CardImport.parseDelimited("\"a, b\",\"say \"\"hi\"\"\"\n\"line 1\nline 2\",x", ','),
        )
    }

    @Test
    fun keepsQuotesInsideUnquotedTextAndQuotesACellAfterLeadingSpaces() {
        assertEquals(
            listOf(listOf("5'11\"", "sounds like \"pear-oh\""), listOf("a", " b, c")),
            CardImport.parseDelimited("5'11\",sounds like \"pear-oh\"\na, \"b, c\"", ','),
        )
    }

    @Test
    fun handlesCrlfBomAndBlankRows() {
        assertEquals(
            listOf(listOf("a", "b"), listOf("c", "d")),
            CardImport.parseDelimited("\uFEFFa\tb\r\n\r\nc\td\r\n", '\t'),
        )
    }

    @Test
    fun detectsTheDelimiter() {
        assertEquals('\t', CardImport.detectDelimiter("a\tb, c"))
        assertEquals(';', CardImport.detectDelimiter("a;b;c, d"))
        assertEquals(',', CardImport.detectDelimiter("a,b;c"))
        assertEquals(',', CardImport.detectDelimiter("single"))
        assertEquals(';', CardImport.detectDelimiter("\n\na;b\nc,d,e"))
    }

    @Test
    fun trimsCellsAndDropsBlankRowsAndTrailingEmptyCells() {
        assertEquals(
            listOf(listOf("hola", "hello"), listOf("adiós", "goodbye")),
            CardImport.parse("  hola , hello ,\n , \nadiós,goodbye", skipHeader = false),
        )
    }

    @Test
    fun skipsTheHeaderAndCapsColumns() {
        assertEquals(listOf(listOf("perro", "dog")), CardImport.parse("term\tdefinition\nperro\tdog", skipHeader = true))
        assertEquals(listOf(listOf("1", "2", "3")), CardImport.parse("1,2,3,4", skipHeader = false))
    }

    @Test
    fun skipsRowsWithoutATerm() {
        val result = CardImport.cards(CardImport.parse("a,b,c\n,def\nx", skipHeader = false))
        assertEquals(
            listOf(Triple("a", "b", "c"), Triple("x", "", "")),
            result.cards.map { Triple(it.term, it.definition, it.mnemonic) },
        )
        assertEquals(1, result.skipped)
    }
}
