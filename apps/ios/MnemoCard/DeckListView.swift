import SwiftUI

struct DeckListView: View {
  @Environment(DeckStore.self) private var store
  /// Switches to the Create tab.
  let onCreate: () -> Void

  var body: some View {
    NavigationStack {
      Group {
        if store.decks.isEmpty {
          ContentUnavailableView {
            Label("No decks yet", systemImage: "rectangle.stack")
          } description: {
            Text("Write a deck yourself, or generate one from a topic or your notes.")
          } actions: {
            Button("Create a Deck", action: onCreate)
              .buttonStyle(.borderedProminent)
          }
        } else {
          List {
            ForEach(store.decks) { deck in
              NavigationLink(value: deck) {
                VStack(alignment: .leading, spacing: 4) {
                  Text(deck.title).font(.headline)
                  Text("\(deck.cards.count) cards")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                }
              }
            }
            .onDelete(perform: store.delete)
          }
        }
      }
      .navigationTitle("MnemoCard")
      .navigationDestination(for: Deck.self) { DeckDetailView(deck: $0) }
    }
  }
}

#Preview {
  DeckListView(onCreate: {}).environment(DeckStore()).environment(StudyStore())
}
