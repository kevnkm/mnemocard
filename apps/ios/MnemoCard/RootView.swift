import SwiftUI

/// The app's tab bar.
struct RootView: View {
  private enum AppTab: Hashable { case home, explore, create, profile }

  @State private var tab = AppTab.home

  var body: some View {
    TabView(selection: $tab) {
      DeckListView { tab = .create }
        .tabItem { Label("Home", systemImage: "house") }
        .tag(AppTab.home)
      ExploreView()
        .tabItem { Label("Explore", systemImage: "safari") }
        .tag(AppTab.explore)
      // Show the new deck where it lands.
      CreateView { tab = .home }
        .tabItem { Label("Create", systemImage: "plus.circle") }
        .tag(AppTab.create)
      NavigationStack {
        ProfileView()
          .navigationDestination(for: Deck.self) { DeckDetailView(deck: $0) }
      }
      .tabItem { Label("Profile", systemImage: "person.crop.circle") }
      .tag(AppTab.profile)
    }
  }
}

#Preview {
  RootView().environment(DeckStore())
}
