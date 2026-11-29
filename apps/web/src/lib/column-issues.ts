import { useMemo } from 'react';
import { fieldLanguage, findMainTermIndex, type ColumnFillPlan, type FieldConfig } from '@mnemocard/core';

import { useI18n } from '@/i18n';

/** A language's name in the UI language ("Korean", "coreano"), for sentences. */
function languageName(locale: string, code: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? fieldLanguage(code).name;
  } catch {
    return fieldLanguage(code).name;
  }
}

export interface ColumnIssue {
  index: number;
  message: string;
  /** A language for the column that resolves the issue, and the button text offering it. */
  fix?: { lang: string; label: string };
}

export interface ColumnIssues {
  /** Columns AI won't fill because of how the deck is set up. */
  blocked: ColumnIssue[];
  /** Columns AI fills, but whose language looks like a mistake. */
  flagged: ColumnIssue[];
  /** Custom columns AI fills once some cards have values to follow. */
  waiting: ColumnIssue[];
}

/** What to tell the user about each column's fill plan. `names` are the columns' display names. */
export function useColumnIssues(
  fields: readonly FieldConfig[],
  columns: readonly ColumnFillPlan[],
  names: readonly string[]
): ColumnIssues {
  const { t, locale } = useI18n();
  return useMemo(() => {
    const main = findMainTermIndex(fields);
    const mainLang = main === -1 ? undefined : columns[main]?.lang;
    const term = main === -1 ? '' : (names[main] ?? '');
    const termLang = mainLang === undefined ? '' : languageName(locale, mainLang);
    const fixFor = (lang: string | undefined) =>
      lang === undefined ? undefined : { lang, label: t('editor.fix_lang', { lang: languageName(locale, lang) }) };

    const issues: ColumnIssues = { blocked: [], flagged: [], waiting: [] };
    columns.forEach((column, index) => {
      const vars = {
        field: names[index] ?? '',
        lang: column.lang === undefined ? '' : languageName(locale, column.lang),
        term,
        termLang,
      };
      if (column.blocked) {
        const { reason, fixLang } = column.blocked;
        if (reason === 'media') return;
        const issue = { index, message: t(`editor.block_${reason}`, vars), fix: fixFor(fixLang) };
        (reason === 'unknown_label' ? issues.waiting : issues.blocked).push(issue);
      } else if (column.flag) {
        issues.flagged.push({
          index,
          message: t('editor.flag_unusual_lang', vars),
          fix: fixFor(column.flag.suggestedLang),
        });
      }
    });
    return issues;
  }, [fields, columns, names, t, locale]);
}
