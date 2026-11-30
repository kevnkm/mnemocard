import FirebaseAuth
import Foundation

/// The Firebase user behind the decks. Anonymous until a sign-in provider is linked.
struct Account: Equatable {
  var uid: String
  var displayName: String?
  var email: String?
  var isAnonymous: Bool

  init(_ user: User) {
    uid = user.uid
    displayName = user.displayName
    email = user.email
    isAnonymous = user.isAnonymous
  }
}

enum CardFaceKind: Hashable {
  case text
  case image
  case audio
}

struct CardFace: Hashable {
  let label: String
  let text: String
  let lang: String?
  var kind: CardFaceKind = .text
}

struct Card: Identifiable, Codable, Hashable {
  var id = UUID().uuidString
  var term: String
  var definition: String
  var mnemonic: String
  var imageUrl: String? = nil
  var audioUrl: String? = nil

  /// The sides a card steps through: term, optional image/audio, then definition and notes.
  func faces(_ labels: CardLabels, langs: CardLanguages? = nil) -> [CardFace] {
    var result: [CardFace] = []
    if !term.isEmpty {
      result.append(CardFace(label: labels.term, text: term, lang: langs?.term, kind: .text))
    }
    if let imageUrl, !imageUrl.isEmpty {
      result.append(CardFace(label: "Image", text: imageUrl, lang: nil, kind: .image))
    }
    if let audioUrl, !audioUrl.isEmpty {
      result.append(CardFace(label: "Audio", text: audioUrl, lang: nil, kind: .audio))
    }
    if !definition.isEmpty {
      result.append(
        CardFace(label: labels.definition, text: definition, lang: langs?.definition, kind: .text))
    }
    if !mnemonic.isEmpty {
      result.append(CardFace(label: labels.notes, text: mnemonic, lang: langs?.notes, kind: .text))
    }
    return result
  }
}

/// What a deck calls each side of its cards, from its field labels.
struct CardLabels: Codable, Hashable {
  var term = "Term"
  var definition = "Definition"
  var notes = "Mnemonics"
}

/// Optional BCP-47 language hints per card side, from Firestore `fieldConfigs`.
struct CardLanguages: Codable, Hashable {
  var term: String?
  var definition: String?
  var notes: String?
}

extension String {
  /// Whether this field label marks a field holding one LaTeX expression, like
  /// `toFieldLabelId(label) === 'latex'` in the web app.
  var isLatexLabel: Bool { lowercased() == "latex" }
}

struct Deck: Identifiable, Codable, Hashable {
  var id = UUID().uuidString
  var title: String
  var summary: String
  var cards: [Card]
  /// The library category id (`LIBRARY_CATEGORIES` in packages/core); nil means "other".
  var category: String?
  /// One of the category's subject ids; nil or "" when none fits.
  var subject: String?
  /// Set for decks read from Firestore; generated decks use the default labels.
  var labels: CardLabels?
  /// Optional per-side language hints read from Firestore `fieldConfigs`.
  var langs: CardLanguages?
  /// The deck's emoji, for decks read from Firestore.
  var icon: String?
  /// Whether MnemoCard publishes the deck, for decks read from Firestore.
  var isOfficial: Bool?
  /// ISO 8601 strings, matching the web app's StudyDeck.
  var createdAt = Deck.timestamp()
  var updatedAt = Deck.timestamp()

  static func timestamp(_ date: Date = .now) -> String {
    date.formatted(.iso8601.year().month().day().time(includingFractionalSeconds: true))
  }
}

// MARK: - Firestore

