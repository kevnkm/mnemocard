package com.mnemocard.app

import org.json.JSONObject

/** Mirrors `buildGenerateDeckPrompt` in packages/ai/src/prompts.ts. */
object DeckPrompt {
    const val INSTRUCTIONS =
        "You are MnemoCard, an expert learning-science and mnemonic tutor. " +
            "Reply with a single valid JSON object only: no markdown fences, no commentary."

    /** Requests per generation: the first, plus one more if its reply is unusable. */
    const val ATTEMPTS = 2

    fun generate(topic: String, cardCount: Int, interests: List<String> = emptyList()): String {
        val picked = interests.map { it.trim() }.filter { it.isNotEmpty() }.take(8)
        val hooks = if (picked.isEmpty()) {
            "Use vivid, concrete everyday imagery for memory hooks."
        } else {
            "Set every memory hook in a scene from one of the learner's interests (${picked.joinToString(", ")}), " +
                "varying which one across cards. " +
                "A sound-alike or wordplay can be part of the hook, but the scene must come from an interest."
        }
        val library = OnboardingCatalog.subjectCategories.map { "- ${it.id}: ${it.subjects.joinToString(", ")}" }
        // Without the rules, models pack a definition and a memory hook into the term
        // ("Tempo: Speed [like running]") or write the definition as a mnemonic.
        val lines = listOf(
            "Generate a flashcard study deck of exactly $cardCount cards in English.",
            "Each card's \"content\" has exactly 3 entries, in this order: the term, a concise clear definition, and a one-sentence vivid mnemonic.",
            "Rules:",
            "- Each entry holds only what it describes, as plain text with no brackets, labels, markdown or notes meant for another entry.",
            "- The term holds only the term itself, with no definition or explanation.",
            "- Memory hooks, imagery and analogies go only in the mnemonic; the definition states facts plainly.",
            hooks,
            "Pick the most specific \"category\" and \"subject\" from this library (category: its subjects), using the ids exactly as written:",
        ) + library + listOf(
            "Decks teaching a language's words, phrases, or grammar go under \"languages\" with that language as \"subject\" (e.g. Japanese travel vocabulary -> \"languages\" / \"japanese\").",
            "If a category fits but no subject does, set \"subject\" to \"\". Use \"other\" / \"other\" only when nothing in the library fits.",
            "Return ONLY valid JSON matching this exact structure (no markdown fences):",
            "{",
            "  \"title\": \"Short engaging deck title\",",
            "  \"description\": \"One-sentence summary of what the deck teaches\",",
            "  \"category\": \"<category id>\",",
            "  \"subject\": \"<subject id, or empty>\",",
            "  \"cards\": [",
            "    { \"content\": [\"Term\", \"Definition\", \"Mnemonic\"] }",
            "  ]",
            "}",
            "",
            "Topic or study notes:",
            topic.trim(),
        )
        return lines.joinToString("\n")
    }

    class ParseException : Exception("The model's reply wasn't a valid deck. Try again.")

    fun parse(text: String, topic: String): Deck {
        val start = text.indexOf('{')
        val end = text.lastIndexOf('}')
        if (start < 0 || end <= start) throw ParseException()
        val json = runCatching { JSONObject(text.substring(start, end + 1)) }
            .getOrElse { throw ParseException() }
        val rawCards = json.optJSONArray("cards") ?: throw ParseException()

        val cards = (0 until rawCards.length()).mapNotNull { i ->
            val content = rawCards.optJSONObject(i)?.optJSONArray("content") ?: return@mapNotNull null
            val fields = (0 until content.length()).map { content.optString(it).trim() }
            val term = fields.firstOrNull()?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            Card(
                term = term,
                definition = fields.getOrElse(1) { "" },
                mnemonic = fields.getOrElse(2) { "" },
            )
        }
        if (cards.isEmpty()) throw ParseException()

        val placement = placeInLibrary(json.optString("category"), json.optString("subject"))
        return Deck(
            title = json.optString("title").trim().ifEmpty { topic },
            summary = json.optString("description").trim(),
            cards = cards,
            category = placement?.first ?: "other",
            subject = placement?.second ?: "other",
        )
    }

    /**
     * Says which sides the generated cards left blank, e.g. "Left blank: Mnemonic (2 of 5 cards).",
     * or null when every card is complete.
     */
    fun blankNotice(cards: List<Card>): String? {
        val blanks = listOf(
            "Definition" to cards.count { it.definition.isEmpty() },
            "Mnemonic" to cards.count { it.mnemonic.isEmpty() },
        )
            .filter { it.second > 0 }
            .map { (name, count) -> if (count == cards.size) name else "$name ($count of ${cards.size} cards)" }
        return if (blanks.isEmpty()) null else "Left blank: ${blanks.joinToString(", ")}."
    }

    // Library placement, as `normalizeGeneratedDeck` does on the web.

    /** A library id as a model might write it: "Music Theory", "music_theory", "Other > Music Theory" → "music-theory". */
    fun libraryId(value: String?): String {
        if (value == null) return ""
        val last = value.split('>', '›', '/').last()
        return last.trim().lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-')
    }

    /**
     * Matches what the model wrote to the library's own ids, as (category, subject). A known
     * subject decides the category, even one written in the category field; otherwise a known
     * category is kept with no subject.
     */
    fun placeInLibrary(category: String?, subject: String?): Pair<String, String>? {
        val catalog = OnboardingCatalog.subjectCategories
        for (value in listOf(subject, category)) {
            val id = libraryId(value)
            if (id.isEmpty() || id == "other") continue
            catalog.firstOrNull { id in it.subjects }?.let { return it.id to id }
        }
        val id = libraryId(category)
        if (id.isEmpty()) return null
        return catalog.firstOrNull { it.id == id || libraryId(it.label) == id }?.let {
            it.id to if (it.id == "other") "other" else ""
        }
    }
}
