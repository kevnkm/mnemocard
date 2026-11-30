import SwiftUI
import UniformTypeIdentifiers

/// Imports cards from pasted spreadsheet rows or a CSV / TSV / text file, previews them,
/// then hands them to the deck editor.
struct ImportCardsView: View {
  @Environment(\.dismiss) private var dismiss
  /// How many more cards fit in the deck.
  let room: Int
  /// Receives the imported cards; they join the draft.
  let onImport: ([Card]) -> Void

  @State private var text = ""
  @State private var hasHeader = false
  @State private var pickingFile = false
  @State private var fileError: String?

  /// How many parsed cards the preview shows before "+N more".
  private let previewCount = 5

  private var parsed: (cards: [Card], skipped: Int) {
    CardImport.cards(from: CardImport.parse(text, skipHeader: hasHeader))
  }

  var body: some View {
    let parsed = parsed
    let tooMany = parsed.cards.count > room
    NavigationStack {
      Form {
        Section {
          TextField("perro, dog, mnemonic", text: $text, axis: .vertical)
            .lineLimit(5...12)
            .font(.callout.monospaced())
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
          Button {
            pickingFile = true
          } label: {
            Label("Choose File", systemImage: "doc")
          }
          Toggle("First row is a header", isOn: $hasHeader)
        } footer: {
          VStack(alignment: .leading, spacing: 4) {
            Text(
              "Paste rows from a spreadsheet, or choose a CSV, TSV or text file. Each row becomes a card: term, definition, then an optional mnemonic, separated by tabs, commas or semicolons."
            )
            if let fileError {
              Text(fileError).foregroundStyle(.red)
            }
          }
        }

        if !parsed.cards.isEmpty || parsed.skipped > 0 {
          Section {
            ForEach(parsed.cards.prefix(previewCount)) { card in
              VStack(alignment: .leading, spacing: 4) {
                Text(card.term).font(.headline)
                if !card.definition.isEmpty {
                  Text(card.definition)
                }
                if !card.mnemonic.isEmpty {
                  Text(card.mnemonic).font(.callout).foregroundStyle(.secondary)
                }
              }
            }
          } header: {
            Text("Preview")
          } footer: {
            VStack(alignment: .leading, spacing: 4) {
              if parsed.cards.count > previewCount {
                let more = parsed.cards.count - previewCount
                Text(more == 1 ? "+1 more card" : "+\(more) more cards")
              }
              if parsed.skipped > 0 {
                Text(
                  parsed.skipped == 1
                    ? "1 row has no term and will be skipped."
                    : "\(parsed.skipped) rows have no term and will be skipped.")
              }
              if tooMany {
                Text(
                  "The deck has room for \(room) more cards (limit \(DeckStore.maxCardsPerDeck)). Remove some rows to import."
                )
                .foregroundStyle(.red)
              }
            }
          }
        }
      }
      .navigationTitle("Import Cards")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          Button(parsed.cards.isEmpty ? "Import" : "Import \(parsed.cards.count)") {
            onImport(parsed.cards)
            dismiss()
          }
          .disabled(parsed.cards.isEmpty || tooMany)
        }
      }
      .fileImporter(
        isPresented: $pickingFile,
        allowedContentTypes: [.commaSeparatedText, .tabSeparatedText, .plainText, .text],
        allowsMultipleSelection: false
      ) { result in
        fileError = nil
        do {
          guard let url = try result.get().first else { return }
          text = try CardImport.readFile(url)
        } catch {
          fileError = error.localizedDescription
        }
      }
    }
  }
}

#Preview {
  ImportCardsView(room: 100, onImport: { _ in })
}
