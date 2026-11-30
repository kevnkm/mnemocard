import Foundation

/// Cards from pasted spreadsheet rows or a CSV / TSV / text file, one row per card:
/// term, definition, then mnemonic. Matches `parseImportText` in packages/core/src/import-cards.ts.
enum CardImport {
  /// The largest file read for import, in bytes.
  static let maxFileBytes = 1_000_000
  /// Term, definition and mnemonic; later cells are ignored.
  static let columns = 3

  /// The delimiter of the first non-blank line: tab, then semicolon, then comma.
  static func detectDelimiter(_ text: String) -> Unicode.Scalar {
    let firstLine =
      text.split(whereSeparator: \.isNewline)
      .first { !$0.trimmingCharacters(in: .whitespaces).isEmpty } ?? ""
    let count = { (ch: Character) in firstLine.filter { $0 == ch }.count }
    if count("\t") > 0 { return "\t" }
    if count(";") > count(",") { return ";" }
    return ","
  }

  /// RFC 4180 style parsing: quoted cells may hold the delimiter, newlines and doubled
  /// quotes (""), and a quote inside unquoted text is kept as is. Handles LF and CRLF, strips a
  /// leading BOM, and drops rows with no text.
  static func parseDelimited(_ text: String, delimiter: Unicode.Scalar) -> [[String]] {
    // Scalars, not Characters: "\r\n" is a single Character in Swift.
    var scalars = Array(text.unicodeScalars)
    if scalars.first == "\u{FEFF}" { scalars.removeFirst() }
    var rows: [[String]] = []
    var row: [String] = []
    var cell = String.UnicodeScalarView()
    var inQuotes = false

    func endRow() {
      row.append(String(cell))
      rows.append(row)
      row = []
      cell = String.UnicodeScalarView()
    }

    var i = 0
    while i < scalars.count {
      let ch = scalars[i]
      let next = i + 1 < scalars.count ? scalars[i + 1] : nil
      if inQuotes {
        if ch == "\"" && next == "\"" {
          cell.append("\"")
          i += 1
        } else if ch == "\"" {
          inQuotes = false
        } else {
          cell.append(ch)
        }
      } else if ch == "\"" && String(cell).trimmingCharacters(in: .whitespaces).isEmpty {
        // Only a quote that opens a cell quotes it; one inside text is kept, as in 5'11".
        inQuotes = true
      } else if ch == delimiter {
        row.append(String(cell))
        cell = String.UnicodeScalarView()
      } else if ch == "\r" && next == "\n" {
        endRow()
        i += 1
      } else if ch == "\n" || ch == "\r" {
        endRow()
      } else {
        cell.append(ch)
      }
      i += 1
    }
    if !cell.isEmpty || !row.isEmpty { endRow() }

    return rows.filter { $0.contains { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } }
  }

  /// Rows of trimmed cells, without blank rows or trailing empty cells, at most `columns` wide.
  static func parse(_ text: String, skipHeader: Bool) -> [[String]] {
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return [] }
    let rows = parseDelimited(text, delimiter: detectDelimiter(text)).map { row in
      var cells = row.prefix(columns).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      while cells.last?.isEmpty == true { cells.removeLast() }
      return cells
    }
    return (skipHeader ? Array(rows.dropFirst()) : rows).filter { !$0.isEmpty }
  }

  /// Cards from parsed rows. Rows without a term can't be saved, so they're skipped and counted.
  static func cards(from rows: [[String]]) -> (cards: [Card], skipped: Int) {
    var cards: [Card] = []
    var skipped = 0
    for row in rows {
      let term = row.first ?? ""
      if term.isEmpty {
        skipped += 1
        continue
      }
      cards.append(
        Card(
          term: term,
          definition: row.count > 1 ? row[1] : "",
          mnemonic: row.count > 2 ? row[2] : ""))
    }
    return (cards, skipped)
  }

  /// A text file's contents: UTF-8, falling back to Windows Latin-1 for older spreadsheet exports.
  static func readFile(_ url: URL) throws -> String {
    let accessed = url.startAccessingSecurityScopedResource()
    defer { if accessed { url.stopAccessingSecurityScopedResource() } }
    let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
    guard size <= maxFileBytes else { throw CardImportError.fileTooLarge }
    let data = try Data(contentsOf: url)
    guard let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .windowsCP1252)
    else { throw CardImportError.unreadable }
    return text
  }
}

enum CardImportError: LocalizedError {
  case fileTooLarge
  case unreadable

  var errorDescription: String? {
    switch self {
    case .fileTooLarge: "That file is too large. Choose one under 1 MB."
    case .unreadable: "Couldn't read that file."
    }
  }
}