/// Decks are stored in the same shape as `StudyDeck` in packages/core/src/types.ts,
/// with cards as [term, definition, mnemonic].
extension Deck {
  init?(id: String, firestoreData data: [String: Any]) {
    guard let title = data["title"] as? String, let rawCards = data["cards"] as? [[String: Any]]
    else { return nil }
    self.id = id
    self.title = title
    summary = data["description"] as? String ?? ""
    createdAt = data["createdAt"] as? String ?? Deck.timestamp()
    updatedAt = data["updatedAt"] as? String ?? createdAt
    icon = (data["icon"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    isOfficial = data["isOfficial"] as? Bool
    category = data["category"] as? String
    subject = data["subject"] as? String
    let layout = FieldLayout(data["fieldConfigs"] as? [[String: Any]] ?? [])
    labels = layout.labels
    langs = layout.langs
    cards = rawCards.compactMap { card in
      guard let faces = layout.faces(card["content"] as? [String] ?? []) else { return nil }
      return Card(
        id: card["id"] as? String ?? UUID().uuidString,
        term: faces.term,
        definition: faces.definition,
        mnemonic: faces.notes,
        imageUrl: faces.imageUrl,
        audioUrl: faces.audioUrl)
    }
  }

  var firestoreData: [String: Any] {
    let hasImage = cards.contains { !($0.imageUrl ?? "").isEmpty }
    let hasAudio = cards.contains { !($0.audioUrl ?? "").isEmpty }
    var configs: [[String: Any]] = [
      ["label": "term", "type": "text", "lang": "en", "role": "subject"],
      ["label": "definition", "type": "text", "lang": "en", "role": "target"],
      ["label": "mnemonics", "type": "text", "lang": "en", "role": "none"],
    ]
    if hasImage {
      configs.append(["label": "image", "type": "image", "lang": "en", "role": "none"])
    }
    if hasAudio {
      configs.append(["label": "audio", "type": "audio", "lang": "en", "role": "none"])
    }
    return [
      "title": title,
      "description": summary,
      "icon": "🧠",
      "color": "#FF7060",
      "category": category ?? "other",
      "subject": subject ?? "",
      "tags": [category ?? "other"],
      "fieldConfigs": configs,
      "cards": cards.enumerated().map { index, card in
        var content = [card.term, card.definition, card.mnemonic]
        if hasImage { content.append(card.imageUrl ?? "") }
        if hasAudio { content.append(card.audioUrl ?? "") }
        return [
          "id": card.id,
          "deckId": id,
          "content": content,
          "orderIndex": index,
          "mnemonic": NSNull(),
          "createdAt": createdAt,
          "updatedAt": updatedAt,
        ] as [String: Any]
      },
      "isOfficial": false,
      "inMyDecks": true,
      "createdAt": createdAt,
      "updatedAt": updatedAt,
    ]
  }
}

/// Which of a deck's fields hold each card's term (the `subject` field), definition (the
/// `target` field), notes (other text fields), and optional image/audio URLs, like
/// `buildSkimFaces` in packages/core/src/skim.ts.
private struct FieldLayout {
  let fields: [[String: Any]]
  let subject: Int
  let target: Int

  init(_ fields: [[String: Any]]) {
    self.fields = fields
    let roles = (0..<max(fields.count, 2)).map { index in
      (index < fields.count ? fields[index]["role"] as? String : nil)
        ?? (index == 0 ? "subject" : index == 1 ? "target" : "none")
    }
    let subject = roles.firstIndex(of: "subject") ?? 0
    self.subject = subject
    target =
      roles.indices.first { $0 != subject && roles[$0] == "target" } ?? (subject == 0 ? 1 : 0)
  }

  var labels: CardLabels {
    let notes = fields.indices
      .filter { $0 != subject && $0 != target && isText($0) }
      .compactMap(label)
    var labels = CardLabels()
    if let term = label(subject) { labels.term = term }
    if let definition = label(target) { labels.definition = definition }
    if !notes.isEmpty { labels.notes = notes.joined(separator: " · ") }
    return labels
  }

  func faces(_ content: [String])
    -> (term: String, definition: String, notes: String, imageUrl: String?, audioUrl: String?)?
  {
    let count = max(fields.count, content.count, 2)
    let text = (0..<count).map { index -> String in
      guard isText(index), index < content.count else { return "" }
      return content[index].trimmingCharacters(in: .whitespacesAndNewlines)
    }
    let imageUrl = (0..<count).compactMap { index -> String? in
      guard fieldType(index) == "image", index < content.count else { return nil }
      let v = content[index].trimmingCharacters(in: .whitespacesAndNewlines)
      return v.isEmpty ? nil : v
    }.first
    let audioUrl = (0..<count).compactMap { index -> String? in
      guard fieldType(index) == "audio", index < content.count else { return nil }
      let v = content[index].trimmingCharacters(in: .whitespacesAndNewlines)
      return v.isEmpty ? nil : v
    }.first
    var term = text[subject]
    var definition = text[target]
    if term.isEmpty { (term, definition) = (definition, "") }
    guard !term.isEmpty || imageUrl != nil || audioUrl != nil else { return nil }
    let notes = text.indices
      .filter { $0 != subject && $0 != target && !text[$0].isEmpty }
      .map { text[$0] }
    return (term, definition, notes.joined(separator: "\n"), imageUrl, audioUrl)
  }

  var langs: CardLanguages {
    let notesLang = fields.indices
      .first { $0 != subject && $0 != target && isText($0) }
      .flatMap(lang)
    return CardLanguages(term: lang(subject), definition: lang(target), notes: notesLang)
  }

  private func fieldType(_ index: Int) -> String {
    guard index < fields.count else { return "text" }
    return fields[index]["type"] as? String ?? "text"
  }

  private func isText(_ index: Int) -> Bool {
    fieldType(index) == "text"
  }

  private func label(_ index: Int) -> String? {
    guard index < fields.count, let label = fields[index]["label"] as? String, !label.isEmpty
    else { return nil }
    return label
  }

  private func lang(_ index: Int) -> String? {
    guard index < fields.count, let lang = fields[index]["lang"] as? String, !lang.isEmpty
    else { return nil }
    return lang
  }
}
