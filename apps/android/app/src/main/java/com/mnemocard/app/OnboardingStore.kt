package com.mnemocard.app

import android.app.Activity
import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.OAuthProvider
import com.google.firebase.auth.auth
import com.google.firebase.firestore.SetOptions
import com.google.firebase.firestore.firestore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject

/** Onboarding options matching `packages/core/src/constants.ts`. */
object OnboardingCatalog {
    const val REQUIRED_INTERESTS = 3

    data class SubjectCategory(
        val id: String,
        val label: String,
        val emoji: String,
        val subjects: List<String>,
    )

    data class InterestCategory(
        val id: String,
        val label: String,
        val emoji: String,
        val items: List<String>,
    )

    data class MotivationOption(
        val id: String,
        val label: String,
        val emoji: String,
    )

    data class DailyGoalOption(
        val id: String,
        val label: String,
        val minutes: Int,
        val emoji: String,
    )

    val subjectCategories = listOf(
        SubjectCategory(
            id = "languages",
            label = "Languages",
            emoji = "🗣️",
            subjects = listOf("japanese", "korean", "spanish", "french", "german", "chinese", "english"),
        ),
        SubjectCategory(
            id = "science",
            label = "Science",
            emoji = "🔬",
            subjects = listOf("biology", "chemistry", "physics", "neuroscience", "computer-science", "astronomy"),
        ),
        SubjectCategory(
            id = "exams",
            label = "Exams",
            emoji = "🎓",
            subjects = listOf("gre", "sat", "mcat", "ielts", "toefl", "jlpt"),
        ),
        SubjectCategory(
            id = "math",
            label = "Math",
            emoji = "📐",
            subjects = listOf("calculus", "linear-algebra", "statistics", "discrete-math", "probability"),
        ),
        SubjectCategory(
            id = "humanities",
            label = "Humanities",
            emoji = "🏛️",
            subjects = listOf("history", "philosophy", "psychology", "economics", "literature"),
        ),
        SubjectCategory(
            id = "other",
            label = "Other",
            emoji = "✨",
            subjects = listOf("music-theory", "cooking", "business", "trivia", "other"),
        ),
    )

    val motivations = listOf(
        MotivationOption("exam", "Pass an exam", "🎓"),
        MotivationOption("career", "Boost my career", "💼"),
        MotivationOption("travel", "For travel", "✈️"),
        MotivationOption("personal", "Personal growth", "❤️"),
        MotivationOption("school", "School studies", "📖"),
        MotivationOption("brain", "Brain training", "🧠"),
        MotivationOption("culture", "Connect with culture", "🌎"),
        MotivationOption("other", "Other reasons", "💬"),
    )

    val dailyGoals = listOf(
        DailyGoalOption("5", "Casual", 5, "🎯"),
        DailyGoalOption("15", "Regular", 15, "🔥"),
        DailyGoalOption("30", "Serious", 30, "🎓"),
        DailyGoalOption("60", "Intense", 60, "⚡"),
    )

    val interestCategories = listOf(
        InterestCategory(
            id = "gaming",
            label = "Gaming",
            emoji = "🕹️",
            items = listOf("RPGs", "Minecraft", "Valorant", "Nintendo", "E-Sports", "Indie Games", "PC Gaming"),
        ),
        InterestCategory(
            id = "movies",
            label = "TV & Movies",
            emoji = "🎬",
            items = listOf("Anime", "Sci-Fi", "Fantasy", "Documentaries", "Studio Ghibli", "Dramas", "Crime Shows"),
        ),
        InterestCategory(
            id = "music",
            label = "Music",
            emoji = "🎶",
            items = listOf("Lo-Fi", "K-Pop", "J-Pop", "Rock", "Jazz", "Classical", "Hip Hop"),
        ),
        InterestCategory(
            id = "sports",
            label = "Sports & Fitness",
            emoji = "⚽",
            items = listOf("Soccer", "Basketball", "Running", "Tennis", "Martial Arts", "Gym", "Swimming"),
        ),
        InterestCategory(
            id = "outdoors",
            label = "Outdoors",
            emoji = "⛺",
            items = listOf("Hiking", "Camping", "Cycling", "Nature", "Parks", "Road Trips"),
        ),
        InterestCategory(
            id = "staying_in",
            label = "Staying In & Cafes",
            emoji = "☕",
            items = listOf("Cooking", "Baking", "Coffee", "Ramen", "Reading", "Board Games"),
        ),
        InterestCategory(
            id = "science_tech",
            label = "Science & Tech",
            emoji = "🚀",
            items = listOf("Space", "Robotics", "Dinosaurs", "Coding", "Architecture", "Puzzles"),
        ),
        InterestCategory(
            id = "other",
            label = "Creative & Culture",
            emoji = "✨",
            items = listOf("Drawing", "Photography", "Podcasts", "Animals", "Mythology", "Superheroes"),
        ),
    )

    private val acronyms = setOf("gre", "sat", "mcat", "ielts", "toefl", "jlpt")

    fun formatSubjectLabel(subjectId: String): String {
        if (subjectId.lowercase() in acronyms) return subjectId.uppercase()
        return subjectId.split("-")
            .filter { it.isNotEmpty() }
            .joinToString(" ") { word ->
                word.replaceFirstChar { it.uppercaseChar() }
            }
    }
}

