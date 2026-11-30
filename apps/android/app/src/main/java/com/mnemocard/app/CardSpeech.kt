package com.mnemocard.app

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong

/**
 * Text preparation and language resolution for reading card sides aloud, matching
 * `packages/core/src/speech-text.ts`.
 */
object CardSpeech {
    private val silentLabels = setOf("code", "syntax", "diagram")
    private val mathLabels = setOf("latex", "formula", "equation")

    private val defaultRegions = mapOf(
        "de" to "DE", "en" to "US", "es" to "ES", "fr" to "FR", "it" to "IT",
        "ja" to "JP", "ko" to "KR", "nl" to "NL", "pt" to "BR", "ru" to "RU",
        "ar" to "SA", "hi" to "IN", "th" to "TH", "el" to "GR", "he" to "IL",
    )

    private val jaRegex = Regex("[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF]")
    private val koRegex = Regex("[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]")
    private val zhRegex = Regex("[\u4E00-\u9FFF\u3400-\u4DBF]")
    private val arRegex = Regex("[\u0600-\u06FF\u0750-\u077F]")
    private val ruRegex = Regex("[\u0400-\u04FF]")
    private val hiRegex = Regex("[\u0900-\u097F]")
    private val thRegex = Regex("[\u0E00-\u0E7F]")
    private val elRegex = Regex("[\u0370-\u03FF]")
    private val heRegex = Regex("[\u0590-\u05FF]")

    private val mdLinkRegex = Regex("\\[([^\\]]+)\\]\\([^)]+\\)")
    private val urlRegex = Regex("https?://\\S+")
    private val linePrefixRegex = Regex("(?m)^\\s{0,3}(?:#{1,6}|[-*+•]|\\d+[.)]|>)\\s+")
    private val emphasisRegex = Regex("(\\*\\*|__|\\*|_|`|~~)(\\S(?:.*?\\S)?)\\1")
    private val newlinePauseRegex = Regex("([^\\s.!?。！？,;:、，])\\s*\\n+\\s*")
    private val inlineMathRegex = Regex("\\$([^$\\n]+)\\$")
    private val fracRegex = Regex("\\\\[dt]?frac\\{([^{}]+)\\}\\{([^{}]+)\\}")
    private val sqrtRegex = Regex("\\\\sqrt\\{([^{}]+)\\}")
    private val ignoredLatexRegex = Regex("\\\\(?:left|right|displaystyle|textstyle)\\b")
    private val anyLatexCommandRegex = Regex("\\\\[a-zA-Z]+")
    private val power2Regex = Regex("\\^\\{?2\\}?")
    private val power3Regex = Regex("\\^\\{?3\\}?")
    private val powerBracedRegex = Regex("\\^\\{([^}]+)\\}")
    private val powerSingleRegex = Regex("\\^([a-zA-Z0-9])")
    private val spacesRegex = Regex("\\s+")

    private val latexReplacements = listOf(
        "\\times" to " times ", "\\cdot" to " times ", "\\div" to " divided by ",
        "\\pm" to " plus or minus ", "\\leq" to " is less than or equal to ",
        "\\le" to " is less than or equal to ", "\\geq" to " is greater than or equal to ",
        "\\ge" to " is greater than or equal to ", "\\neq" to " is not equal to ",
        "\\ne" to " is not equal to ", "\\approx" to " is approximately ",
        "\\infty" to " infinity ", "\\rightarrow" to " to ", "\\to" to " to ",
        "\\Rightarrow" to " implies ", "\\implies" to " implies ",
        "\\sum" to " the sum of ", "\\int" to " the integral of ",
        "\\pi" to " pi ", "\\theta" to " theta ", "\\alpha" to " alpha ",
        "\\beta" to " beta ", "\\gamma" to " gamma ", "\\delta" to " delta ",
        "\\lambda" to " lambda ", "\\sigma" to " sigma ", "\\omega" to " omega ",
        "\\sin" to " sine ", "\\cos" to " cosine ", "\\tan" to " tangent ",
        "\\log" to " log ", "\\ln" to " natural log ",
    )

    /** Whether a card side has anything worth reading aloud or playing. */
    fun canSpeak(label: String, text: String): Boolean {
        if (label.lowercase() in silentLabels) return false
        return cleanForSpeech(text, label).isNotEmpty()
    }

    fun canSpeak(face: CardFace): Boolean = when (face.kind) {
        CardFaceKind.IMAGE -> false
        CardFaceKind.AUDIO -> face.text.isNotBlank()
        CardFaceKind.TEXT -> canSpeak(face.label, face.text)
    }

