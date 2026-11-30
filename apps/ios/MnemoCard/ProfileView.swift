import SwiftUI

/// Account summary plus links to the user's own content.
struct ProfileView: View {
  @Environment(DeckStore.self) private var store
  @Environment(OnboardingStore.self) private var onboarding
  @State private var authBusy = false
  @State private var authError: String?
  @AppStorage(ScrollSensitivity.storageKey) private var scrollSensitivity = ScrollSensitivity.defaultValue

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

        if onboarding.isFirebaseConfigured && (store.account == nil || store.account?.isAnonymous == true) {
          Button {
            Task {
              authBusy = true
              authError = nil
              defer { authBusy = false }
              do {
                _ = try await onboarding.signInWithGoogle()
              } catch {
                authError = "Sign-in was cancelled or failed."
              }
            }
          } label: {
            HStack {
              Label("Sign in with Google", systemImage: "person.crop.circle.badge.checkmark")
              Spacer()
              if authBusy { ProgressView() }
            }
          }
          .disabled(authBusy)
        }
        if let authError {
          Text(authError)
            .font(.caption)
            .foregroundStyle(.red)
        }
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

      Section {
        VStack(alignment: .leading, spacing: 8) {
          LabeledContent("Scroll sensitivity") {
            Text(ScrollSensitivity.label(scrollSensitivity))
              .monospacedDigit()
          }
          Slider(
            value: $scrollSensitivity,
            in: ScrollSensitivity.range,
            step: ScrollSensitivity.step
          ) {
            Text("Scroll sensitivity")
          } minimumValueLabel: {
            Text("Low").font(.caption).foregroundStyle(.secondary)
          } maximumValueLabel: {
            Text("High").font(.caption).foregroundStyle(.secondary)
          }
          .accessibilityValue(ScrollSensitivity.label(scrollSensitivity))
        }
        .padding(.vertical, 2)
      } header: {
        Text("Swiping")
      } footer: {
        Text("Higher sensitivity lets a shorter, slower swipe move to the next or previous card.")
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
  NavigationStack { ProfileView() }
    .environment(DeckStore()).environment(StudyStore())
    .environment(OnboardingStore())
}
