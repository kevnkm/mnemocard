import { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { MAX_IMPORT_COLUMNS, MAX_IMPORT_FILE_BYTES, parseImportText } from '@mnemocard/core';

import { useI18n } from '@/i18n';

/** How many parsed rows the preview shows before "+N more". */
const PREVIEW_ROWS = 5;

/**
 * Turns pasted spreadsheet rows or a CSV / TSV / text file into cards. The delimiter is
 * detected, and a preview shows which deck column each cell lands in before importing.
 */
export function ImportPanel({
  columnNames,
  newColumnName,
  room,
  maxCards,
  disabled,
  onImport,
}: {
  /** The deck's columns, as shown in its header row. */
  columnNames: string[];
  /** The name of a column the import adds when rows have more cells than the deck has columns. */
  newColumnName: string;
  /** How many more cards fit in the deck. */
  room: number;
  maxCards: number;
  disabled?: boolean;
  onImport: (rows: string[][]) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [hasHeader, setHasHeader] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const rows = useMemo(() => parseImportText(text, { skipHeader: hasHeader }), [text, hasHeader]);
  const columns = Math.min(MAX_IMPORT_COLUMNS, Math.max(columnNames.length, ...rows.map((r) => r.length)));
  const newColumns = columns - columnNames.length;
  const names = Array.from({ length: columns }, (_, i) => columnNames[i] ?? newColumnName);
  const tooMany = rows.length > room;

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setFileError(t('editor.import_file_too_big'));
      return;
    }
    try {
      setText(await file.text());
    } catch {
      setFileError(t('editor.import_file_error'));
    }
  };

  const submit = () => {
    if (rows.length === 0 || tooMany) return;
    onImport(rows);
    setText('');
    setHasHeader(false);
  };

  return (
    <div className="rounded-lg border border-border p-3 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0 flex-1">
          <div className="text-sm font-medium">{t('editor.import_title')}</div>
          <p className="text-xs text-muted-foreground">{t('editor.import_hint')}</p>
        </div>
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="h-8 px-3 rounded-md border border-border text-xs font-medium flex items-center gap-1.5 hover:bg-muted cursor-pointer shrink-0"
        >
          <Upload className="w-3.5 h-3.5" />
          {t('editor.import_choose_file')}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
          className="hidden"
          onChange={(e) => {
            void readFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>

      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setFileError(null);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const file = e.dataTransfer.files[0];
          if (!file) return;
          e.preventDefault();
          void readFile(file);
        }}
        placeholder={t('editor.import_placeholder')}
        spellCheck={false}
        rows={5}
        className="w-full px-3 py-2 rounded-md bg-card border border-border focus:border-foreground/30 outline-none text-sm font-mono resize-y"
      />

      <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none w-fit">
        <input
          type="checkbox"
          checked={hasHeader}
          onChange={(e) => setHasHeader(e.target.checked)}
          className="accent-primary cursor-pointer"
        />
        {t('editor.import_header_row')}
      </label>

      {fileError && <div className="text-xs font-semibold text-red-600 dark:text-red-400">{fileError}</div>}

      {rows.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-medium">{t('editor.import_preview')}</span>
            {newColumns > 0 && <span>{t('editor.import_new_columns', { count: newColumns })}</span>}
          </div>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  {names.map((name, i) => (
                    <th
                      key={i}
                      className={`px-2 py-1.5 text-left font-medium whitespace-nowrap ${
                        i >= columnNames.length ? 'text-primary' : ''
                      }`}
                    >
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, PREVIEW_ROWS).map((row, r) => (
                  <tr key={r} className="border-t border-border">
                    {names.map((_, i) => (
                      <td key={i} className="px-2 py-1.5 max-w-[14rem] truncate" title={row[i]}>
                        {row[i] || <span className="text-muted-foreground/40">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > PREVIEW_ROWS && (
            <div className="text-xs text-muted-foreground">
              {t('editor.import_more', { count: rows.length - PREVIEW_ROWS })}
            </div>
          )}
        </div>
      )}

      {tooMany && (
        <div className="text-xs font-semibold text-red-600 dark:text-red-400">
          {t('editor.import_too_many', { room, max: maxCards })}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={disabled || rows.length === 0 || tooMany}
          onClick={submit}
          className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {rows.length === 0
            ? text.trim()
              ? t('editor.import_nothing')
              : t('editor.import')
            : t('editor.import_action', { count: rows.length })}
        </button>
      </div>
    </div>
  );
}
