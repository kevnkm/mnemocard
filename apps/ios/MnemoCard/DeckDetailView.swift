import SwiftUI

/// A deck's page, like the deck screen in monic-app: its title, source and description, Study
/// and Test buttons, then every card. Home, My Decks and Explore all open decks here.
struct DeckDetailView: View {
  let deck: Deck
  @Environment(DeckStore.self) private var store

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 12) {
        header
        ForEach(deck.cards) { CardTile(card: $0, labels: deck.labels ?? CardLabels()) }
      }
      .padding(.horizontal, 20)
      .padding(.top, 8)
      .padding(.bottom, 40)
    }
    .background(Color(.systemGroupedBackground))
    .navigationBarTitleDisplayMode(.inline)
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

      Divider()
        .padding(.vertical, 8)
    }
  }

  /// Where the deck comes from, shown under its title.
  private var source: (title: String, symbol: String) {
    if store.decks.contains(where: { $0.id == deck.id }) {
      return ("Your deck", "person.crop.circle")
    }
    return deck.isOfficial == true ? ("Official", "checkmark.seal") : ("Community", "person.2")
  }
}

/// One card: its term, definition and notes.
private struct CardTile: View {
  let card: Card
  let labels: CardLabels

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      MathText(text: card.term, isLatex: labels.term.isLatexLabel, style: .title3, weight: .bold)
      if !card.definition.isEmpty {
        MathText(
          text: card.definition, isLatex: labels.definition.isLatexLabel, style: .subheadline,
          secondary: true)
      }
      if !card.mnemonic.isEmpty {
        MathText(text: card.mnemonic, style: .footnote, secondary: true)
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
    .accessibilityElement(children: .combine)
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
}
