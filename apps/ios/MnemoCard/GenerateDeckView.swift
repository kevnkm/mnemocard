import SwiftUI

/// Generates cards from a topic or notes, then hands them to the deck editor.
struct GenerateDeckView: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(OnboardingStore.self) private var onboarding: OnboardingStore?
  /// Receives the generated deck; its cards join the draft.
  let onAdd: (Deck) -> Void

  @State private var topic: String
  @State private var cardCount = 10
  @State private var isGenerating = false
  @State private var result: (deck: Deck, response: HybridResponse)?
  @State private var errorMessage: String?

  private let ai = HybridAI.shared

  /// `initialTopic` starts the topic field, usually with the draft's title.
  init(initialTopic: String = "", onAdd: @escaping (Deck) -> Void) {
    _topic = State(initialValue: initialTopic)
    self.onAdd = onAdd
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Topic or study notes", text: $topic, axis: .vertical)
            .lineLimit(3...8)
          Stepper("\(cardCount) cards", value: $cardCount, in: 10...50, step: 10)
            .disabled(isGenerating)
        } footer: {
          if cardCount >= 20 {
            Label("Generating 20+ cards takes noticeably longer.", systemImage: "exclamationmark.triangle")
              .foregroundStyle(.orange)
          }
        }

        Section {
          Button {
            Task { await generate() }
          } label: {
            HStack {
              Text(isGenerating ? "Generating…" : "Generate")
              if isGenerating {
                Spacer()
                ProgressView()
              }
            }
          }
          .disabled(isGenerating || topic.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } footer: {
          Text(statusText)
        }

        if let errorMessage {
          Section { Text(errorMessage).foregroundStyle(.red) }
        }

        if let result {
          Section {
            ForEach(result.deck.cards) { card in
              VStack(alignment: .leading, spacing: 4) {
                Text(card.term).font(.headline)
                Text(card.definition)
                if !card.mnemonic.isEmpty {
                  Text(card.mnemonic).font(.callout).foregroundStyle(.secondary)
                }
              }
            }
          } header: {
            Text(result.deck.title)
          } footer: {
            VStack(alignment: .leading, spacing: 4) {
              if let notice = DeckPrompt.blankNotice(result.deck.cards) {
                Text(notice)
              }
              Label(
                "\(result.response.runtimeLabel) · \(result.response.latency.formatted(.units(allowed: [.seconds, .milliseconds], width: .narrow)))",
                systemImage: result.response.source == .onDevice ? "iphone" : "cloud")
            }
          }
        }
      }
      .navigationTitle("Generate with AI")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          Button("Add") {
            if let deck = result?.deck { onAdd(deck) }
            dismiss()
          }
          .disabled(result == nil)
        }
      }
    }
  }

  private var statusText: String {
    switch (ai.onDeviceStatus, ai.isCloudConfigured) {
    case (.available, _): "Runs on-device with Apple Intelligence."
    case (let status, true): "\(status.message) Using Gemini in the cloud instead."
    case (let status, false): status.message
    }
  }

  private func generate() async {
    isGenerating = true
    errorMessage = nil
    defer { isGenerating = false }
    let topic = topic
    let prompt = DeckPrompt.generate(
      topic: topic, cardCount: cardCount, interests: onboarding?.profile.interests ?? [])
    do {
      // Models, the on-device one especially, now and then reply with broken JSON or no
      // usable cards. That rarely happens twice in a row, so ask once more.
      for attempt in 1...DeckPrompt.attempts {
        let response = try await ai.generate(prompt: prompt, instructions: DeckPrompt.instructions)
        do {
          result = (try DeckPrompt.parse(response.text, topic: topic), response)
          return
        } catch let error as DeckPrompt.ParseError where attempt < DeckPrompt.attempts {
          print("[HybridAI] Deck reply \(attempt) of \(DeckPrompt.attempts) was unusable: \(error)")
        }
      }
    } catch {
      errorMessage = error.localizedDescription
    }
  }
}

#Preview {
  GenerateDeckView { _ in }
}
