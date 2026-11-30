import { useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import { fieldLanguage, isFieldLangConfigurable, langBadge, type FieldConfig } from '@mnemocard/core';
import {
  MAX_DECK_COLUMNS,
  type ColumnLangChange,
  type ColumnSuggestion,
  type SuggestedColumn,
} from '@mnemocard/ai';

import { fieldLabel, useI18n } from '@/i18n';

function displayLang(locale: string, code: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? fieldLanguage(code).name;
  } catch {
    return fieldLanguage(code).name;
  }
}

/**
 * Pre-generation suggestion offering one-click column language fixes and extra
 * columns as toggleable chips, without changing columns silently.
 */
export function ColumnSuggestionCard({
  suggestion,
  fields,
  fieldNames,
  onApply,
  onKeep,
  onDismiss,
}: {
  suggestion: ColumnSuggestion;
  fields: readonly FieldConfig[];
  fieldNames: readonly string[];
  onApply: (changes: ColumnLangChange[], add: SuggestedColumn[]) => void;
  onKeep: () => void;
  onDismiss: () => void;
}) {
  const { t, locale } = useI18n();
  const [selectedChanges, setSelectedChanges] = useState<ReadonlySet<number>>(
    () => new Set(suggestion.changes.map((_, i) => i))
  );
  const [selectedAdds, setSelectedAdds] = useState<ReadonlySet<number>>(
    () => new Set(suggestion.add.map((_, i) => i))
  );

  const toggle = (setter: React.Dispatch<React.SetStateAction<ReadonlySet<number>>>, index: number) => {
    setter((prev) => {
      const next = new Set(prev);
      if (!next.delete(index)) next.add(index);
      return next;
    });
  };

  const chosenChanges = suggestion.changes.filter((_, i) => selectedChanges.has(i));
  const chosenAdds = suggestion.add.filter((_, i) => selectedAdds.has(i));
  const hasSelection = chosenChanges.length > 0 || chosenAdds.length > 0;
  const atMaxColumns = fields.length + chosenAdds.length >= MAX_DECK_COLUMNS;

  return (
    <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2.5 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-primary" />
          <span className="font-medium text-foreground">
            {suggestion.reason || t('editor.suggest_columns_fallback')}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t('editor.dismiss')}
          className="text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {suggestion.changes.map((change, i) => {
          const on = selectedChanges.has(i);
          const name = fieldNames[change.field] ?? '';
          const targetLang = displayLang(locale, change.lang);
          return (
            <button
              key={`change-${change.field}`}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(setSelectedChanges, i)}
              className={`h-7 px-2.5 rounded-full border text-xs inline-flex items-center gap-1 cursor-pointer transition-colors ${
                on
                  ? 'border-foreground/30 bg-background text-foreground font-medium'
                  : 'border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              {on && <Check className="w-3 h-3 shrink-0" />}
              <span>{t('editor.suggest_change_chip', { field: name, lang: targetLang })}</span>
            </button>
          );
        })}

        {suggestion.add.map((col, i) => {
          const on = selectedAdds.has(i);
          const disabled = !on && atMaxColumns;
          const label = fieldLabel(t, col.label);
          const showBadge =
            col.lang !== undefined && isFieldLangConfigurable({ label: col.label, type: 'text' });
          const text = showBadge ? `+ ${label} (${langBadge(col.lang)})` : `+ ${label}`;
          return (
            <button
              key={`add-${col.label}-${col.lang ?? ''}`}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => toggle(setSelectedAdds, i)}
              className={`h-7 px-2.5 rounded-full border text-xs inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                on
                  ? 'border-foreground/30 bg-background text-foreground font-medium'
                  : 'border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              {on && <Check className="w-3 h-3 shrink-0" />}
              <span>{text}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          disabled={!hasSelection}
          onClick={() => onApply(chosenChanges, chosenAdds)}
          className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('editor.suggest_apply_generate')}
        </button>
        <button
          type="button"
          onClick={onKeep}
          className="h-8 px-3 rounded-md border border-border bg-background text-foreground text-xs font-medium hover:bg-muted cursor-pointer"
        >
          {t('editor.suggest_keep_generate')}
        </button>
      </div>
    </div>
  );
}