    /**
     * Resolves a BCP-47 speech tag for Android `TextToSpeech`, falling back to script detection
     * when no non-English language is configured (e.g. default "en" on CJK cards).
     */
    fun resolveLanguageTag(text: String, configuredLang: String?): String {
        val normalized = speechTag(configuredLang)
        if (normalized != null) {
            val lower = normalized.lowercase()
            if (lower != "auto" && lower != "en" && !lower.startsWith("en-")) {
                return normalized
            }
        }
        return when {
            jaRegex.containsMatchIn(text) -> "ja-JP"
            koRegex.containsMatchIn(text) -> "ko-KR"
            zhRegex.containsMatchIn(text) -> "zh-CN"
            arRegex.containsMatchIn(text) -> "ar-SA"
            ruRegex.containsMatchIn(text) -> "ru-RU"
            hiRegex.containsMatchIn(text) -> "hi-IN"
            thRegex.containsMatchIn(text) -> "th-TH"
            elRegex.containsMatchIn(text) -> "el-GR"
            heRegex.containsMatchIn(text) -> "he-IL"
            else -> normalized ?: "en-US"
        }
    }

    fun speechTag(raw: String?): String? {
        val trimmed = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val normalized = trimmed.replace('_', '-')
        val parts = normalized.lowercase().split('-')
        val base = parts.firstOrNull() ?: return null
        if (base == "zh") {
            val traditional = parts.drop(1).any { it in setOf("hant", "tw", "hk", "mo") }
            return if (traditional) "zh-TW" else "zh-CN"
        }
        if (parts.size == 1) {
            val region = defaultRegions[base]
            if (region != null) return "$base-$region"
        }
        return normalized
    }

    fun cleanForSpeech(raw: String, label: String = ""): String {
        var text = raw.trim()
        if (text.isEmpty()) return ""

        text = if (label.lowercase() in mathLabels) {
            latexToSpeech(stripMathDelimiters(text))
        } else {
            inlineMathRegex.replace(text) { match -> latexToSpeech(match.groupValues[1]) }
        }

        text = mdLinkRegex.replace(text, "$1")
        text = urlRegex.replace(text, "")
        text = linePrefixRegex.replace(text, "")
        text = emphasisRegex.replace(text, "$2")
        text = text.replace("`", "")
        text = stripEmoji(text)
        text = newlinePauseRegex.replace(text, "$1. ")
        return spacesRegex.replace(text, " ").trim()
    }

    private fun stripMathDelimiters(text: String): String {
        val s = text.trim()
        return when {
            s.startsWith("$$") && s.endsWith("$$") && s.length >= 4 -> s.substring(2, s.length - 2)
            s.startsWith("$") && s.endsWith("$") && s.length >= 2 -> s.substring(1, s.length - 1)
            (s.startsWith("\\(") && s.endsWith("\\)")) || (s.startsWith("\\[") && s.endsWith("\\]")) ->
                s.substring(2, s.length - 2)
            else -> s
        }
    }

    private fun latexToSpeech(src: String): String {
        var s = src
        s = fracRegex.replace(s, "$1 over $2")
        s = sqrtRegex.replace(s, "the square root of $1")
        for ((cmd, spoken) in latexReplacements) {
            s = s.replace(cmd, spoken)
        }
        s = ignoredLatexRegex.replace(s, "")
        s = anyLatexCommandRegex.replace(s, " ")
        s = power2Regex.replace(s, " squared ")
        s = power3Regex.replace(s, " cubed ")
        s = powerBracedRegex.replace(s, " to the power of $1 ")
        s = powerSingleRegex.replace(s, " to the power of $1 ")
        s = s.replace("=", " equals ").replace("+", " plus ").replace("{", " ").replace("}", " ")
        return spacesRegex.replace(s, " ").trim()
    }

    private fun stripEmoji(text: String): String {
        val out = StringBuilder(text.length)
        var i = 0
        while (i < text.length) {
            val cp = text.codePointAt(i)
            val charCount = Character.charCount(cp)
            val isEmoji = cp == 0xFE0F || cp == 0x200D ||
                cp in 0x1F300..0x1FAFF || cp in 0x2600..0x27BF
            if (!isEmoji) out.appendCodePoint(cp)
            i += charCount
        }
        return out.toString()
    }
}

/**
 * Speaks card sides on Android using `TextToSpeech` with smart language detection.
 * Tapping the same side again while speaking stops playback.
 */
@Stable
class CardSpeaker(context: Context) {
    var speakingText by mutableStateOf<String?>(null)
        private set

    private val mainHandler = Handler(Looper.getMainLooper())
    private val utteranceCounter = AtomicLong(0)
    private var activeUtteranceId: String? = null
    private var ready = false
    private var disposed = false
    private var pending: PendingSpeech? = null
    private var tts: TextToSpeech? = null
    private var mediaPlayer: MediaPlayer? = null

    private data class PendingSpeech(
        val rawText: String,
        val spokenText: String,
        val languageTag: String,
    )

