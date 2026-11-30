package com.mnemocard.app

import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.firestore
import kotlinx.coroutines.tasks.await

/**
 * A deck from the shared `decks/{deckId}` collection, with the emoji the web app shows beside it
 * and its library category's label, when it has a known one.
 */
data class CommunityDeck(val deck: Deck, val icon: String, val category: String?)

/** Mirrors LIBRARY_CATEGORIES in packages/core/src/constants.ts. */
data class LibraryCategory(val id: String, val label: String, val emoji: String) {
    companion object {
        val all = listOf(
            LibraryCategory("languages", "Languages", "🗣️"),
            LibraryCategory("science", "Science", "🔬"),
            LibraryCategory("exams", "Exams", "🎓"),
            LibraryCategory("math", "Math", "📐"),
            LibraryCategory("humanities", "Humanities", "🏛️"),
            LibraryCategory("other", "Other", "✨"),
        )
    }
}

/**
 * Read-only queries against `decks/{deckId}`, matching apps/web/src/lib/cloud-decks.ts.
 * Security rules only allow list queries with a limit of 25 or fewer.
 */
object CommunityDecks {
    private const val PAGE_SIZE = 20
    private val whitespace = Regex("\\s+")
    private val nonWordChars = Regex("[^\\p{L}\\p{N}]+")

    class Page(val decks: List<CommunityDeck>, val cursor: DocumentSnapshot?, val hasMore: Boolean)

    /** False when the build has no Firebase config, so there is nothing to browse. */
    val isAvailable: Boolean get() = runCatching { FirebaseApp.getInstance() }.isSuccess

    private val collection get() = Firebase.firestore.collection("decks")

    /** Newest decks first. Pass the previous page's cursor to continue. */
    suspend fun latest(after: DocumentSnapshot? = null): Page {
        var query = collection.orderBy("createdAt", Query.Direction.DESCENDING)
        if (after != null) query = query.startAfter(after)
        val documents = query.limit(PAGE_SIZE.toLong()).get().await().documents
        return Page(
            decks = documents.mapNotNull(::toCommunityDeck),
            cursor = documents.lastOrNull() ?: after,
            hasMore = documents.size == PAGE_SIZE,
        )
    }

    suspend fun search(token: String): List<CommunityDeck> =
        fetch(collection.whereArrayContains("searchKeywords", token))

    suspend fun inCategory(category: String): List<CommunityDeck> =
        fetch(collection.whereEqualTo("category", category))

    /**
     * The first word of a search, normalized like `buildDeckSearchKeywords` in
     * packages/core/src/deck-sync.ts, or null when it is too short to search for.
     */
    fun searchToken(text: String): String? {
        val word = text.trim().lowercase().split(whitespace).firstOrNull() ?: return null
        val token = word.replace(nonWordChars, "")
        return if (token.length < 2) null else token.take(12)
    }

    private suspend fun fetch(query: Query): List<CommunityDeck> =
        query.limit(PAGE_SIZE.toLong()).get().await().documents.mapNotNull(::toCommunityDeck)

    private fun toCommunityDeck(document: DocumentSnapshot): CommunityDeck? {
        val data = document.data ?: return null
        val deck = firestoreToDeck(document.id, data) ?: return null
        val icon = (data["icon"] as? String)?.ifBlank { null } ?: "📚"
        val category = LibraryCategory.all.firstOrNull { it.id == data["category"] }?.label
        return CommunityDeck(deck, icon, category)
    }
}
