import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// Builds a deck by hand: a title and description, then cards
/// with a term, definition and mnemonic. Generate with AI adds cards to the draft from a topic,
/// and Import adds them from pasted spreadsheet rows or a CSV / TSV / text file.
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
  @State private var showingImport = false
  /// The number of a card that has a definition or mnemonic but no term.
  @State private var cardMissingTerm: Int?
  /// Card IDs currently uploading or recording media.
  @State private var busyCards: Set<String> = []
  @FocusState private var focus: CreateField?

  var body: some View {
    NavigationStack {
      if store.decks.count >= DeckStore.maxDecks {
        ContentUnavailableView(
          "Deck limit reached (\(DeckStore.maxDecks) decks)",
          systemImage: "rectangle.stack.badge.minus",
          description: Text("You can have up to \(DeckStore.maxDecks) decks at a time. Delete an existing deck in Library to create a new one."))
        .background(Color(.systemGroupedBackground))
        .navigationTitle("Create")
        .navigationBarTitleDisplayMode(.inline)
      } else {
      ScrollViewReader { proxy in
        ScrollView {
          VStack(alignment: .leading, spacing: 20) {
            details
            HStack(spacing: 12) {
              Button {
                showingGenerator = true
              } label: {
                Text("Generate with AI")
                  .font(.body.weight(.semibold))
                  .frame(maxWidth: .infinity)
              }
              Button {
                showingImport = true
              } label: {
                Text("Import")
                  .font(.body.weight(.semibold))
                  .frame(maxWidth: .infinity)
              }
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
              let cardID = card.id
              CardEditor(
                number: number(of: card),
                card: $card,
                canRemove: cards.count > 1,
                focus: $focus,
                onBusyChange: { busy in
                  if busy { busyCards.insert(cardID) } else { busyCards.remove(cardID) }
                },
                onRemove: {
                  busyCards.remove(cardID)
                  remove(card)
                })
              .id(card.id)
            }

            if cards.count < DeckStore.maxCardsPerDeck {
              addCardButton(proxy)
            }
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
      .sheet(isPresented: $showingImport) {
        ImportCardsView(
          room: DeckStore.maxCardsPerDeck - cards.filter { !$0.isBlank }.count,
          onImport: addImported)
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
    busyCards.isEmpty
      && store.decks.count < DeckStore.maxDecks
      && cards.filter { !$0.isBlank }.count <= DeckStore.maxCardsPerDeck
      && !title.trimmed.isEmpty
      && cards.contains { !$0.term.trimmed.isEmpty }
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

  /// Adds imported cards after the ones already written, dropping blank cards.
  private func addImported(_ imported: [Card]) {
    withAnimation { cards = cards.filter { !$0.isBlank } + imported }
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
  let onBusyChange: (Bool) -> Void
  let onRemove: () -> Void

  @State private var photoItem: PhotosPickerItem?
  @State private var uploadingImage = false
  @State private var uploadingAudio = false
  @State private var pickingAudioFile = false
  @State private var mediaError: String?
  @State private var recorder = AudioRecorder()
  @State private var speaker = CardSpeaker()
  @State private var sessionUploadedURLs: Set<String> = []

  private var isBusy: Bool { uploadingImage || uploadingAudio || recorder.isRecording }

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
      Divider()
      mediaBar
        .padding(.vertical, 10)
    }
    .padding(.horizontal, 16)
    .padding(.top, 8)
    .padding(.bottom, 4)
    .background(
      Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 16, style: .continuous))
    .onChange(of: isBusy) { _, busy in onBusyChange(busy) }
    .onChange(of: photoItem) { _, item in
      guard let item else { return }
      photoItem = nil
      Task { await uploadPhoto(item) }
    }
    .fileImporter(
      isPresented: $pickingAudioFile,
      allowedContentTypes: [.audio],
      allowsMultipleSelection: false
    ) { result in
      switch result {
      case .success(let urls):
        guard let url = urls.first else { return }
        Task { await uploadPickedAudio(url) }
      case .failure(let error):
        mediaError = error.localizedDescription
      }
    }
    .onDisappear {
      recorder.stop(discard: true)
      speaker.stop()
      onBusyChange(false)
    }
  }

  private var mediaBar: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        imageControl
        audioControl
        Spacer(minLength: 0)
      }
      if let mediaError {
        Text(mediaError)
          .font(.caption)
          .foregroundStyle(.red)
      }
    }
  }

  @ViewBuilder
  private var imageControl: some View {
    if uploadingImage {
      HStack(spacing: 6) {
        ProgressView().controlSize(.small)
        Text("Uploading…")
          .font(.caption.weight(.medium))
          .foregroundStyle(.secondary)
      }
      .padding(.horizontal, 10)
      .padding(.vertical, 6)
      .background(Color.primary.opacity(0.06), in: Capsule())
    } else if let urlString = card.imageUrl, let url = URL(string: urlString) {
      HStack(spacing: 6) {
        PhotosPicker(selection: $photoItem, matching: .images) {
          AsyncImage(url: url) { phase in
            switch phase {
            case .success(let image):
              image.resizable().scaledToFill()
            default:
              Color.primary.opacity(0.08)
            }
          }
          .frame(width: 34, height: 26)
          .clipShape(.rect(cornerRadius: 6, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Replace image")

        Button {
          clearImage()
        } label: {
          Image(systemName: "xmark.circle.fill")
            .font(.subheadline)
            .foregroundStyle(.secondary)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Remove image")
      }
      .padding(.horizontal, 8)
      .padding(.vertical, 4)
      .background(Color.primary.opacity(0.06), in: Capsule())
    } else {
      PhotosPicker(selection: $photoItem, matching: .images) {
        Label("Image", systemImage: "photo.badge.plus")
          .font(.caption.weight(.semibold))
          .padding(.horizontal, 10)
          .padding(.vertical, 6)
          .background(Color.primary.opacity(0.06), in: Capsule())
      }
      .buttonStyle(.plain)
    }
  }

  @ViewBuilder
  private var audioControl: some View {
    if uploadingAudio {
      HStack(spacing: 6) {
        ProgressView().controlSize(.small)
        Text("Uploading…")
          .font(.caption.weight(.medium))
          .foregroundStyle(.secondary)
      }
      .padding(.horizontal, 10)
      .padding(.vertical, 6)
      .background(Color.primary.opacity(0.06), in: Capsule())
    } else if recorder.isRecording {
      Button {
        stopAndUploadRecording()
      } label: {
        HStack(spacing: 6) {
          Circle()
            .fill(.red)
            .frame(width: 8, height: 8)
          Text(formatElapsed(recorder.elapsedSeconds))
            .font(.caption.weight(.semibold))
            .monospacedDigit()
          Image(systemName: "stop.fill")
            .font(.caption2)
        }
        .foregroundStyle(.red)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Color.red.opacity(0.12), in: Capsule())
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Stop recording")
    } else if let urlString = card.audioUrl, !urlString.isEmpty {
      let playing = speaker.speakingText == urlString
      HStack(spacing: 6) {
        Button {
          speaker.playAudio(urlString: urlString, toggle: true)
        } label: {
          Label(playing ? "Stop" : "Audio", systemImage: playing ? "stop.fill" : "play.fill")
            .font(.caption.weight(.semibold))
            .foregroundStyle(Color.accentColor)
        }
        .buttonStyle(.plain)

        Button {
          clearAudio()
        } label: {
          Image(systemName: "xmark.circle.fill")
            .font(.subheadline)
            .foregroundStyle(.secondary)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Remove audio")
      }
      .padding(.horizontal, 10)
      .padding(.vertical, 6)
      .background(Color.accentColor.opacity(0.12), in: Capsule())
    } else {
      Menu {
        Button {
          Task { await startRecording() }
        } label: {
          Label("Record audio", systemImage: "mic")
        }
        Button {
          pickingAudioFile = true
        } label: {
          Label("Choose audio file", systemImage: "folder")
        }
      } label: {
        Label("Audio", systemImage: "waveform")
          .font(.caption.weight(.semibold))
          .padding(.horizontal, 10)
          .padding(.vertical, 6)
          .background(Color.primary.opacity(0.06), in: Capsule())
      }
      .buttonStyle(.plain)
    }
  }

  private func formatElapsed(_ sec: Int) -> String {
    String(format: "%d:%02d", sec / 60, sec % 60)
  }

  private func uploadPhoto(_ item: PhotosPickerItem) async {
    mediaError = nil
    uploadingImage = true
    defer { uploadingImage = false }
    do {
      guard let data = try await item.loadTransferable(type: Data.self) else {
        throw MediaStorageError.invalidImage
      }
      let url = try await MediaStorage.uploadImage(data)
      if let old = card.imageUrl, old != url, sessionUploadedURLs.remove(old) != nil {
        Task { await MediaStorage.deleteIfOwned(urlString: old) }
      }
      sessionUploadedURLs.insert(url)
      card.imageUrl = url
    } catch {
      mediaError = error.localizedDescription
    }
  }

  private func startRecording() async {
    mediaError = nil
    speaker.stop()
    do {
      try await recorder.start()
    } catch {
      mediaError = error.localizedDescription
    }
  }

  private func stopAndUploadRecording() {
    guard let tempURL = recorder.stop(discard: false) else { return }
    Task {
      mediaError = nil
      uploadingAudio = true
      defer {
        uploadingAudio = false
        try? FileManager.default.removeItem(at: tempURL)
      }
      do {
        let url = try await MediaStorage.uploadAudio(fileURL: tempURL)
        if let old = card.audioUrl, old != url, sessionUploadedURLs.remove(old) != nil {
          Task { await MediaStorage.deleteIfOwned(urlString: old) }
        }
        sessionUploadedURLs.insert(url)
        card.audioUrl = url
      } catch {
        mediaError = error.localizedDescription
      }
    }
  }

  private func uploadPickedAudio(_ url: URL) async {
    mediaError = nil
    uploadingAudio = true
    defer { uploadingAudio = false }
    let accessed = url.startAccessingSecurityScopedResource()
    defer { if accessed { url.stopAccessingSecurityScopedResource() } }
    do {
      let uploaded = try await MediaStorage.uploadAudio(fileURL: url)
      if let old = card.audioUrl, old != uploaded, sessionUploadedURLs.remove(old) != nil {
        Task { await MediaStorage.deleteIfOwned(urlString: old) }
      }
      sessionUploadedURLs.insert(uploaded)
      card.audioUrl = uploaded
    } catch {
      mediaError = error.localizedDescription
    }
  }

  private func clearImage() {
    if let old = card.imageUrl, sessionUploadedURLs.remove(old) != nil {
      Task { await MediaStorage.deleteIfOwned(urlString: old) }
    }
    card.imageUrl = nil
    mediaError = nil
  }

  private func clearAudio() {
    speaker.stop()
    if let old = card.audioUrl, sessionUploadedURLs.remove(old) != nil {
      Task { await MediaStorage.deleteIfOwned(urlString: old) }
    }
    card.audioUrl = nil
    mediaError = nil
  }
}

extension Card {
  fileprivate static var blank: Card { Card(term: "", definition: "", mnemonic: "") }

  fileprivate var isBlank: Bool {
    term.trimmed.isEmpty
      && definition.trimmed.isEmpty
      && mnemonic.trimmed.isEmpty
      && (imageUrl?.trimmed.isEmpty ?? true)
      && (audioUrl?.trimmed.isEmpty ?? true)
  }

  fileprivate var trimmed: Card {
    Card(
      id: id,
      term: term.trimmed,
      definition: definition.trimmed,
      mnemonic: mnemonic.trimmed,
      imageUrl: imageUrl?.trimmed.isEmpty == true ? nil : imageUrl?.trimmed,
      audioUrl: audioUrl?.trimmed.isEmpty == true ? nil : audioUrl?.trimmed)
  }
}

extension String {
  fileprivate var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

#Preview {
  CreateView(onSaved: {}).environment(DeckStore()).environment(StudyStore())
}
