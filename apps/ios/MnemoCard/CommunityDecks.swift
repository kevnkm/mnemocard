import FirebaseCore
import FirebaseFirestore
import Foundation
import Observation

/// A deck from the shared `decks/{deckId}` collection, with the emoji the web app shows beside it.
struct CommunityDeck: Identifiable {
  let deck: Deck
  let icon: String
  /// The library category's label, when the deck has a known one.
  let category: String?
  var id: String { deck.id }

  init?(_ snapshot: DocumentSnapshot) {
    guard let data = snapshot.data(), let deck = Deck(id: snapshot.documentID, firestoreData: data)
    else { return nil }
    self.deck = deck
    let icon = data["icon"] as? String ?? ""
    self.icon = icon.isEmpty ? "📚" : icon
    let categoryID = data["category"] as? String
    category = LibraryCategory.all.first { $0.id == categoryID }?.label
  }
}

/// Mirrors LIBRARY_CATEGORIES in packages/core/src/constants.ts.
struct LibraryCategory: Identifiable {
  let id: String
  let label: String
  let emoji: String

  static let all = [
    LibraryCategory(id: "languages", label: "Languages", emoji: "🗣️"),
    LibraryCategory(id: "science", label: "Science", emoji: "🔬"),
    LibraryCategory(id: "exams", label: "Exams", emoji: "🎓"),
    LibraryCategory(id: "math", label: "Math", emoji: "📐"),
    LibraryCategory(id: "humanities", label: "Humanities", emoji: "🏛️"),
    LibraryCategory(id: "other", label: "Other", emoji: "✨"),
  ]
}

/// Read-only queries against `decks/{deckId}`, matching apps/web/src/lib/cloud-decks.ts.
/// Security rules only allow list queries with a limit of 25 or fewer.
enum CommunityDecks {
  static let pageSize = 20

  static var isAvailable: Bool { FirebaseApp.app() != nil }

  private static var collection: CollectionReference {
    Firestore.firestore().collection("decks")
  }

  /// Newest decks first. Pass the previous page's cursor to continue.
  static func latest(after cursor: DocumentSnapshot? = nil) async throws
    -> (decks: [CommunityDeck], cursor: DocumentSnapshot?, hasMore: Bool)
  {
    var query = collection.order(by: "createdAt", descending: true)
    if let cursor { query = query.start(afterDocument: cursor) }
    let documents = try await query.limit(to: pageSize).getDocuments().documents
    return (
      documents.compactMap(CommunityDeck.init), documents.last ?? cursor,
      documents.count == pageSize
    )
  }

  static func search(token: String) async throws -> [CommunityDeck] {
    try await fetch(collection.whereField("searchKeywords", arrayContains: token))
  }

  static func inCategory(_ category: String) async throws -> [CommunityDeck] {
    try await fetch(collection.whereField("category", isEqualTo: category))
  }

  /// The first word of a search, normalized like `buildDeckSearchKeywords` in
  /// packages/core/src/deck-sync.ts, or nil when it is too short to search for.
  static func searchToken(_ text: String) -> String? {
    guard let word = text.lowercased().split(whereSeparator: \.isWhitespace).first else {
      return nil
    }
    let token = word.replacingOccurrences(
      of: "[^\\p{L}\\p{N}]+", with: "", options: .regularExpression)
    return token.count < 2 ? nil : String(token.prefix(12))
  }

  private static func fetch(_ query: Query) async throws -> [CommunityDeck] {
    try await query.limit(to: pageSize).getDocuments().documents.compactMap(CommunityDeck.init)
  }
}

/// Explore's results, kept per filter so going back to a category or the latest list shows it
/// again without refetching.
@Observable
final class ExploreModel {
  enum Filter: Hashable {
    case latest
    case category(String)
    case search(String)
  }

  enum Phase {
    case loading
    case loaded([CommunityDeck])
    case failed
  }

  /// Whether the latest list has another page to load.
  private(set) var hasMore = false
  private var phases: [Filter: Phase] = [:]

  @ObservationIgnored private var cursor: DocumentSnapshot?
  @ObservationIgnored private var inFlight: Set<Filter> = []
  @ObservationIgnored private var loadingMore = false

  func phase(for filter: Filter) -> Phase { phases[filter] ?? .loading }

  /// Fetches a filter's decks unless they're already loaded. `force` refetches them, keeping
  /// what's shown if that fails.
  func load(_ filter: Filter, force: Bool = false) async {
    if inFlight.contains(filter) { return }
    if case .loaded = phases[filter] {
      if !force { return }
    } else {
      phases[filter] = .loading
    }
    inFlight.insert(filter)
    defer { inFlight.remove(filter) }
    do {
      let decks: [CommunityDeck]
      switch filter {
      case .latest:
        let page = try await CommunityDecks.latest()
        cursor = page.cursor
        hasMore = page.hasMore
        decks = page.decks
      case .category(let id):
        decks = try await CommunityDecks.inCategory(id)
      case .search(let token):
        decks = try await CommunityDecks.search(token: token)
        // Only the current search's results are worth keeping.
        for case .search(let other) in phases.keys where other != token {
          phases[.search(other)] = nil
        }
      }
      phases[filter] = .loaded(decks)
    } catch {
      print("[Firestore] Loading community decks failed: \(error)")
      if case .loaded = phases[filter] { return }
      phases[filter] = .failed
    }
  }

  /// Appends the next page of the latest list.
  func loadMore() async {
    guard hasMore, !loadingMore, let cursor, case .loaded = phases[.latest] else { return }
    loadingMore = true
    defer { loadingMore = false }
    do {
      let page = try await CommunityDecks.latest(after: cursor)
      guard case .loaded(let current) = phases[.latest] else { return }
      let known = Set(current.map(\.id))
      phases[.latest] = .loaded(current + page.decks.filter { !known.contains($0.id) })
      self.cursor = page.cursor
      hasMore = page.hasMore
    } catch {
      print("[Firestore] Loading more community decks failed: \(error)")
    }
  }
}
