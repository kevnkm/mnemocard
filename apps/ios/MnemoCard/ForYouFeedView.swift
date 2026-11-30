import SwiftUI

enum ForYouFeedSource {
  case personal
  case recommended

  var badge: String {
    switch self {
    case .personal: "Your deck"
    case .recommended: "For you"
    }
  }
}

struct ForYouFeedItem: Identifiable {
  let id: String
  let card: Card
  let deck: Deck
  let icon: String
  let source: ForYouFeedSource

  var faces: [CardFace] {
    card.faces(deck.labels ?? CardLabels(), langs: deck.langs)
  }
}

/// Round-robin interleave across groups so one big deck doesn't dominate the feed.
private func interleave<T>(_ groups: [[T]]) -> [T] {
  let longest = groups.map(\.count).max() ?? 0
  var out: [T] = []
  for i in 0..<longest {
    for group in groups where i < group.count {
      out.append(group[i])
    }
  }
  return out
}

/// Builds a mixed "For You" feed:
/// personal cards interleaved across your decks, mixed with recommended community cards.
private func buildForYouFeed(personalDecks: [Deck], communityDecks: [CommunityDeck])
  -> [ForYouFeedItem]
{
  let maxFeedItems = 60
  let maxPersonalPerDeck = 12
  let maxRecommendedPerDeck = 4

  let personalIDs = Set(personalDecks.map(\.id))

  let personalGroups: [[ForYouFeedItem]] = personalDecks.map { deck in
    let labels = deck.labels ?? CardLabels()
    let icon = deck.icon ?? "📚"
    return deck.cards
      .filter { !$0.faces(labels).isEmpty }
      .prefix(maxPersonalPerDeck)
      .map { card in
        ForYouFeedItem(
          id: "personal:\(deck.id):\(card.id)",
          card: card,
          deck: deck,
          icon: icon,
          source: .personal
        )
      }
  }
  let personal = interleave(personalGroups)

  let recommendedGroups: [[ForYouFeedItem]] = communityDecks
    .filter { !personalIDs.contains($0.deck.id) }
    .map { entry in
      let labels = entry.deck.labels ?? CardLabels()
      return entry.deck.cards
        .filter { !$0.faces(labels).isEmpty }
        .prefix(maxRecommendedPerDeck)
        .map { card in
          ForYouFeedItem(
            id: "recommended:\(entry.deck.id):\(card.id)",
            card: card,
            deck: entry.deck,
            icon: entry.icon,
            source: .recommended
          )
        }
    }
  let recommended = interleave(recommendedGroups)

  return Array(interleave([personal, recommended]).prefix(maxFeedItems))
}

/// Reels-style "For You" flashcard feed on Home.
struct ForYouFeedView: View {
  @Environment(DeckStore.self) private var store
  let onCreate: () -> Void
  let onExplore: () -> Void

  @State private var communityDecks: [CommunityDeck] = []
  @State private var loadingCommunity = false
  @State private var feed: [ForYouFeedItem] = []
  @State private var builtSignature = ""
  @State private var selectedDeck: Deck?

  @State private var index = 0
  @State private var faceByCard: [Int: Int] = [:]
  @State private var offset: CGFloat = 0
  @State private var faceProgress: CGFloat = 0
  @State private var dragAxis: Axis?
  @State private var faceSteps = 0
  @State private var faceAtDragStart: CGFloat = 0
  @State private var speaker = CardSpeaker()

  private static let cardGap: CGFloat = 16
  private static let advanceDistance: CGFloat = 72
  private static let flickVelocity: CGFloat = 500
  private static let flickMinDistance: CGFloat = 20
  private static let rubberBand: CGFloat = 0.2

  private var count: Int { feed.count }
  private var faceIndex: Int { faceByCard[index] ?? 0 }
  private var faceCount: Int { index < count ? feed[index].faces.count : 0 }

  private var deckSignature: String {
    let local = store.decks.map { "\($0.id):\($0.cards.count)" }.joined(separator: "|")
    let remote = communityDecks.map { "\($0.id):\($0.deck.cards.count)" }.joined(separator: "|")
    return "\(local)#\(remote)"
  }

