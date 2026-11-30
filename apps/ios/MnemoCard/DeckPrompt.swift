import Foundation

/// Mirrors `buildGenerateDeckPrompt` in packages/ai/src/prompts.ts.
enum DeckPrompt {
  static let instructions =
    "You are MnemoCard, an expert learning-science and mnemonic tutor. Reply with a single valid JSON object only: no markdown fences, no commentary."

  /// Requests per generation: the first, plus one more if its reply is unusable.
  static let attempts = 2

  static func generate(topic: String, cardCount: Int, interests: [String] = []) -> String {
    let interests = interests.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    let hooks =
      interests.isEmpty
      ? "Use vivid, concrete everyday imagery for memory hooks."
      : "Set every memory hook in a scene from one of the learner's interests (\(interests.prefix(8).joined(separator: ", "))), varying which one across cards. A sound-alike or wordplay can be part of the hook, but the scene must come from an interest."
    let library = OnboardingCatalog.subjectCategories
      .map { "- \($0.id): \($0.subjects.joined(separator: ", "))" }
      .joined(separator: "\n")
    // Without the rules, models pack a definition and a memory hook into the term
    // ("Tempo: Speed [like running]") or write the definition as a mnemonic.
    return """
      Generate a flashcard study deck of exactly \(cardCount) cards in English.
      Each card's "content" has exactly 3 entries, in this order: the term, a concise clear definition, and a one-sentence vivid mnemonic.
      Rules:
      - Each entry holds only what it describes, as plain text with no brackets, labels, markdown or notes meant for another entry.
      - The term holds only the term itself, with no definition or explanation.
      - Memory hooks, imagery and analogies go only in the mnemonic; the definition states facts plainly.
      \(hooks)
      Pick the most specific "category" and "subject" from this library (category: its subjects), using the ids exactly as written:
      \(library)
      Decks teaching a language's words, phrases, or grammar go under "languages" with that language as "subject" (e.g. Japanese travel vocabulary -> "languages" / "japanese").
      If a category fits but no subject does, set "subject" to "". Use "other" / "other" only when nothing in the library fits.
      Return ONLY valid JSON matching this exact structure (no markdown fences):
      {
        "title": "Short engaging deck title",
        "description": "One-sentence summary of what the deck teaches",
        "category": "<category id>",
        "subject": "<subject id, or empty>",
        "cards": [
          { "content": ["Term", "Definition", "Mnemonic"] }
        ]
      }

      Topic or study notes:
      \(topic.trimmingCharacters(in: .whitespacesAndNewlines))
      """
  }

  private struct Output: Decodable {
    struct GeneratedCard: Decodable { var content: [String] }
    var title: String?
    var description: String?
    var category: String?
    var subject: String?
    var cards: [GeneratedCard]
  }

  struct ParseError: LocalizedError {
    var errorDescription: String? { "The model's reply wasn't a valid deck. Try again." }
  }

  static func parse(_ text: String, topic: String) throws -> Deck {
    guard let start = text.firstIndex(of: "{"), let end = text.lastIndex(of: "}"), start < end,
      let output = try? JSONDecoder().decode(Output.self, from: Data(text[start...end].utf8))
    else { throw ParseError() }

    let cards = output.cards.compactMap { card -> Card? in
      let fields = card.content.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      guard let term = fields.first, !term.isEmpty else { return nil }
      return Card(
        term: term,
        definition: fields.count > 1 ? fields[1] : "",
        mnemonic: fields.count > 2 ? fields[2] : "")
    }
    guard !cards.isEmpty else { throw ParseError() }

    let title = output.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let placement = placeInLibrary(category: output.category, subject: output.subject)
    return Deck(
      title: title.isEmpty ? topic : title,
      summary: output.description ?? "",
      cards: cards,
      category: placement?.category ?? "other",
      subject: placement?.subject ?? "other")
  }

  /// Says which sides the generated cards left blank, e.g. "Left blank: Mnemonic (2 of 5 cards).",
  /// or nil when every card is complete.
  static func blankNotice(_ cards: [Card]) -> String? {
    let blanks = [
      ("Definition", cards.filter { $0.definition.isEmpty }.count),
      ("Mnemonic", cards.filter { $0.mnemonic.isEmpty }.count),
    ]
    .filter { $0.1 > 0 }
    .map { name, count in count == cards.count ? name : "\(name) (\(count) of \(cards.count) cards)" }
    return blanks.isEmpty ? nil : "Left blank: \(blanks.joined(separator: ", "))."
  }

  // MARK: - Library placement, as `normalizeGeneratedDeck` does on the web.

  /// A library id as a model might write it: "Music Theory", "music_theory", "Other > Music Theory" → "music-theory".
  static func libraryID(_ value: String?) -> String {
    guard let value else { return "" }
    let last = value.components(separatedBy: CharacterSet(charactersIn: ">›/")).last ?? ""
    return last.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      .replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
      .trimmingCharacters(in: CharacterSet(charactersIn: "-"))
  }

  /// Matches what the model wrote to the library's own ids. A known subject decides the
  /// category, even one written in the category field; otherwise a known category is kept
  /// with no subject.
  static func placeInLibrary(category: String?, subject: String?) -> (category: String, subject: String)? {
    let catalog = OnboardingCatalog.subjectCategories
    for value in [subject, category] {
      let id = libraryID(value)
      if !id.isEmpty, id != "other", let match = catalog.first(where: { $0.subjects.contains(id) }) {
        return (match.id, id)
      }
    }
    let id = libraryID(category)
    guard !id.isEmpty,
      let match = catalog.first(where: { $0.id == id || libraryID($0.label) == id })
    else { return nil }
    return (match.id, match.id == "other" ? "other" : "")
  }
}
