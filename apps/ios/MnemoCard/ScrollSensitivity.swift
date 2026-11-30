import Foundation

/// How readily a swipe changes cards in the reels, set in Profile and stored on this device.
/// Mirrors SCROLL_SENSITIVITY_* in @mnemocard/core: a higher value lets shorter, slower
/// swipes move to the next or previous card.
enum ScrollSensitivity {
  static let storageKey = "scrollSensitivity"
  static let range: ClosedRange<Double> = 0.5...2
  static let step = 0.25
  static let defaultValue = 1.0

  /// Clamps a stored value into range and onto the slider's steps.
  static func normalized(_ value: Double) -> Double {
    guard value.isFinite else { return defaultValue }
    let clamped = min(max(value, range.lowerBound), range.upperBound)
    return (clamped / step).rounded() * step
  }

  /// "1×", "1.25×", …
  static func label(_ value: Double) -> String {
    normalized(value).formatted(.number.precision(.fractionLength(0...2))) + "×"
  }
}