data class OnboardingProfile(
    val subjectIds: List<String> = emptyList(),
    val motivation: String = "",
    val dailyGoalMinutes: Int = 15,
    val interests: List<String> = emptyList(),
    val onboardingCompleted: Boolean = false,
)

/**
 * Persists onboarding preferences in SharedPreferences and syncs them to Firestore `users/{uid}`
 * when signed in, matching the web and iOS apps.
 */
object OnboardingStore {
    private const val TAG = "OnboardingStore"
    private const val PREFS_NAME = "mnemocard_onboarding"
    private const val KEY_PROFILE = "profile_json"

    private lateinit var prefs: SharedPreferences
    private var firebaseEnabled = false

    private val _profile = MutableStateFlow(OnboardingProfile())
    val profile: StateFlow<OnboardingProfile> = _profile.asStateFlow()

    val isFirebaseConfigured: Boolean get() = firebaseEnabled

    fun init(context: Context) {
        prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        firebaseEnabled = FirebaseApp.getApps(context).isNotEmpty()
        _profile.value = loadLocal()
    }

    fun complete(
        subjectIds: List<String>,
        motivation: String,
        dailyGoalMinutes: Int,
        interests: List<String>,
    ) {
        val next = OnboardingProfile(
            subjectIds = subjectIds,
            motivation = motivation,
            dailyGoalMinutes = dailyGoalMinutes,
            interests = interests,
            onboardingCompleted = true,
        )
        _profile.value = next
        saveLocal(next)
        syncToCloud(next)
    }

    /** Signs in (or links the current anonymous account) with Google via Firebase Auth OAuth. */
    fun signInWithGoogle(
        activity: Activity,
        onSuccess: () -> Unit,
        onError: (String) -> Unit,
    ) {
        if (!firebaseEnabled) {
            onError("Firebase is not configured.")
            return
        }
        val auth = Firebase.auth
        val provider = OAuthProvider.newBuilder("google.com").build()
        val current = auth.currentUser
        if (current != null && current.isAnonymous) {
            current.startActivityForLinkWithProvider(activity, provider)
                .addOnSuccessListener {
                    if (_profile.value.onboardingCompleted) syncToCloud(_profile.value)
                    onSuccess()
                }
                .addOnFailureListener { err ->
                    if (err is FirebaseAuthUserCollisionException) {
                        auth.startActivityForSignInWithProvider(activity, provider)
                            .addOnSuccessListener {
                                if (_profile.value.onboardingCompleted) syncToCloud(_profile.value)
                                onSuccess()
                            }
                            .addOnFailureListener { signInErr ->
                                Log.w(TAG, "Google sign-in failed", signInErr)
                                onError("Sign-in was cancelled or failed.")
                            }
                    } else {
                        Log.w(TAG, "Google link failed", err)
                        onError("Sign-in was cancelled or failed.")
                    }
                }
        } else {
            auth.startActivityForSignInWithProvider(activity, provider)
                .addOnSuccessListener {
                    if (_profile.value.onboardingCompleted) syncToCloud(_profile.value)
                    onSuccess()
                }
                .addOnFailureListener { err ->
                    Log.w(TAG, "Google sign-in failed", err)
                    onError("Sign-in was cancelled or failed.")
                }
        }
    }

    private fun syncToCloud(profile: OnboardingProfile) {
        if (!firebaseEnabled) return
        val user = Firebase.auth.currentUser ?: return
        if (user.isAnonymous) return
        val data = mapOf(
            "subjectIds" to profile.subjectIds,
            "motivation" to profile.motivation,
            "dailyGoalMinutes" to profile.dailyGoalMinutes,
            "interests" to profile.interests,
            "onboardingCompleted" to profile.onboardingCompleted,
        )
        Firebase.firestore.collection("users").document(user.uid)
            .set(data, SetOptions.merge())
            .addOnFailureListener { Log.w(TAG, "Saving onboarding profile failed", it) }
    }

    private fun loadLocal(): OnboardingProfile {
        val raw = prefs.getString(KEY_PROFILE, null) ?: return OnboardingProfile()
        return runCatching {
            val obj = JSONObject(raw)
            OnboardingProfile(
                subjectIds = obj.optJSONArray("subjectIds").toStringList(),
                motivation = obj.optString("motivation"),
                dailyGoalMinutes = obj.optInt("dailyGoalMinutes", 15),
                interests = obj.optJSONArray("interests").toStringList(),
                onboardingCompleted = obj.optBoolean("onboardingCompleted", false),
            )
        }.getOrDefault(OnboardingProfile())
    }

    private fun saveLocal(profile: OnboardingProfile) {
        val obj = JSONObject()
            .put("subjectIds", JSONArray(profile.subjectIds))
            .put("motivation", profile.motivation)
            .put("dailyGoalMinutes", profile.dailyGoalMinutes)
            .put("interests", JSONArray(profile.interests))
            .put("onboardingCompleted", profile.onboardingCompleted)
        prefs.edit().putString(KEY_PROFILE, obj.toString()).apply()
    }

    private fun JSONArray?.toStringList(): List<String> {
        if (this == null) return emptyList()
        return (0 until length()).mapNotNull { optString(it).takeIf(String::isNotEmpty) }
    }
}