    init {
        tts = TextToSpeech(context.applicationContext) { status ->
            mainHandler.post {
                if (disposed) return@post
                ready = status == TextToSpeech.SUCCESS
                if (ready) {
                    tts?.setSpeechRate(0.94f)
                    tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {}
                        override fun onDone(utteranceId: String?) {
                            mainHandler.post { clearIfActive(utteranceId) }
                        }

                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) {
                            mainHandler.post { clearIfActive(utteranceId) }
                        }

                        override fun onError(utteranceId: String?, errorCode: Int) {
                            mainHandler.post { clearIfActive(utteranceId) }
                        }

                        override fun onStop(utteranceId: String?, interrupted: Boolean) {
                            mainHandler.post { clearIfActive(utteranceId) }
                        }
                    })
                    val queued = pending
                    pending = null
                    if (queued != null) execute(queued)
                } else {
                    pending = null
                    speakingText = null
                }
            }
        }
    }

    fun speak(face: CardFace, toggle: Boolean = true) {
        when (face.kind) {
            CardFaceKind.IMAGE -> stop()
            CardFaceKind.AUDIO -> playAudio(face.text, toggle)
            CardFaceKind.TEXT -> speak(face.text, face.label, face.lang, toggle)
        }
    }

    fun playAudio(url: String, toggle: Boolean = true) {
        if (disposed) return
        val trimmed = url.trim()
        if (trimmed.isEmpty()) {
            stop()
            return
        }
        if (toggle && speakingText == trimmed) {
            stop()
            return
        }
        stop()
        speakingText = trimmed
        val player = MediaPlayer()
        mediaPlayer = player
        runCatching {
            player.setAudioAttributes(
                AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .build(),
            )
            player.setDataSource(trimmed)
            player.setOnPreparedListener { mp ->
                if (mediaPlayer === mp && !disposed) mp.start() else releasePlayer(mp)
            }
            player.setOnCompletionListener { mp ->
                mainHandler.post {
                    if (mediaPlayer === mp) stop()
                }
            }
            player.setOnErrorListener { mp, _, _ ->
                mainHandler.post {
                    if (mediaPlayer === mp) stop()
                }
                true
            }
            player.prepareAsync()
        }.onFailure {
            stop()
        }
    }

    fun speak(text: String, label: String, lang: String? = null, toggle: Boolean = true) {
        if (disposed) return
        val spoken = CardSpeech.cleanForSpeech(text, label)
        if (spoken.isEmpty() || !CardSpeech.canSpeak(label, text)) {
            stop()
            return
        }
        if (toggle && speakingText == text) {
            stop()
            return
        }
        stopAudioPlayer()

        val request = PendingSpeech(
            rawText = text,
            spokenText = spoken,
            languageTag = CardSpeech.resolveLanguageTag(spoken, lang),
        )
        if (!ready) {
            pending = request
            speakingText = text
            return
        }
        execute(request)
    }

    fun stop() {
        pending = null
        activeUtteranceId = null
        speakingText = null
        tts?.stop()
        stopAudioPlayer()
    }

    fun shutdown() {
        disposed = true
        pending = null
        activeUtteranceId = null
        speakingText = null
        tts?.stop()
        tts?.shutdown()
        tts = null
        stopAudioPlayer()
    }

    private fun stopAudioPlayer() {
        val player = mediaPlayer
        mediaPlayer = null
        if (player != null) releasePlayer(player)
    }

    private fun releasePlayer(player: MediaPlayer) {
        runCatching { if (player.isPlaying) player.stop() }
        runCatching { player.release() }
    }

    private fun execute(request: PendingSpeech) {
        val engine = tts ?: return
        val locale = Locale.forLanguageTag(request.languageTag)
        val availability = engine.setLanguage(locale)
        if (availability == TextToSpeech.LANG_MISSING_DATA || availability == TextToSpeech.LANG_NOT_SUPPORTED) {
            engine.setLanguage(Locale.forLanguageTag(locale.language))
        }
        val id = "mnemocard-${utteranceCounter.incrementAndGet()}"
        activeUtteranceId = id
        speakingText = request.rawText
        engine.speak(request.spokenText, TextToSpeech.QUEUE_FLUSH, null, id)
    }

    private fun clearIfActive(utteranceId: String?) {
        if (utteranceId != null && utteranceId == activeUtteranceId) {
            activeUtteranceId = null
            speakingText = null
        }
    }
}

@Composable
fun rememberCardSpeaker(): CardSpeaker {
    val context = LocalContext.current
    val speaker = remember(context) { CardSpeaker(context) }
    DisposableEffect(speaker) {
        onDispose { speaker.shutdown() }
    }
    return speaker
}

internal const val SPEECH_PREFS_NAME = "mnemocard_prefs"
internal const val KEY_AUTO_PLAY_AUDIO = "auto_play_audio"
