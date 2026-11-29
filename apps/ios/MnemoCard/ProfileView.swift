import SwiftUI

/// Account summary plus links to the user's own content.
struct ProfileView: View {
  @Environment(DeckStore.self) private var store

  var body: some View {
    List {
      Section {
        HStack(spacing: 14) {
          Image(systemName: "person.crop.circle.fill")
            .font(.system(size: 44))
            .foregroundStyle(.secondary)
            .accessibilityHidden(true)
          VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.headline)
            if let subtitle {
              Text(subtitle)
                .font(.subheadline)
                .foregroundStyle(.secondary)
            }
          }
        }
        .padding(.vertical, 4)
      }

      Section {
        NavigationLink {
          MyDecksView()
        } label: {
          LabeledContent {
            Text("\(store.decks.count)")
          } label: {
            Label("My Decks", systemImage: "rectangle.stack")
          }
        }
      }
    }
    .navigationTitle("Profile")
    .navigationBarTitleDisplayMode(.inline)
  }

  private var title: String {
    guard let account = store.account else { return "Not signed in" }
    if account.isAnonymous { return "Guest" }
    return account.displayName ?? account.email ?? "Signed in"
  }

  private var subtitle: String? {
    guard let account = store.account else { return "Decks are saved on this device only." }
    if account.isAnonymous { return "ID \(account.uid.prefix(8))" }
    return account.displayName == nil ? nil : account.email
  }
}

/// Decks the user created, newest first.
struct MyDecksView: View {
  @Environment(DeckStore.self) private var store

  var body: some View {
    Group {
      if store.decks.isEmpty {
        ContentUnavailableView(
          "No decks yet",
          systemImage: "rectangle.stack",
          description: Text("Decks you generate show up here."))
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
    .navigationTitle("My Decks")
  }
}

#Preview {
  NavigationStack { ProfileView() }.environment(DeckStore())
}
