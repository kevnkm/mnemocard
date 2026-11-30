package com.mnemocard.app

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue
import kotlin.math.roundToInt

/**
 * How readily a swipe changes cards in the reels, set in Profile and stored on this device.
 * Mirrors SCROLL_SENSITIVITY_* in packages/core/src/skim.ts: a higher value lets shorter,
 * slower swipes move to the next or previous card.
 */
object ScrollSettings {
    const val MIN = 0.5f
    const val MAX = 2f
    const val STEP = 0.25f
    const val DEFAULT = 1f

    /** Slider ticks between MIN and MAX. */
    val sliderSteps: Int = ((MAX - MIN) / STEP).roundToInt() - 1

    private const val KEY = "scroll_sensitivity"
    private var prefs: SharedPreferences? = null

    /** Observable, so the reels pick up a change as soon as the slider moves. */
    var sensitivity by mutableFloatStateOf(DEFAULT)
        private set

    fun init(context: Context) {
        val store = context.applicationContext.getSharedPreferences(SPEECH_PREFS_NAME, Context.MODE_PRIVATE)
        prefs = store
        sensitivity = normalize(store.getFloat(KEY, DEFAULT))
    }

    fun update(value: Float) {
        sensitivity = normalize(value)
        prefs?.edit()?.putFloat(KEY, sensitivity)?.apply()
    }

    /** Clamps into range and onto the slider's steps. */
    fun normalize(value: Float): Float {
        if (!value.isFinite()) return DEFAULT
        return (value.coerceIn(MIN, MAX) / STEP).roundToInt() * STEP
    }

    /** "1×", "1.25×", … */
    fun label(value: Float): String {
        val v = normalize(value)
        val text = if (v % 1f == 0f) v.toInt().toString() else v.toString().trimEnd('0')
        return "$text×"
    }
}