  var body: some View {
    NavigationStack {
      VStack(spacing: 0) {
        topBar
        if loadingCommunity && feed.isEmpty {
          ProgressView("Loading your feed…")
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if feed.isEmpty {
          ContentUnavailableView {
            Label("Your feed is empty", systemImage: "sparkles")
          } description: {
            Text("Create a deck or explore the library to fill your For You feed.")
          } actions: {
            HStack(spacing: 12) {
              Button("Create a Deck", action: onCreate)
                .buttonStyle(.borderedProminent)
              Button("Explore", action: onExplore)
                .buttonStyle(.bordered)
            }
          }
        } else {
          GeometryReader { reel(size: $0.size) }
            .padding(.horizontal, 12)
            .padding(.bottom, 12)
        }
      }
      .background(Color(.systemGroupedBackground))
      .toolbar(.hidden, for: .navigationBar)
      .navigationDestination(item: $selectedDeck) { DeckDetailView(deck: $0) }
      .sensoryFeedback(.impact(weight: .light), trigger: index)
      .sensoryFeedback(.selection, trigger: faceSteps)
      .task { await loadCommunityIfNeeded() }
      .onAppear { syncFeedIfNeeded() }
      .onDisappear { speaker.stop() }
      .onChange(of: deckSignature) { _, _ in syncFeedIfNeeded() }
    }
  }

  // MARK: - Top Bar

  private var topBar: some View {
    HStack(spacing: 10) {
      HStack(spacing: 6) {
        Image(systemName: "sparkles")
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Color.accentColor)
        Text("For You")
          .font(.title3.weight(.bold))
      }
      Spacer()
      if !feed.isEmpty {
        Text("\(min(index + 1, count)) / \(count)")
          .font(.caption.weight(.bold))
          .monospacedDigit()
          .foregroundStyle(.secondary)
      }
      Button {
        Task { await refreshFeed() }
      } label: {
        Image(systemName: "arrow.clockwise")
          .font(.subheadline.weight(.semibold))
          .frame(width: 34, height: 34)
          .background(Color.primary.opacity(0.06), in: .circle)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Refresh feed")
    }
    .padding(.horizontal, 16)
    .padding(.top, 8)
    .padding(.bottom, 10)
  }

  // MARK: - Reel

  private func reel(size: CGSize) -> some View {
    let stride = size.height + Self.cardGap
    let visible = Array(max(0, index - 1)...min(count, index + 1))
    return ZStack {
      ForEach(visible, id: \.self) { slot in
        Group {
          if slot == count {
            FeedEndCard(count: count) {
              Task { await refreshFeed() }
            }
          } else {
            let item = feed[slot]
            ReelCard(
              faces: item.faces,
              progress: slot == index ? faceProgress : CGFloat(faceByCard[slot] ?? 0),
              speakingText: slot == index ? speaker.speakingText : nil,
              onSpeak: { face in
                speaker.speak(text: face.text, label: face.label, lang: face.lang, toggle: true)
              },
              badge: item.source.badge,
              deckFooter: (
                icon: item.icon,
                title: item.deck.title,
                onOpen: {
                  speaker.stop()
                  selectedDeck = item.deck
                }
              )
            )
          }
        }
        .frame(width: size.width, height: size.height)
        .offset(y: CGFloat(slot - index) * stride + offset)
        .allowsHitTesting(slot == index)
      }
    }
    .frame(width: size.width, height: size.height)
    .clipped()
    .contentShape(.rect)
    .gesture(drag(width: size.width))
    .onTapGesture { location in
      stepFace(by: location.x < size.width / 2 ? -1 : 1)
    }
    .accessibilityElement(children: .contain)
    .accessibilityAction(named: "Next card") { move(by: 1) }
    .accessibilityAction(named: "Previous card") { move(by: -1) }
    .accessibilityAction(named: "Next side") { stepFace(by: 1) }
    .accessibilityAction(named: "Previous side") { stepFace(by: -1) }
  }

  // MARK: - Data

  private func loadCommunityIfNeeded() async {
    guard CommunityDecks.isAvailable, communityDecks.isEmpty else {
      syncFeedIfNeeded()
      return
    }
    loadingCommunity = true
    defer { loadingCommunity = false }
    do {
      let page = try await CommunityDecks.latest()
      communityDecks = page.decks
    } catch {
      // Fall back silently to local decks when offline or unconfigured.
    }
    syncFeedIfNeeded()
  }

  private func syncFeedIfNeeded() {
    guard deckSignature != builtSignature else { return }
    builtSignature = deckSignature
    feed = buildForYouFeed(personalDecks: store.decks, communityDecks: communityDecks)
    if index > feed.count {
      index = 0
      faceProgress = 0
      faceByCard = [:]
    }
  }

  private func refreshFeed() async {
    if CommunityDecks.isAvailable {
      if let page = try? await CommunityDecks.latest() {
        communityDecks = page.decks
      }
    }
    builtSignature = deckSignature
    let next = buildForYouFeed(personalDecks: store.decks, communityDecks: communityDecks)
    withAnimation(.easeInOut(duration: 0.25)) {
      feed = next
      index = 0
      offset = 0
      faceProgress = 0
      faceByCard = [:]
    }
  }

  // MARK: - Gestures

  private func drag(width: CGFloat) -> some Gesture {
    DragGesture(minimumDistance: 10)
      .onChanged { value in
        let translation = value.translation
        if dragAxis == nil {
          let sideways = abs(translation.width) > abs(translation.height)
          dragAxis = sideways && faceCount > 1 ? .horizontal : .vertical
          faceAtDragStart = faceProgress
        }
        if dragAxis == .vertical {
          offset = pulledOffset(translation.height)
        } else {
          faceProgress = pulledFace(faceAtDragStart - translation.width / width)
        }
      }
      .onEnded { value in
        if dragAxis == .vertical {
          endVerticalDrag(value)
        } else {
          endSidewaysDrag(value, width: width)
        }
        dragAxis = nil
      }
  }

  private func pulledOffset(_ translation: CGFloat) -> CGFloat {
    let atLimit = translation > 0 ? index == 0 : index == count
    return atLimit ? translation * Self.rubberBand : translation
  }

  private func pulledFace(_ raw: CGFloat) -> CGFloat {
    let last = CGFloat(max(faceCount - 1, 0))
    if raw < 0 { return raw * 0.22 }
    if raw > last { return last + (raw - last) * 0.22 }
    return raw
  }

  private func endVerticalDrag(_ value: DragGesture.Value) {
    let pull = value.translation.height
    let velocity = value.velocity.height
    if pull < 0,
      -pull >= Self.advanceDistance
        || (-velocity >= Self.flickVelocity && -pull >= Self.flickMinDistance)
    {
      move(by: 1)
    } else if pull > 0, pull >= Self.advanceDistance || velocity >= Self.flickVelocity {
      move(by: -1)
    } else {
      withAnimation(.easeOut(duration: 0.14)) { offset = 0 }
    }
  }

  private func endSidewaysDrag(_ value: DragGesture.Value, width: CGFloat) {
    let last = max(faceCount - 1, 0)
    let start = min(max(Int(faceAtDragStart.rounded()), 0), last)
    let distance = value.translation.width
    let velocity = value.velocity.width
    let threshold = min(44, width * 0.16)
    var target = min(max(Int(faceProgress.rounded()), 0), last)
    if ((distance < -threshold && velocity <= 220) || velocity < -380) && start < last {
      target = start + 1
    } else if ((distance > threshold && velocity >= -220) || velocity > 380) && start > 0 {
      target = start - 1
    }
    showFace(target)
  }

  private func move(by step: Int) {
    let target = index + step
    guard (0...count).contains(target) else {
      withAnimation(.easeOut(duration: 0.14)) { offset = 0 }
      return
    }
    speaker.stop()
    withAnimation(.easeOut(duration: 0.2)) {
      index = target
      offset = 0
      faceProgress = 0
      faceByCard[target] = 0
    }
  }

  private func stepFace(by step: Int) {
    guard faceCount > 1 else { return }
    let target = min(max(faceIndex + step, 0), faceCount - 1)
    if target != faceIndex { showFace(target) }
  }

  private func showFace(_ target: Int) {
    if target != faceIndex { faceSteps += 1 }
    faceByCard[index] = target
    withAnimation(.easeOut(duration: 0.185)) { faceProgress = CGFloat(target) }
  }
}

private struct FeedEndCard: View {
  let count: Int
  let onRefresh: () -> Void

  var body: some View {
    VStack(spacing: 16) {
      Image(systemName: "sparkles")
        .font(.system(size: 32, weight: .bold))
        .foregroundStyle(.white)
        .frame(width: 80, height: 80)
        .background(Color.accentColor, in: .rect(cornerRadius: 26, style: .continuous))
        .accessibilityHidden(true)
      Text("You're all caught up")
        .font(.title2.bold())
      Text(count == 1 ? "You went through 1 card in your feed." : "You went through all \(count) cards in your feed.")
        .foregroundStyle(.secondary)
      Button("Refresh Feed", action: onRefresh)
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .padding(.top, 4)
    }
    .multilineTextAlignment(.center)
    .padding(28)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(
      Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 30, style: .continuous)
    )
    .overlay {
      RoundedRectangle(cornerRadius: 30, style: .continuous)
        .strokeBorder(Color.primary.opacity(0.07))
    }
  }
}

#Preview {
  ForYouFeedView(onCreate: {}, onExplore: {}).environment(DeckStore()).environment(StudyStore())
}
