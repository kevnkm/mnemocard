import Foundation

/// FSRS v4.5 spaced-repetition scheduling, ported line for line from packages/core/src/srs.ts so
/// a card gets the same next review on iOS, Android and the web.
enum SRS {
  enum Rating: Int, Codable, CaseIterable, Identifiable {
    case again = 1
    case hard = 2
    case good = 3
    case easy = 4

    var id: Int { rawValue }

    var title: String {
      switch self {
      case .again: "Again"
      case .hard: "Hard"
      case .good: "Good"
      case .easy: "Easy"
      }
    }
  }

  enum State: Int, Codable {
    case new = 0
    case learning = 1
    case review = 2
    case relearning = 3
  }

  /// A card's memory state, like `SRSItem` in srs.ts.
  struct Item: Codable, Hashable {
    var stability: Double = 0
    var difficulty: Double = 0
    var elapsedDays: Double = 0
    var scheduledDays: Int = 0
    var reps: Int = 0
    var lapses: Int = 0
    var state: State = .new
    var lastReviewAt: Date?
  }

  struct Review {
    let item: Item
    let nextReviewAt: Date
  }

  private static let w: [Double] = [
    0.4, 0.6, 2.4, 5.8, 4.93, 0.94, 0.86, 0.01, 1.49, 0.14, 0.94, 2.18, 0.05, 0.34,
    1.26, 0.29, 2.61,
  ]

  private static func initStability(_ rating: Rating) -> Double {
    max(w[rating.rawValue - 1], 0.1)
  }

  private static func initDifficulty(_ rating: Rating) -> Double {
    min(max(w[4] - Double(rating.rawValue - 3) * w[5], 1), 10)
  }

  private static func nextStability(d: Double, s: Double, r: Double, rating: Rating) -> Double {
    if rating == .again {
      return min(w[11] * pow(s, -w[12]) * (exp(w[13] * (1 - r)) - 1), s)
    }
    let hardPenalty = rating == .hard ? w[15] : 1
    let easyBonus = rating == .easy ? w[16] : 1
    return s
      * (1 + exp(w[8]) * (11 - d) * pow(s, -w[9]) * (exp(w[10] * (1 - r)) - 1) * hardPenalty
        * easyBonus)
  }

  private static func nextDifficulty(_ d: Double, rating: Rating) -> Double {
    let next = d - w[6] * Double(rating.rawValue - 3)
    let reverted = w[7] * w[4] + (1 - w[7]) * next
    return min(max(reverted, 1), 10)
  }

  private static func forgettingCurve(elapsed: Double, stability: Double) -> Double {
    pow(0.9, elapsed / stability)
  }

  static func schedule(_ item: Item, rating: Rating, now: Date = .now) -> Review {
    var next = item
    let lastReview = item.lastReviewAt ?? now
    let elapsedDays =
      item.state == .new ? 0 : max(0, now.timeIntervalSince(lastReview) / 86_400)
    let retrievability = forgettingCurve(
      elapsed: elapsedDays, stability: item.stability == 0 ? 0.1 : item.stability)

    switch item.state {
    case .new:
      next.stability = initStability(rating)
      next.difficulty = initDifficulty(rating)
      next.state = rating == .again ? .learning : .review
    case .learning, .relearning:
      if rating == .again {
        next.stability = initStability(.again)
        next.difficulty = initDifficulty(.again)
      } else {
        next.stability = nextStability(
          d: item.difficulty, s: item.stability, r: retrievability, rating: rating)
        next.difficulty = nextDifficulty(item.difficulty, rating: rating)
        next.state = .review
      }
    case .review:
      next.stability = nextStability(
        d: item.difficulty, s: item.stability, r: retrievability, rating: rating)
      next.difficulty = nextDifficulty(item.difficulty, rating: rating)
      if rating == .again {
        next.lapses += 1
        next.state = .relearning
      }
    }

    next.reps += 1
    next.elapsedDays = elapsedDays
    let interval = max(1, Int(next.stability.rounded(.toNearestOrAwayFromZero)))
    next.scheduledDays = interval
    next.lastReviewAt = now

    let nextReviewAt = Calendar.current.date(byAdding: .day, value: interval, to: now) ?? now
    return Review(item: next, nextReviewAt: nextReviewAt)
  }

  /// The wait a rating would give, like `formatWebInterval` in apps/web/src/lib/local-store.ts.
  static func intervalLabel(_ item: Item?, rating: Rating, now: Date = .now) -> String {
    let next = schedule(item ?? Item(), rating: rating, now: now).item
    if rating == .again && next.scheduledDays <= 0 { return "<1d" }
    let days = max(1, Int(next.stability.rounded(.toNearestOrAwayFromZero)))
    if days < 7 { return "\(days)d" }
    if days < 30 { return "\(Int((Double(days) / 7).rounded(.toNearestOrAwayFromZero)))w" }
    if days < 365 { return "\(Int((Double(days) / 30).rounded(.toNearestOrAwayFromZero)))mo" }
    return String(format: "%.1fy", Double(days) / 365)
  }
}
