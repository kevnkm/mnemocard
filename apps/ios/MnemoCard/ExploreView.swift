import SwiftUI

/// Browse decks people have published to `decks/{deckId}`. Read-only: decks open in the
/// flashcard viewer but can't be saved or edited from here.
struct ExploreView: View {
  @State private var model = ExploreModel()
  @State private var searchText = ""
  @State private var category: String?

  private var filter: ExploreModel.Filter {
    if let token = CommunityDecks.searchToken(searchText) { return .search(token) }
    if let category { return .category(category) }
    return .latest
  }

  private var isSearching: Bool {
    if case .search = filter { true } else { false }
  }

  var body: some View {
    NavigationStack {
      Group {
        if CommunityDecks.isAvailable {
          results
        } else {
          ContentUnavailableView(
            "Explore is unavailable", systemImage: "icloud.slash",
            description: Text("This build isn't connected to MnemoCard's cloud."))
        }
      }
      .navigationTitle("Explore")
      .navigationBarTitleDisplayMode(.inline)
      .navigationDestination(for: Deck.self) { DeckDetailView(deck: $0) }
    }
  }

  /// A scroll view rather than a List, so the category chips can run edge to edge and still
  /// scroll with the decks (and with the large title when it stretches).
  private var results: some View {
    ScrollView {
      LazyVStack(spacing: 0) {
        if !isSearching {
          categoryPicker.padding(.bottom, 16)
        }
        if case .loaded(let decks) = model.phase(for: filter), !decks.isEmpty {
          ForEach(decks.indices, id: \.self) { position in
            DeckRow(
              entry: decks[position],
              isFirst: position == 0,
              isLast: position == decks.count - 1)
          }
          .padding(.horizontal, Self.margin)
          if filter == .latest && model.hasMore {
            ProgressView()
              .padding(.vertical, 20)
              .task { await model.loadMore() }
          }
        }
      }
      .padding(.top, 4)
      .padding(.bottom, 24)
    }
    .background(Color(.systemGroupedBackground))
    .overlay { status }
    .searchable(text: $searchText, prompt: "Search decks")
    .refreshable { await model.load(filter, force: true) }
    .task(id: filter) {
      if isSearching {
        // Wait for typing to pause before querying.
        try? await Task.sleep(for: .milliseconds(300))
        if Task.isCancelled { return }
      }
      await model.load(filter)
    }
  }

  /// Lines the chips and the deck card up with the other tabs' inset lists.
  fileprivate static let margin: CGFloat = 16

  /// Loading, error and empty states, shown over the empty list.
  @ViewBuilder private var status: some View {
    switch model.phase(for: filter) {
    case .loading:
      ProgressView()
    case .failed:
      ContentUnavailableView {
        Label("Couldn't load decks", systemImage: "wifi.exclamationmark")
      } description: {
        Text("Check your connection and try again.")
      } actions: {
        Button("Try Again") { Task { await model.load(filter, force: true) } }
      }
    case .loaded(let decks) where decks.isEmpty:
      if isSearching {
        ContentUnavailableView.search(text: searchText)
      } else {
        ContentUnavailableView(
          "No decks yet", systemImage: "rectangle.stack",
          description: Text("Nobody has published a deck here yet."))
      }
    case .loaded:
      EmptyView()
    }
  }

  private var categoryPicker: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        CategoryChip(title: "All", isSelected: category == nil) { category = nil }
        ForEach(LibraryCategory.all) { item in
          CategoryChip(title: "\(item.emoji) \(item.label)", isSelected: category == item.id) {
            category = item.id
          }
        }
      }
      .padding(.horizontal, Self.margin)
    }
  }
}

private struct CategoryChip: View {
  let title: String
  let isSelected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(title)
        .font(.subheadline.weight(.medium))
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .foregroundStyle(isSelected ? Color.white : Color.primary)
        .background(
          isSelected ? AnyShapeStyle(Color.accentColor) : AnyShapeStyle(.fill.tertiary),
          in: .capsule)
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }
}

/// One row of the rounded deck card. The first and last rows round the card's corners.
private struct DeckRow: View {
  let entry: CommunityDeck
  let isFirst: Bool
  let isLast: Bool

  private static let iconSize: CGFloat = 48
  private static let spacing: CGFloat = 14

  var body: some View {
    NavigationLink(value: entry.deck) {
      HStack(spacing: Self.spacing) {
        Text(entry.icon)
          .font(.title2)
          .frame(width: Self.iconSize, height: Self.iconSize)
          .background(.fill.tertiary, in: .rect(cornerRadius: 12))
          .accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 3) {
          Text(entry.deck.title)
            .font(.headline)
            .foregroundStyle(.primary)
            .lineLimit(2)
          if !entry.deck.summary.isEmpty {
            Text(entry.deck.summary)
              .font(.subheadline)
              .foregroundStyle(.secondary)
              .lineLimit(2)
          }
          Text(details)
            .font(.caption)
            .foregroundStyle(.secondary)
        }
        .multilineTextAlignment(.leading)
        Spacer(minLength: 0)
        Image(systemName: "chevron.right")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(.tertiary)
          .accessibilityHidden(true)
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)
      .contentShape(.rect)
    }
    .buttonStyle(RowButtonStyle())
    .background(Color(.secondarySystemGroupedBackground))
    .overlay(alignment: .bottom) {
      if !isLast {
        Divider().padding(.leading, 16 + Self.iconSize + Self.spacing)
      }
    }
    .clipShape(shape)
  }

  /// Matches the corner radius of the inset lists on the other tabs.
  private var shape: UnevenRoundedRectangle {
    let radius: CGFloat = 10
    return UnevenRoundedRectangle(
      topLeadingRadius: isFirst ? radius : 0,
      bottomLeadingRadius: isLast ? radius : 0,
      bottomTrailingRadius: isLast ? radius : 0,
      topTrailingRadius: isFirst ? radius : 0,
      style: .continuous)
  }

  private var details: String {
    let cards = entry.deck.cards.count
    let count = cards == 1 ? "1 card" : "\(cards) cards"
    return [count, entry.category].compactMap { $0 }.joined(separator: " · ")
  }
}

/// Highlights a row while it's pressed, like a List row.
private struct RowButtonStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .background(configuration.isPressed ? Color(.systemGray4) : .clear)
  }
}

#Preview {
  ExploreView()
}
