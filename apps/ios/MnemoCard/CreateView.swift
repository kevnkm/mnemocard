import SwiftUI

/// Builds a deck by hand: a title and description, then cards
/// with a term, definition and mnemonic. Generate with AI adds cards to the draft from a topic.
struct CreateView: View {
  @Environment(DeckStore.self) private var store
  /// Called after the deck is saved.
  let onSaved: () -> Void

  @State private var title = ""
  @State private var summary = ""
  /// Where the deck is filed in the library, picked by AI generation.
  @State private var category: String?
  @State private var subject: String?
  @State private var cards = [Card.blank, Card.blank]
  @State private var showingGenerator = false
  /// The number of a card that has a definition or mnemonic but no term.
  @State private var cardMissingTerm: Int?
  @FocusState private var focus: CreateField?

  var body: some View {
    NavigationStack {
      ScrollViewReader { proxy in
        ScrollView {
          VStack(alignment: .leading, spacing: 20) {
            details
            Button {
              showingGenerator = true
            } label: {
              Label("Generate with AI", systemImage: "sparkles")
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .controlSize(.large)

            Text(cards.count == 1 ? "1 card" : "\(cards.count) cards")
              .font(.caption.weight(.heavy))
              .tracking(1.2)
              .textCase(.uppercase)
              .foregroundStyle(.secondary)
              .padding(.top, 4)

            ForEach($cards) { $card in
              CardEditor(
                number: number(of: card),
                card: $card,
                canRemove: cards.count > 1,
                focus: $focus,
                onRemove: { remove(card) })
              .id(card.id)
            }

            addCardButton(proxy)
            Button(action: save) {
              Text("Save Deck")
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(!canSave)
          }
          .padding(20)
        }
      }
      .scrollDismissesKeyboard(.interactively)
      .background(Color(.systemGroupedBackground))
      .navigationTitle("Create")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button("Done") { focus = nil }
        }
      }
      .sheet(isPresented: $showingGenerator) {
        GenerateDeckView(initialTopic: title.trimmed, onAdd: addGenerated)
      }
      .alert(
        "Card \(cardMissingTerm ?? 0) needs a term",
        isPresented: Binding(
          get: { cardMissingTerm != nil },
          set: { if !$0 { cardMissingTerm = nil } })
      ) {
        Button("OK", role: .cancel) {}
      } message: {
        Text("Add a term, or clear the card's other fields.")
      }
    }
  }

  private var details: some View {
    VStack(alignment: .leading, spacing: 6) {
      TextField("Deck title", text: $title)
        .font(.title2.weight(.heavy))
        .focused($focus, equals: .title)
        .submitLabel(.next)
        .onSubmit { focus = .summary }
      TextField("Description (optional)", text: $summary, axis: .vertical)
        .font(.subheadline)
        .foregroundStyle(.secondary)
        .focused($focus, equals: .summary)
    }
  }

  private func addCardButton(_ proxy: ScrollViewProxy) -> some View {
    Button {
      let card = Card.blank
      withAnimation { cards.append(card) }
      // Wait for the new card's fields to exist before focusing and scrolling to them.
      Task { @MainActor in
        focus = .term(card.id)
        withAnimation { proxy.scrollTo(card.id, anchor: .center) }
      }
    } label: {
      Label("Add Card", systemImage: "plus")
        .font(.body.weight(.semibold))
        .frame(maxWidth: .infinity, minHeight: 52)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .foregroundStyle(Color.accentColor)
    .overlay {
      RoundedRectangle(cornerRadius: 16, style: .continuous)
        .strokeBorder(
          Color.accentColor.opacity(0.4), style: StrokeStyle(lineWidth: 1.5, dash: [6, 4]))
    }
  }

  // MARK: - Draft

  private var canSave: Bool {
    !title.trimmed.isEmpty && cards.contains { !$0.term.trimmed.isEmpty }
  }

  private func number(of card: Card) -> Int {
    (cards.firstIndex { $0.id == card.id } ?? 0) + 1
  }

  private func remove(_ card: Card) {
    withAnimation { cards.removeAll { $0.id == card.id } }
  }

  /// Adds generated cards after the ones already written, dropping blank cards, and uses the
  /// generated title, description and library subject where the draft has none.
  private func addGenerated(_ deck: Deck) {
    if title.trimmed.isEmpty { title = deck.title }
    if summary.trimmed.isEmpty { summary = deck.summary }
    if subject?.isEmpty ?? true, deck.category != nil {
      category = deck.category
      subject = deck.subject
    }
    withAnimation { cards = cards.filter { !$0.isBlank } + deck.cards }
  }

  private func save() {
    let written = cards.map(\.trimmed).filter { !$0.isBlank }
    if let index = written.firstIndex(where: { $0.term.isEmpty }) {
      cardMissingTerm = number(of: written[index])
      return
    }
    store.add(
      Deck(
        title: title.trimmed, summary: summary.trimmed, cards: written,
        category: category, subject: subject))
    focus = nil
    title = ""
    summary = ""
    category = nil
    subject = nil
    cards = [.blank, .blank]
    onSaved()
  }
}

private enum CreateField: Hashable {
  case title
  case summary
  case term(String)
}

private struct CardEditor: View {
  let number: Int
  @Binding var card: Card
  let canRemove: Bool
  var focus: FocusState<CreateField?>.Binding
  let onRemove: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        Text("\(number)")
          .font(.caption.weight(.heavy))
          .foregroundStyle(.secondary)
        Spacer()
        if canRemove {
          Button(action: onRemove) {
            Image(systemName: "minus.circle.fill")
              .font(.title3)
              .symbolRenderingMode(.hierarchical)
              .foregroundStyle(.red)
          }
          .buttonStyle(.plain)
          .accessibilityLabel("Remove card \(number)")
        }
      }
      .frame(minHeight: 28)

      TextField("Term", text: $card.term)
        .font(.headline)
        .focused(focus, equals: .term(card.id))
        .padding(.vertical, 10)
      Divider()
      TextField("Definition", text: $card.definition, axis: .vertical)
        .padding(.vertical, 10)
      Divider()
      TextField("Mnemonic (optional)", text: $card.mnemonic, axis: .vertical)
        .padding(.vertical, 10)
    }
    .padding(.horizontal, 16)
    .padding(.top, 8)
    .padding(.bottom, 4)
    .background(
      Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 16, style: .continuous))
  }
}

extension Card {
  fileprivate static var blank: Card { Card(term: "", definition: "", mnemonic: "") }

  fileprivate var isBlank: Bool {
    term.trimmed.isEmpty && definition.trimmed.isEmpty && mnemonic.trimmed.isEmpty
  }

  fileprivate var trimmed: Card {
    Card(id: id, term: term.trimmed, definition: definition.trimmed, mnemonic: mnemonic.trimmed)
  }
}

extension String {
  fileprivate var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

#Preview {
  CreateView(onSaved: {}).environment(DeckStore()).environment(StudyStore())
}
