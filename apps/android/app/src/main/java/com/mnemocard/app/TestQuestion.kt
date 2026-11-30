package com.mnemocard.app

import java.text.Normalizer
import java.util.UUID
import kotlin.random.Random

/**
 * A question asking for a card's definition. Built like `generateTest` in
 * packages/core/src/test.ts, without its matching questions.
 */
class TestQuestion(val card: Card, val kind: Kind) {
    val id: String = UUID.randomUUID().toString()

    sealed interface Kind {
        class MultipleChoice(val options: List<String>, val answer: Int) : Kind
        class TrueFalse(val shown: String, val isMatch: Boolean) : Kind
        data object Written : Kind
    }

    companion object {
        /** Cards a test can ask about: those with both a term and a definition. */
        fun testable(cards: List<Card>): List<Card> =
            cards.filter { it.term.isNotEmpty() && it.definition.isNotEmpty() }

        /** Up to [count] questions, one per card, taking turns between the three kinds. */
        fun make(cards: List<Card>, count: Int = 10): List<TestQuestion> {
            val pool = testable(cards)
            return pool.shuffled().take(count).mapIndexed { turn, card ->
                // Other answers, for wrong options. Cards with the same answer would be right too.
                val others = pool.filter {
                    it.id != card.id && Answer.normalize(it.definition) != Answer.normalize(card.definition)
                }
                val kind = when {
                    turn % 3 == 0 && others.isNotEmpty() -> {
                        val options = (listOf(card.definition) + others.shuffled().take(3).map { it.definition }).shuffled()
                        Kind.MultipleChoice(options, options.indexOf(card.definition))
                    }
                    turn % 3 == 1 -> {
                        val decoy = if (Random.nextBoolean()) others.randomOrNull() else null
                        if (decoy != null) Kind.TrueFalse(decoy.definition, isMatch = false)
                        else Kind.TrueFalse(card.definition, isMatch = true)
                    }
                    else -> Kind.Written
                }
                TestQuestion(card, kind)
            }
        }
    }
}

/**
 * Checks typed answers like `isWrittenAnswerCorrect` in packages/core/src/test.ts: case, accents,
 * punctuation and a leading article don't matter, small typos are forgiven, and any of several
 * answers separated by "/", "," or ";" counts.
 */
object Answer {
    private val articles = setOf("a", "an", "the")
    private val marks = Regex("\\p{M}")
    private val punctuation = Regex("[^\\p{L}\\p{N}\\s]")
    private val spaces = Regex("\\s+")
    private val separators = Regex("[/,;]")

    fun isCorrect(input: String, expected: String): Boolean {
        val guess = normalize(input)
        if (guess.isEmpty()) return false
        return expected.split(separators)
            .map(::normalize)
            .filter { it.isNotEmpty() }
            .any { target ->
                val budget = (target.length * 0.15).toInt().coerceIn(1, 3)
                guess == target || editDistance(guess, target) <= budget
            }
    }

    fun normalize(input: String): String {
        val stripped = Normalizer.normalize(input.lowercase(), Normalizer.Form.NFD)
            .replace(marks, "")
            .replace(punctuation, " ")
        val words = stripped.split(spaces).filter { it.isNotEmpty() }.toMutableList()
        while (words.size > 1 && words[0] in articles) words.removeAt(0)
        return words.joinToString(" ")
    }

    /** Edits (insert, delete, substitute, swap neighbors) to turn one string into the other. */
    fun editDistance(a: String, b: String): Int {
        if (a.isEmpty()) return b.length
        if (b.isEmpty()) return a.length
        val d = Array(a.length + 1) { IntArray(b.length + 1) }
        for (i in 0..a.length) d[i][0] = i
        for (j in 0..b.length) d[0][j] = j
        for (i in 1..a.length) {
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                d[i][j] = minOf(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
                if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) {
                    d[i][j] = minOf(d[i][j], d[i - 2][j - 2] + 1)
                }
            }
        }
        return d[a.length][b.length]
    }
}
