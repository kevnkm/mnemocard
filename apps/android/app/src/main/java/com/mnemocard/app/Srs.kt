package com.mnemocard.app

import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * FSRS v4.5 spaced-repetition scheduling, ported line for line from packages/core/src/srs.ts so
 * a card gets the same next review on Android, iOS and the web.
 */
object Srs {
    enum class Rating(val value: Int, val title: String) {
        Again(1, "Again"),
        Hard(2, "Hard"),
        Good(3, "Good"),
        Easy(4, "Easy"),
    }

    enum class State(val value: Int) { New(0), Learning(1), Review(2), Relearning(3) }

    /** A card's memory state, like `SRSItem` in srs.ts. */
    data class Item(
        val stability: Double = 0.0,
        val difficulty: Double = 0.0,
        val elapsedDays: Double = 0.0,
        val scheduledDays: Int = 0,
        val reps: Int = 0,
        val lapses: Int = 0,
        val state: State = State.New,
        val lastReviewAt: Instant? = null,
    )

    data class Review(val item: Item, val nextReviewAt: Instant)

    private val w = doubleArrayOf(
        0.4, 0.6, 2.4, 5.8, 4.93, 0.94, 0.86, 0.01, 1.49, 0.14, 0.94, 2.18, 0.05, 0.34,
        1.26, 0.29, 2.61,
    )

    private fun initStability(rating: Rating) = max(w[rating.value - 1], 0.1)

    private fun initDifficulty(rating: Rating) = (w[4] - (rating.value - 3) * w[5]).coerceIn(1.0, 10.0)

    private fun nextStability(d: Double, s: Double, r: Double, rating: Rating): Double {
        if (rating == Rating.Again) {
            return min(w[11] * s.pow(-w[12]) * (exp(w[13] * (1 - r)) - 1), s)
        }
        val hardPenalty = if (rating == Rating.Hard) w[15] else 1.0
        val easyBonus = if (rating == Rating.Easy) w[16] else 1.0
        return s * (1 + exp(w[8]) * (11 - d) * s.pow(-w[9]) * (exp(w[10] * (1 - r)) - 1) * hardPenalty * easyBonus)
    }

    private fun nextDifficulty(d: Double, rating: Rating): Double {
        val next = d - w[6] * (rating.value - 3)
        return (w[7] * w[4] + (1 - w[7]) * next).coerceIn(1.0, 10.0)
    }

    private fun forgettingCurve(elapsed: Double, stability: Double) = 0.9.pow(elapsed / stability)

    /** `Math.round` in JavaScript: halves round up. */
    private fun jsRound(x: Double): Int = kotlin.math.floor(x + 0.5).toInt()

    fun schedule(
        item: Item,
        rating: Rating,
        now: Instant = Instant.now(),
        zone: ZoneId = ZoneId.systemDefault(),
    ): Review {
        val lastReview = item.lastReviewAt ?: now
        val elapsedDays = if (item.state == State.New) 0.0
        else max(0.0, Duration.between(lastReview, now).toMillis() / 86_400_000.0)
        val retrievability = forgettingCurve(elapsedDays, if (item.stability == 0.0) 0.1 else item.stability)

        var stability: Double
        var difficulty: Double
        var state = item.state
        var lapses = item.lapses
        when (item.state) {
            State.New -> {
                stability = initStability(rating)
                difficulty = initDifficulty(rating)
                state = if (rating == Rating.Again) State.Learning else State.Review
            }
            State.Learning, State.Relearning -> if (rating == Rating.Again) {
                stability = initStability(Rating.Again)
                difficulty = initDifficulty(Rating.Again)
            } else {
                stability = nextStability(item.difficulty, item.stability, retrievability, rating)
                difficulty = nextDifficulty(item.difficulty, rating)
                state = State.Review
            }
            State.Review -> {
                stability = nextStability(item.difficulty, item.stability, retrievability, rating)
                difficulty = nextDifficulty(item.difficulty, rating)
                if (rating == Rating.Again) {
                    lapses += 1
                    state = State.Relearning
                }
            }
        }

        val interval = max(1, jsRound(stability))
        val next = Item(
            stability = stability,
            difficulty = difficulty,
            elapsedDays = elapsedDays,
            scheduledDays = interval,
            reps = item.reps + 1,
            lapses = lapses,
            state = state,
            lastReviewAt = now,
        )
        // Calendar days, like `setDate(getDate() + interval)` in srs.ts.
        val nextReviewAt = now.atZone(zone).plusDays(interval.toLong()).toInstant()
        return Review(next, nextReviewAt)
    }

    /** The wait a rating would give, like `formatWebInterval` in apps/web/src/lib/local-store.ts. */
    fun intervalLabel(item: Item?, rating: Rating, now: Instant = Instant.now()): String {
        val next = schedule(item ?: Item(), rating, now).item
        if (rating == Rating.Again && next.scheduledDays <= 0) return "<1d"
        val days = max(1, jsRound(next.stability))
        return when {
            days < 7 -> "${days}d"
            days < 30 -> "${(days / 7.0).roundToInt()}w"
            days < 365 -> "${(days / 30.0).roundToInt()}mo"
            else -> String.format(java.util.Locale.US, "%.1fy", days / 365.0)
        }
    }
}
