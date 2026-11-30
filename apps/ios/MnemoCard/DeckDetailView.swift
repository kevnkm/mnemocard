import SwiftUI

/// A deck's detail page: its title, source and description, Study
/// and Test buttons, then every card. Home, My Decks and Explore all open decks here.
struct DeckDetailView: View {
  let deck: Deck
  @Environment(DeckStore.self) private var store
  @Environment(StudyStore.self) private var study
  /// The due cards when Review was tapped, fixed so reviewing doesn't reshuffle the session.
  @State private var reviewDeck: Deck?
  @State private var speaker = CardSpeaker()

  /// Studied cards whose next FSRS review has come.
  private var dueCards: [Card] { study.dueCards(in: deck) }

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 12) {
        header
        ForEach(deck.cards) { card in
          CardTile(
            card: card,
            labels: deck.labels ?? CardLabels(),
            playingAudioURL: speaker.speakingText,
            onToggleAudio: { url in speaker.playAudio(urlString: url, toggle: true) })
        }
      }
      .padding(.horizontal, 20)
      .padding(.top, 8)
      .padding(.bottom, 40)
    }
    .background(Color(.systemGroupedBackground))
    .navigationBarTitleDisplayMode(.inline)
    .navigationDestination(item: $reviewDeck) { DeckView(deck: $0) }
    .onDisappear { speaker.stop() }
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(deck.icon ?? "🧠")
          .font(.title2)
          .accessibilityHidden(true)
        Text(deck.title)
          .font(.title2.weight(.heavy))
      }

      HStack(spacing: 10) {
        Label(source.title, systemImage: source.symbol)
        Rectangle()
          .fill(Color.primary.opacity(0.15))
          .frame(width: 1, height: 13)
          .accessibilityHidden(true)
        Text(deck.cards.count == 1 ? "1 card" : "\(deck.cards.count) cards")
        if !dueCards.isEmpty {
          Text("\(dueCards.count) due")
            .foregroundStyle(Color.accentColor)
        }
      }
      .font(.footnote.weight(.semibold))
      .foregroundStyle(.secondary)

      if !deck.summary.isEmpty {
        Text(deck.summary)
          .font(.subheadline)
          .foregroundStyle(.secondary)
      }

      HStack(spacing: 8) {
        NavigationLink {
          DeckView(deck: deck)
        } label: {
          Label("Study", systemImage: "play.fill")
        }
        .buttonStyle(CapsuleButtonStyle(filled: true))
        .disabled(deck.cards.isEmpty)

        NavigationLink {
          TestView(deck: deck)
        } label: {
          Label("Test", systemImage: "trophy")
        }
        .buttonStyle(CapsuleButtonStyle(filled: false))
        .disabled(TestQuestion.testable(deck.cards).isEmpty)
      }
      .padding(.top, 4)

      if !dueCards.isEmpty {
        Button {
          reviewDeck = dueDeck
        } label: {
          Label(
            dueCards.count == 1 ? "Review 1 due card" : "Review \(dueCards.count) due cards",
            systemImage: "clock.arrow.circlepath")
        }
        .buttonStyle(CapsuleButtonStyle(filled: false))
      }

      Divider()
        .padding(.vertical, 8)
    }
  }

  /// The deck narrowed to its due cards, most overdue first.
  private var dueDeck: Deck {
    var due = deck
    due.cards = dueCards
    return due
  }

  /// Where the deck comes from, shown under its title.
  private var source: (title: String, symbol: String) {
    if store.decks.contains(where: { $0.id == deck.id }) {
      return ("Your deck", "person.crop.circle")
    }
    return deck.isOfficial == true ? ("Official", "checkmark.seal") : ("Community", "person.2")
  }
}

/// One card: its term, definition and notes, and a mnemonic made for the learner on request.
private struct CardTile: View {
  let card: Card
  let labels: CardLabels
  var playingAudioURL: String? = nil
  var onToggleAudio: ((String) -> Void)? = nil
  @Environment(StudyStore.self) private var study
  @Environment(OnboardingStore.self) private var onboarding: OnboardingStore?
  @State private var isGenerating = false
  @State private var errorMessage: String?

