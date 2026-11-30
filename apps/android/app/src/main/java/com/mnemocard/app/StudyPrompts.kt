package com.mnemocard.app

import android.content.Context
import org.json.JSONObject

/**
 * Grades a typed answer by meaning. Mirrors `buildEvaluateRecallPrompt` and
 * `normalizeRecallOutput` in packages/ai/src/prompts.ts.
 */
object RecallPrompt {
    data class Grade(val score: Double, val isCorrect: Boolean, val feedback: String, val memoryTip: String)

    const val INSTRUCTIONS =
        "You are MnemoCard, an encouraging active-recall tutor. " +
            "Reply with a single valid JSON object only: no markdown fences, no commentary."

    fun build(term: String, expected: String, answer: String, language: String = "English"): String = listOf(
        "Grade the learner's free-recall answer semantically in $language.",
        "Prompt/Term: $term",
        "Expected Meaning: $expected",
        "Learner Answer: $answer",
        "Return ONLY valid JSON:",
        """{"score":0.85,"isCorrect":true,"feedback":"1 concise encouraging sentence","memoryTip":"1 brief retention nudge"}""",
    ).joinToString("\n")

    fun parse(text: String): Grade {
        val json = JsonReply.objectIn(text) ?: throw DeckPrompt.ParseException()
        val rawScore = json.opt("score") as? Number
        val score = rawScore?.toDouble()?.coerceIn(0.0, 1.0) ?: 0.5
        val isCorrect = json.opt("isCorrect") as? Boolean ?: (score >= 0.7)
        return Grade(
            score = score,
            isCorrect = isCorrect,
            feedback = json.optString("feedback").trim().ifEmpty { "Good effort — compare with the definition." },
            memoryTip = json.optString("memoryTip").trim(),
        )
    }
}

/**
 * One personal memory hook for a card. Mirrors `buildCardMnemonicPrompt` and
 * `normalizeCardMnemonic` in packages/ai/src/prompts.ts.
 */
object MnemonicPrompt {
    private const val MAX_INTERESTS = 8

    fun build(term: String, definition: String, interests: List<String>, language: String = "English"): String {
        val picked = interests.map { it.trim() }.filter { it.isNotEmpty() }.take(MAX_INTERESTS)
        return listOf(
            "Write one vivid, memorable mnemonic in $language that links the term to its meaning.",
            if (picked.isEmpty()) {
                "Use vivid, concrete everyday imagery. Use a sound-alike, story, acronym or analogy, whichever fits best."
            } else {
                "Set it in a scene from one of the learner's interests: ${picked.joinToString(", ")}. " +
                    "A sound-alike, story, acronym or analogy can carry it, whichever fits best, " +
                    "but the scene must come from an interest."
            },
            "Keep it to one or two sentences and keep the facts accurate.",
            "Term: $term",
            "Meaning: $definition",
            "Return ONLY valid JSON:",
            """{"mnemonic":"One or two sentence memory hook"}""",
        ).joinToString("\n")
    }

    fun parse(text: String): String =
        JsonReply.objectIn(text)?.optString("mnemonic")?.trim()?.takeIf { it.isNotEmpty() }
            ?: throw DeckPrompt.ParseException()
}

/** Reads the JSON object out of a model reply, like `extractJsonObject` in prompts.ts. */
internal object JsonReply {
    fun objectIn(text: String): JSONObject? {
        val start = text.indexOf('{')
        val end = text.lastIndexOf('}')
        if (start < 0 || end <= start) return null
        return runCatching { JSONObject(text.substring(start, end + 1)) }.getOrNull()
    }
}

suspend fun HybridAI.gradeRecall(context: Context, term: String, expected: String, answer: String): RecallPrompt.Grade =
    RecallPrompt.parse(generate(context, RecallPrompt.build(term, expected, answer), RecallPrompt.INSTRUCTIONS).text)

suspend fun HybridAI.cardMnemonic(context: Context, term: String, definition: String, interests: List<String>): String =
    MnemonicPrompt.parse(generate(context, MnemonicPrompt.build(term, definition, interests), DeckPrompt.INSTRUCTIONS).text)
