import Foundation
import Observation

/// One card's review history, like `LocalCardProgress` in apps/web/src/lib/local-store.ts.
struct CardProgress: Codable, Hashable {
  var deckID: String
  var item: SRS.Item
  var nextReviewAt: Date

  func isDue(at now: Date = .now) -> Bool { nextReviewAt <= now }
}

/// Keeps what studying produces on this device: each card's FSRS progress and the mnemonics
/// generated for the learner. Both live in local JSON files keyed by card id, as the web app
/// keeps progress in local storage.
@Observable
final class StudyStore {
  private(set) var progress: [String: CardProgress] = [:]
  /// Mnemonics generated for this learner, by card id.
  private(set) var mnemonics: [String: String] = [:]

  @ObservationIgnored private let progressURL: URL
  @ObservationIgnored private let mnemonicsURL: URL

  init(directory: URL? = nil) {
    let directory =
      directory
      ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    progressURL = directory.appending(path: "progress.json")
    mnemonicsURL = directory.appending(path: "mnemonics.json")
    progress = Self.load(progressURL) ?? [:]
    mnemonics = Self.load(mnemonicsURL) ?? [:]
  }

  // MARK: - Reviews

  /// Schedules the card's next review from this rating.
  @discardableResult
  func record(deckID: String, cardID: String, rating: SRS.Rating, now: Date = .now) -> CardProgress
  {
    let review = SRS.schedule(progress[cardID]?.item ?? SRS.Item(), rating: rating, now: now)
    let next = CardProgress(deckID: deckID, item: review.item, nextReviewAt: review.nextReviewAt)
    progress[cardID] = next
    Self.save(progress, to: progressURL)
    return next
  }

  func intervalLabel(cardID: String, rating: SRS.Rating) -> String {
    SRS.intervalLabel(progress[cardID]?.item, rating: rating)
  }

  /// Cards studied before whose next review has come.
  func dueCards(in deck: Deck, now: Date = .now) -> [Card] {
    deck.cards
      .filter { progress[$0.id]?.isDue(at: now) == true }
      .sorted { progress[$0.id]!.nextReviewAt < progress[$1.id]!.nextReviewAt }
  }

  /// Cards never studied.
  func newCards(in deck: Deck) -> [Card] {
    deck.cards.filter { progress[$0.id] == nil }
  }

  // MARK: - Mnemonics

  func setMnemonic(_ text: String?, for cardID: String) {
    let trimmed = text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    mnemonics[cardID] = trimmed.isEmpty ? nil : trimmed
    Self.save(mnemonics, to: mnemonicsURL)
  }

  // MARK: - Files

  private static func load<T: Decodable>(_ url: URL) -> T? {
    guard let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(T.self, from: data)
  }

  private static func save<T: Encodable>(_ value: T, to url: URL) {
    do {
      try FileManager.default.createDirectory(
        at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
      try JSONEncoder().encode(value).write(to: url, options: .atomic)
    } catch {
      print("[MnemoCard] Failed to save \(url.lastPathComponent): \(error)")
    }
  }
}

extension Card {
  /// The card's faces plus the learner's own mnemonic, when one was generated.
  func faces(_ labels: CardLabels, langs: CardLanguages?, personalMnemonic: String?) -> [CardFace] {
    var faces = faces(labels, langs: langs)
    if let personalMnemonic, !personalMnemonic.isEmpty {
      faces.append(CardFace(label: "Your mnemonic", text: personalMnemonic, lang: nil))
    }
    return faces
  }
}
