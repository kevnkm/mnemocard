package com.mnemocard.app

import android.content.Context
import android.net.Uri

/**
 * Cards from pasted spreadsheet rows or a CSV / TSV / text file, one row per card:
 * term, definition, then mnemonic. Matches `parseImportText` in packages/core/src/import-cards.ts.
 */
object CardImport {
    /** The largest file read for import, in bytes. */
    const val MAX_FILE_BYTES = 1_000_000

    /** Term, definition and mnemonic; later cells are ignored. */
    const val COLUMNS = 3

    /** Cards parsed from rows, and how many rows were skipped for having no term. */
    data class Result(val cards: List<Card>, val skipped: Int)

    class FileTooLargeException : Exception("That file is too large. Choose one under 1 MB.")

    /** The delimiter of the first non-blank line: tab, then semicolon, then comma. */
    fun detectDelimiter(text: String): Char {
        val firstLine = text.lineSequence().firstOrNull { it.isNotBlank() } ?: ""
        return when {
            '\t' in firstLine -> '\t'
            firstLine.count { it == ';' } > firstLine.count { it == ',' } -> ';'
            else -> ','
        }
    }

    /**
     * RFC 4180 style parsing: quoted cells may hold the delimiter, newlines and doubled quotes (""),
     * and a quote inside unquoted text is kept as is.
     * Handles LF and CRLF, strips a leading BOM, and drops rows with no text.
     */
    fun parseDelimited(text: String, delimiter: Char): List<List<String>> {
        val input = text.removePrefix("\uFEFF")
        val rows = mutableListOf<List<String>>()
        var row = mutableListOf<String>()
        val cell = StringBuilder()
        var inQuotes = false

        fun endRow() {
            row += cell.toString()
            rows += row
            row = mutableListOf()
            cell.clear()
        }

        var i = 0
        while (i < input.length) {
            val ch = input[i]
            val next = input.getOrNull(i + 1)
            when {
                inQuotes && ch == '"' && next == '"' -> {
                    cell.append('"')
                    i++
                }
                inQuotes && ch == '"' -> inQuotes = false
                inQuotes -> cell.append(ch)
                // Only a quote that opens a cell quotes it; one inside text is kept, as in 5'11".
                ch == '"' && cell.isBlank() -> inQuotes = true
                ch == delimiter -> {
                    row += cell.toString()
                    cell.clear()
                }
                ch == '\r' && next == '\n' -> {
                    endRow()
                    i++
                }
                ch == '\n' || ch == '\r' -> endRow()
                else -> cell.append(ch)
            }
            i++
        }
        if (cell.isNotEmpty() || row.isNotEmpty()) endRow()

        return rows.filter { r -> r.any { it.isNotBlank() } }
    }

    /** Rows of trimmed cells, without blank rows or trailing empty cells, at most [COLUMNS] wide. */
    fun parse(text: String, skipHeader: Boolean): List<List<String>> {
        if (text.isBlank()) return emptyList()
        val rows = parseDelimited(text, detectDelimiter(text)).map { r ->
            r.take(COLUMNS).map { it.trim() }.dropLastWhile { it.isEmpty() }
        }
        return (if (skipHeader) rows.drop(1) else rows).filter { it.isNotEmpty() }
    }

    /** Cards from parsed rows. Rows without a term can't be saved, so they're skipped and counted. */
    fun cards(rows: List<List<String>>): Result {
        val (withTerm, withoutTerm) = rows.partition { it.firstOrNull().orEmpty().isNotEmpty() }
        val cards = withTerm.map { r ->
            Card(term = r[0], definition = r.getOrElse(1) { "" }, mnemonic = r.getOrElse(2) { "" })
        }
        return Result(cards, withoutTerm.size)
    }

    /** A picked text file's contents as UTF-8. Throws [FileTooLargeException] past [MAX_FILE_BYTES]. */
    fun readFile(context: Context, uri: Uri): String {
        val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
            val buffer = ByteArray(MAX_FILE_BYTES + 1)
            var read = 0
            while (read < buffer.size) {
                val n = input.read(buffer, read, buffer.size - read)
                if (n < 0) break
                read += n
            }
            if (read > MAX_FILE_BYTES) throw FileTooLargeException()
            buffer.copyOf(read)
        } ?: throw IllegalStateException("Couldn't read that file.")
        return bytes.decodeToString()
    }
}
