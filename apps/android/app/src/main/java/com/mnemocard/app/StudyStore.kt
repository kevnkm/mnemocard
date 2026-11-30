package com.mnemocard.app

import android.content.Context
import android.util.Log
import java.io.File
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject

/** One card's review history, like `LocalCardProgress` in apps/web/src/lib/local-store.ts. */
data class CardProgress(val deckId: String, val item: Srs.Item, val nextReviewAt: Instant) {
    fun isDue(now: Instant = Instant.now()) = !nextReviewAt.isAfter(now)
}

/**
 * Keeps what studying produces on this device: each card's FSRS progress and the mnemonics
 * generated for the learner. Both live in local JSON files keyed by card id, as the web app keeps
 * progress in local storage.
 */
object StudyStore {
    private const val TAG = "StudyStore"
    private lateinit var progressFile: File
    private lateinit var mnemonicsFile: File

    private val _progress = MutableStateFlow<Map<String, CardProgress>>(emptyMap())
    val progress: StateFlow<Map<String, CardProgress>> = _progress.asStateFlow()

    private val _mnemonics = MutableStateFlow<Map<String, String>>(emptyMap())
    /** Mnemonics generated for this learner, by card id. */
    val mnemonics: StateFlow<Map<String, String>> = _mnemonics.asStateFlow()

    fun init(context: Context) {
        progressFile = File(context.filesDir, "progress.json")
        mnemonicsFile = File(context.filesDir, "mnemonics.json")
        _progress.value = read(progressFile) { it.toProgress() }
        _mnemonics.value = read(mnemonicsFile) { it as? String }
    }

    /** Schedules the card's next review from this rating. */
    fun record(deckId: String, cardId: String, rating: Srs.Rating, now: Instant = Instant.now()): CardProgress {
        val review = Srs.schedule(_progress.value[cardId]?.item ?: Srs.Item(), rating, now)
        val next = CardProgress(deckId, review.item, review.nextReviewAt)
        _progress.value = _progress.value + (cardId to next)
        write(progressFile, _progress.value) { it.toJson() }
        return next
    }

    fun setMnemonic(cardId: String, text: String?) {
        val trimmed = text?.trim().orEmpty()
        _mnemonics.value = if (trimmed.isEmpty()) _mnemonics.value - cardId else _mnemonics.value + (cardId to trimmed)
        write(mnemonicsFile, _mnemonics.value) { it }
    }

    private fun <T> read(file: File, parse: (Any) -> T?): Map<String, T> = runCatching {
        val json = JSONObject(file.readText())
        json.keys().asSequence().mapNotNull { key -> parse(json.get(key))?.let { key to it } }.toMap()
    }.getOrDefault(emptyMap())

    private fun <T> write(file: File, map: Map<String, T>, encode: (T) -> Any) {
        runCatching {
            val json = JSONObject()
            map.forEach { (key, value) -> json.put(key, encode(value)) }
            file.writeText(json.toString())
        }.onFailure { Log.e(TAG, "Failed to save ${file.name}", it) }
    }

    private fun CardProgress.toJson() = JSONObject()
        .put("deckId", deckId)
        .put("stability", item.stability)
        .put("difficulty", item.difficulty)
        .put("elapsedDays", item.elapsedDays)
        .put("scheduledDays", item.scheduledDays)
        .put("reps", item.reps)
        .put("lapses", item.lapses)
        .put("state", item.state.value)
        .put("lastReviewAt", item.lastReviewAt?.toString() ?: JSONObject.NULL)
        .put("nextReviewAt", nextReviewAt.toString())

    private fun Any.toProgress(): CardProgress? {
        val obj = this as? JSONObject ?: return null
        return runCatching {
            CardProgress(
                deckId = obj.getString("deckId"),
                item = Srs.Item(
                    stability = obj.getDouble("stability"),
                    difficulty = obj.getDouble("difficulty"),
                    elapsedDays = obj.optDouble("elapsedDays", 0.0),
                    scheduledDays = obj.optInt("scheduledDays"),
                    reps = obj.optInt("reps"),
                    lapses = obj.optInt("lapses"),
                    state = Srs.State.entries.firstOrNull { it.value == obj.optInt("state") } ?: Srs.State.New,
                    lastReviewAt = obj.optString("lastReviewAt").takeIf { it.isNotEmpty() && it != "null" }
                        ?.let(Instant::parse),
                ),
                nextReviewAt = Instant.parse(obj.getString("nextReviewAt")),
            )
        }.getOrNull()
    }
}

/** Studied cards whose next review has come, most overdue first. */
fun Map<String, CardProgress>.dueCards(deck: Deck, now: Instant = Instant.now()): List<Card> =
    deck.cards
        .filter { this[it.id]?.isDue(now) == true }
        .sortedBy { this[it.id]!!.nextReviewAt }

/** The card's faces plus the learner's own mnemonic, when one was generated. */
fun Card.faces(labels: CardLabels, langs: CardLanguages?, personalMnemonic: String?): List<CardFace> {
    val faces = faces(labels, langs)
    return if (personalMnemonic.isNullOrEmpty()) faces else faces + CardFace("Your mnemonic", personalMnemonic)
}
