import SwiftUI

/// The app's tab bar, gated by first-run onboarding.
struct RootView: View {
  private enum AppTab: Hashable { case home, explore, create, profile }

  @Environment(DeckStore.self) private var store
  @State private var onboarding = OnboardingStore()
  @State private var tab = AppTab.home

  var body: some View {
    if onboarding.profile.onboardingCompleted {
      TabView(selection: $tab) {
        ForYouFeedView(onCreate: { tab = .create }, onExplore: { tab = .explore })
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
      .environment(onboarding)
    } else {
      OnboardingView(onboarding: onboarding, account: store.account)
    }
  }
}

#Preview {
  RootView().environment(DeckStore()).environment(StudyStore())
}
