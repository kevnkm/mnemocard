package com.mnemocard.app

import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Test

/** Expected values come from running packages/core/src/srs.ts on the same reviews. */
class SrsTest {
    private val start = Instant.parse("2026-01-01T12:00:00Z")

    private fun run(reviews: List<Pair<Int, Double>>): List<String> {
        var item = Srs.Item()
        var now = start
        return reviews.map { (rating, gapDays) ->
            now = now.plus(Duration.ofMillis((gapDays * 86_400_000).toLong()))
            item = Srs.schedule(item, Srs.Rating.entries.first { it.value == rating }, now, ZoneOffset.UTC).item
            listOf(
                "%.6f".format(java.util.Locale.US, item.stability),
                "%.6f".format(java.util.Locale.US, item.difficulty),
                item.scheduledDays, item.reps, item.lapses, item.state.value,
            ).joinToString(",")
        }
    }

    @Test fun matchesWebSchedulerWithLapse() = assertEquals(
        "2.400000,4.930000,2,1,0,2 | 4.755929,4.930000,5,2,0,2 | 11.171579,4.930000,11,3,0,2 | " +
            "0.054207,6.632800,1,4,1,3 | 0.417852,7.467172,1,5,1,2 | 9.131310,6.590400,9,6,1,2 | " +
            "63.601418,6.573796,64,7,1,2",
        run(listOf(3 to 0.0, 3 to 1.0, 3 to 3.0, 1 to 9.0, 2 to 0.5, 4 to 2.0, 3 to 40.0)).joinToString(" | "),
    )

    @Test fun matchesWebSchedulerFromAgain() = assertEquals(
        "0.400000,6.810000,1,1,0,1 | 0.400000,6.810000,1,2,0,1 | 0.817819,6.791200,1,3,0,2 | " +
            "23.887527,5.921188,24,4,0,2 | 0.080061,7.614076,1,5,1,3 | 1.774934,7.587235,2,6,1,2",
        run(listOf(1 to 0.0, 1 to 0.01, 3 to 0.2, 4 to 5.0, 1 to 30.0, 3 to 1.0)).joinToString(" | "),
    )

    @Test fun matchesWebSchedulerFromEasy() = assertEquals(
        "5.800000,3.990000,6,1,0,2 | 12.712563,4.850800,13,2,0,2 | 14.358010,5.702992,14,3,0,2 | " +
            "160.824233,5.695262,161,4,0,2",
        run(listOf(4 to 0.0, 2 to 10.0, 2 to 3.0, 3 to 100.0)).joinToString(" | "),
    )

    @Test fun nextReviewIsWholeDaysLater() {
        val review = Srs.schedule(Srs.Item(), Srs.Rating.Easy, start, ZoneOffset.UTC)
        assertEquals(start.plus(Duration.ofDays(6)), review.nextReviewAt)
    }

    @Test fun intervalLabels() {
        assertEquals("1d", Srs.intervalLabel(null, Srs.Rating.Again, start))
        assertEquals("6d", Srs.intervalLabel(null, Srs.Rating.Easy, start))
    }

    @Test fun parsesRecallGradeAndClampsScore() {
        val grade = RecallPrompt.parse("```json\n{\"score\":1.4,\"feedback\":\"Nice\"}\n```")
        assertEquals(1.0, grade.score, 0.0)
        assertEquals(true, grade.isCorrect)
        assertEquals("", grade.memoryTip)
    }
}