  private var personal: String? { study.mnemonics[card.id] }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if !card.term.isEmpty {
        MathText(text: card.term, isLatex: labels.term.isLatexLabel, style: .title3, weight: .bold)
      }
      if let imageUrl = card.imageUrl, let url = URL(string: imageUrl) {
        AsyncImage(url: url) { phase in
          if case .success(let image) = phase {
            image
              .resizable()
              .scaledToFit()
              .frame(maxWidth: .infinity, maxHeight: 180, alignment: .leading)
              .clipShape(.rect(cornerRadius: 12, style: .continuous))
              .padding(.top, 4)
          }
        }
      }
      if let audioUrl = card.audioUrl, !audioUrl.isEmpty, let onToggleAudio {
        let isPlaying = playingAudioURL == audioUrl
        Button {
          onToggleAudio(audioUrl)
        } label: {
          Label(isPlaying ? "Stop audio" : "Play audio", systemImage: isPlaying ? "stop.fill" : "play.fill")
            .font(.caption.weight(.semibold))
            .foregroundStyle(Color.accentColor)
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(Color.accentColor.opacity(0.12), in: Capsule())
        }
        .buttonStyle(.plain)
        .padding(.top, 4)
      }
      if !card.definition.isEmpty {
        MathText(
          text: card.definition, isLatex: labels.definition.isLatexLabel, style: .subheadline,
          secondary: true)
      }
      if !card.mnemonic.isEmpty {
        MathText(text: card.mnemonic, style: .footnote, secondary: true)
      }
      if let personal {
        Text(personal)
          .font(.footnote)
          .foregroundStyle(.primary)
          .padding(10)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(Color.accentColor.opacity(0.1), in: .rect(cornerRadius: 12, style: .continuous))
          .padding(.top, 4)
      }
      if let errorMessage {
        Text(errorMessage)
          .font(.caption)
          .foregroundStyle(.red)
      }
      if !card.definition.isEmpty {
        HStack(spacing: 12) {
          Button {
            Task { await generate() }
          } label: {
            if isGenerating {
              ProgressView().controlSize(.small)
            } else {
              Text(personal == nil ? "Make my mnemonic" : "New mnemonic")
            }
          }
          .disabled(isGenerating)
          if personal != nil, !isGenerating {
            Button("Remove", role: .destructive) { study.setMnemonic(nil, for: card.id) }
          }
        }
        .font(.footnote.weight(.semibold))
        .buttonStyle(.borderless)
        .padding(.top, 4)
      }
    }
    .multilineTextAlignment(.leading)
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(20)
    .background(
      Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 20, style: .continuous)
    )
    .overlay {
      RoundedRectangle(cornerRadius: 20, style: .continuous)
        .strokeBorder(Color.primary.opacity(0.06))
    }
    .accessibilityElement(children: .contain)
  }

  /// Asks for a mnemonic built around the learner's onboarding interests.
  private func generate() async {
    isGenerating = true
    errorMessage = nil
    defer { isGenerating = false }
    do {
      let text = try await HybridAI.shared.cardMnemonic(
        term: card.term, definition: card.definition,
        interests: onboarding?.profile.interests ?? [])
      study.setMnemonic(text, for: card.id)
    } catch {
      errorMessage = error.localizedDescription
    }
  }
}

/// The deck page's Study and Test buttons: a filled capsule and an outlined one.
struct CapsuleButtonStyle: ButtonStyle {
  let filled: Bool

  func makeBody(configuration: Configuration) -> some View {
    CapsuleLabel(label: configuration.label, filled: filled, isPressed: configuration.isPressed)
  }

  private struct CapsuleLabel: View {
    let label: Configuration.Label
    let filled: Bool
    let isPressed: Bool
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
      label
        .font(.subheadline.weight(.bold))
        .frame(maxWidth: .infinity, minHeight: 46)
        .foregroundStyle(filled ? Color.white : Color.accentColor)
        .background {
          if filled {
            Capsule().fill(Color.accentColor)
          } else {
            Capsule().strokeBorder(Color.accentColor, lineWidth: 1.5)
          }
        }
        .contentShape(.capsule)
        .opacity(isEnabled ? (isPressed ? 0.8 : 1) : 0.4)
    }
  }
}

#Preview {
  NavigationStack {
    DeckDetailView(
      deck: Deck(
        title: "Spanish basics",
        summary: "Everyday words to get started.",
        cards: [
          Card(term: "hola", definition: "hello", mnemonic: "Wave and say 'hola'."),
          Card(term: "gato", definition: "cat", mnemonic: ""),
        ]))
  }
  .environment(DeckStore())
  .environment(StudyStore())
}
