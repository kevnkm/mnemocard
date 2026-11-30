package com.mnemocard.app

import android.content.Context
import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.auth
import com.google.firebase.firestore.CollectionReference
import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.MetadataChanges
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import com.google.firebase.firestore.firestore
import java.io.File
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import org.json.JSONArray

/**
 * Keeps decks in a local JSON file and, when Firebase is configured, mirrors them to
 * Firestore at users/{uid}/decks/{deckId} after signing in anonymously. Merging follows
 * `mergeRemoteDecks` in packages/core/src/deck-sync.ts.
 */
object DeckStore {
    const val MAX_DECKS = 3
    const val MAX_CARDS_PER_DECK = 100

    private const val TAG = "DeckStore"
    private lateinit var file: File
    private val _decks = MutableStateFlow<List<Deck>>(emptyList())
    val decks: StateFlow<List<Deck>> = _decks.asStateFlow()

    private val _account = MutableStateFlow<Account?>(null)
    /** The signed-in Firebase user, or null while signed out or when Firebase isn't configured. */
    val account: StateFlow<Account?> = _account.asStateFlow()

    private var userDecks: CollectionReference? = null
    private var userQuota: DocumentReference? = null
    private var listener: ListenerRegistration? = null
    private var uid: String? = null
    private var serverSynced = false

    fun init(context: Context) {
        file = File(context.filesDir, "decks.json")
        _decks.value = runCatching {
            val array = JSONArray(file.readText())
            (0 until array.length()).map { array.getJSONObject(it).toDeck() }
        }.getOrDefault(emptyList())
        if (FirebaseApp.getApps(context).isNotEmpty()) startCloudSync()
    }

    fun add(deck: Deck) {
        _decks.update { listOf(deck) + it }
        saveLocal()
        upload(deck)
    }

    fun delete(deckId: String) {
        _decks.update { decks -> decks.filterNot { it.id == deckId } }
        saveLocal()
        val decksCol = userDecks ?: return
        val quotaDoc = userQuota ?: return
        Firebase.firestore.batch().apply {
            delete(decksCol.document(deckId))
            set(quotaDoc, mapOf("deckIds" to FieldValue.arrayRemove(deckId)), SetOptions.merge())
        }.commit().addOnFailureListener { Log.w(TAG, "Deleting a deck failed", it) }
    }

    private fun startCloudSync() {
        Firebase.auth.addAuthStateListener { auth ->
            val user = auth.currentUser
            _account.value = user?.let {
                Account(it.uid, it.displayName?.ifBlank { null }, it.email?.ifBlank { null }, it.isAnonymous)
            }
            if (user == null) {
                auth.signInAnonymously()
                    .addOnFailureListener { Log.w(TAG, "Anonymous sign-in failed, so decks stay local", it) }
                return@addAuthStateListener
            }
            if (user.uid != uid) listen(user.uid)
        }
    }

    private fun listen(uid: String) {
        this.uid = uid
        listener?.remove()
        serverSynced = false
        val userDoc = Firebase.firestore.collection("users").document(uid)
        val collection = userDoc.collection("decks")
        userDecks = collection
        userQuota = userDoc.collection("meta").document("quota")
        listener = collection.orderBy("createdAt", Query.Direction.DESCENDING)
            .addSnapshotListener(MetadataChanges.INCLUDE) { snapshot, error ->
                if (snapshot == null) {
                    Log.w(TAG, "Deck sync stopped", error)
                    return@addSnapshotListener
                }
                val remote = snapshot.documents.mapNotNull { doc ->
                    doc.data?.let { firestoreToDeck(doc.id, it) }
                }
                merge(remote, fromServer = !snapshot.metadata.isFromCache)
            }
    }

    private fun merge(remote: List<Deck>, fromServer: Boolean) {
        val local = _decks.value
        val remoteById = remote.associateBy { it.id }
        var uploads = emptyList<Deck>()
        if (fromServer && !serverSynced) {
            serverSynced = true
            uploads = local.filter { deck ->
                val stored = remoteById[deck.id]
                stored == null || deck.updatedAt > stored.updatedAt
            }
        }
        val keepLocal = uploads.map { it.id }.toSet()
        val localIds = local.map { it.id }.toSet()
        val merged = local.mapNotNull { deck ->
            when {
                deck.id in keepLocal -> deck
                deck.id in remoteById -> remoteById.getValue(deck.id)
                serverSynced -> null
                else -> deck
            }
        }
        _decks.value = remote.filterNot { it.id in localIds } + merged
        saveLocal()
        uploads.forEach(::upload)
    }

    private fun upload(deck: Deck) {
        // Before sign-in finishes, the first server snapshot uploads it instead.
        val decksCol = userDecks ?: return
        val quotaDoc = userQuota ?: return
        Firebase.firestore.batch().apply {
            set(decksCol.document(deck.id), deck.toFirestore())
            set(quotaDoc, mapOf("deckIds" to FieldValue.arrayUnion(deck.id)), SetOptions.merge())
        }.commit().addOnFailureListener { Log.w(TAG, "Saving a deck failed", it) }
    }

    private fun saveLocal() {
        runCatching { file.writeText(JSONArray(_decks.value.map { it.toJson() }).toString()) }
            .onFailure { Log.e(TAG, "Failed to save decks", it) }
    }
}
