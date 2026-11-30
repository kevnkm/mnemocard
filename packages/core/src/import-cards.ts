/** The most columns an import fills: a deck's field limit. */
export const MAX_IMPORT_COLUMNS = 5;

/** The largest file the Create page reads for import, in bytes. */
export const MAX_IMPORT_FILE_BYTES = 1_000_000;

export type ImportDelimiter = '\t' | ';' | ',';

/**
 * RFC 4180 style parsing: quoted cells may hold the delimiter, newlines and doubled quotes (""),
 * and a quote inside unquoted text is kept as is.
 * Handles LF and CRLF, strips a leading BOM, and drops rows with no text.
 */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const endRow = () => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = '';
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (inQuotes) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && !cell.trim()) {
      // Only a quote that opens a cell quotes it; one inside text is kept, as in 5'11".
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && input[i + 1] === '\n') {
      endRow();
      i++;
    } else if (ch === '\n' || ch === '\r') {
      endRow();
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) endRow();

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

/** The delimiter of pasted or exported cards, from the first non-blank line: tab, then semicolon, then comma. */
export function detectImportDelimiter(text: string): ImportDelimiter {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  const count = (ch: string) => firstLine.split(ch).length - 1;
  if (count('\t') > 0) return '\t';
  if (count(';') > count(',')) return ';';
  return ',';
}

/**
 * Cards from pasted text or a CSV / TSV file, one row per card, as trimmed cells.
 * Blank rows and trailing empty cells are dropped, and each row keeps at most `maxColumns` cells.
 */
export function parseImportText(
  text: string,
  opts: { skipHeader?: boolean; maxColumns?: number } = {}
): string[][] {
  if (!text.trim()) return [];
  const maxColumns = opts.maxColumns ?? MAX_IMPORT_COLUMNS;
  const rows = parseDelimited(text, detectImportDelimiter(text)).map((r) => {
    const cells = r.slice(0, maxColumns).map((c) => c.trim());
    while (cells.length > 0 && !cells[cells.length - 1]) cells.pop();
    return cells;
  });
  const body = opts.skipHeader ? rows.slice(1) : rows;
  return body.filter((r) => r.length > 0);
}
