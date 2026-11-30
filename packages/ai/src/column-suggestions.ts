import {
  effectiveFieldLang,
  FIELD_LANGUAGES,
  fieldHasLanguage,
  fieldLangOptions,
  fieldLanguage,
  fieldTypeForLabel,
  isFieldLangConfigurable,
  langForNewField,
  normalizeLang,
  planColumns,
  toFieldLabelId,
  type FieldConfig,
  type FieldLabelId,
} from '@mnemocard/core';

import { columnName } from './fill-prompt';
import type { ColumnLangChange, ColumnSuggestion, SuggestColumnsInput, SuggestedColumn } from './types';

const APP_NAME = 'MnemoCard';

/** Maximum number of columns a deck supports in the editor. */
export const MAX_DECK_COLUMNS = 5;

/** Text column labels the model may suggest adding. */
const SUGGESTABLE_LABELS: readonly FieldLabelId[] = [
  'kanji',
  'reading',
  'romaji',
  'pinyin',
  'character',
  'pronunciation',
  'example',
  'translation',
  'conjugation',
  'synonym',
  'antonym',
  'grammar',
  'etymology',
  'mnemonics',
  'note',
  'formula',
  'equation',
  'code',
  'date',
];

export const SUGGEST_COLUMNS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    suggest: { type: 'boolean' },
    reason: { type: 'string' },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          field: { type: 'integer' },
          lang: { type: 'string' },
        },
        required: ['field', 'lang'],
      },
    },
    add: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          lang: { type: 'string' },
        },
        required: ['label'],
      },
    },
  },
  required: ['suggest', 'reason', 'changes', 'add'],
} as const;

export function buildSuggestColumnsPrompt(input: SuggestColumnsInput): string {
  const language = input.language || 'English';
  const maxAdd = Math.max(0, MAX_DECK_COLUMNS - input.fields.length);
  const currentColumns = input.fields.map((f, i) => {
    const lang = effectiveFieldLang(f);
    const langLabel = lang ? ` (${fieldLanguage(lang).english}, code: ${lang})` : '';
    return `${i + 1}. ${columnName(f)}${langLabel}`;
  });
  const langList = FIELD_LANGUAGES.map((l) => `${l.code}=${l.english}`).join(', ');

  return [
    `You are ${APP_NAME}, a flashcard setup assistant.`,
    'Before generating cards, check whether the deck\'s columns fit the topic.',
    'Current columns:',
    ...currentColumns,
    '',
    `Topic or study notes:\n${input.topicOrNotes.trim()}`,
    '',
    'When to suggest changes ("suggest": true):',
    '- A column\'s language does not match what the topic likely teaches (e.g. topic "Japan Travel" or "Spanish verbs" while column 1 (term) is English instead of Japanese or Spanish).',
    '- Even if the topic is ambiguous (e.g. "Japan Travel" could mean Japanese phrases or English travel tips), suggest the language-learning setup so the user can choose.',
    maxAdd > 0
      ? `- Helpful extra columns are missing for this topic (up to ${maxAdd} extra columns; e.g. for Japanese: reading, romaji, kanji; for Chinese: pinyin; for other languages: pronunciation, example).`
      : '- Do not add new columns (the deck already has the maximum of 5 columns).',
    'When to set "suggest": false:',
    '- The current columns and their languages already fit the topic well (e.g. "Cell biology" with English Term + Definition, or "Japanese greetings" when Term is already Japanese and reading/romaji are already present).',
    '',
    `Allowed language codes: ${langList}`,
    `Allowed labels to add: ${SUGGESTABLE_LABELS.join(', ')}`,
    `Write "reason" as one short, friendly sentence in ${language} (e.g. "Learning Japanese phrases? Switch Term to Japanese and add Reading and Romaji.").`,
    'Return ONLY valid JSON (no markdown fences):',
    '{"suggest":true,"reason":"...","changes":[{"field":1,"lang":"ja"}],"add":[{"label":"reading","lang":"ja"}]}',
  ].join('\n');
}

interface RawColumnSuggestion {
  suggest?: unknown;
  reason?: unknown;
  changes?: unknown;
  add?: unknown;
}

/**
 * Validates and cleans a model's column suggestion against the current fields:
 * drops invalid indexes, unsupported languages, no-op changes, duplicates,
 * blocked additions, and anything beyond the 5-column limit.
 */
export function normalizeColumnSuggestion(
  raw: unknown,
  input: SuggestColumnsInput
): ColumnSuggestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as RawColumnSuggestion;
  if (obj.suggest === false) return null;

  const changes: ColumnLangChange[] = [];
  const seenFields = new Set<number>();
  if (Array.isArray(obj.changes)) {
    for (const item of obj.changes) {
      if (!item || typeof item !== 'object') continue;
      const idx = Number((item as { field?: unknown }).field) - 1;
      const rawLang = (item as { lang?: unknown }).lang;
      if (!Number.isInteger(idx) || idx < 0 || idx >= input.fields.length || seenFields.has(idx)) continue;
      if (typeof rawLang !== 'string' || !rawLang.trim()) continue;
      const field = input.fields[idx]!;
      if (!isFieldLangConfigurable(field)) continue;
      const lang = normalizeLang(rawLang);
      const options = fieldLangOptions(field);
      if (!options.some((o) => o.code === lang)) continue;
      if (lang === effectiveFieldLang(field)) continue;
      seenFields.add(idx);
      changes.push({ field: idx, lang });
    }
  }

  // Project fields after language changes so added columns are validated against them.
  const projected: FieldConfig[] = input.fields.map((f, i) => {
    const change = changes.find((c) => c.field === i);
    return change ? { ...f, lang: change.lang } : f;
  });

  const add: SuggestedColumn[] = [];
  if (Array.isArray(obj.add)) {
    for (const item of obj.add) {
      if (projected.length >= MAX_DECK_COLUMNS) break;
      if (!item || typeof item !== 'object') continue;
      const rawLabel = (item as { label?: unknown }).label;
      if (typeof rawLabel !== 'string') continue;
      const id = toFieldLabelId(rawLabel);
      if (!id || id === 'other' || (fieldTypeForLabel(id) ?? 'text') !== 'text') continue;

      const candidateBase: FieldConfig = { label: id, type: 'text', lang: 'en', role: 'none' };
      let lang: string | undefined;
      if (fieldHasLanguage(candidateBase)) {
        const rawLang = (item as { lang?: unknown }).lang;
        const options = fieldLangOptions(candidateBase);
        if (typeof rawLang === 'string' && rawLang.trim()) {
          const normalized = normalizeLang(rawLang);
          if (options.some((o) => o.code === normalized)) lang = normalized;
        }
        if (lang === undefined) {
          const fallback = langForNewField(projected, id);
          lang = options.some((o) => o.code === fallback) ? fallback : options[0]!.code;
        }
      }

      const candidate: FieldConfig = { label: id, type: 'text', lang: lang ?? 'en', role: 'none' };
      const effective = effectiveFieldLang(candidate);
      const duplicate = projected.some(
        (f) => toFieldLabelId(f.label) === id && effectiveFieldLang(f) === effective
      );
      if (duplicate) continue;

      const plans = planColumns([...projected, candidate]);
      if (plans[plans.length - 1]?.blocked) continue;

      projected.push(candidate);
      add.push(effective === undefined ? { label: id } : { label: id, lang: effective });
    }
  }

  if (changes.length === 0 && add.length === 0) return null;

  const reason = typeof obj.reason === 'string' ? obj.reason.trim() : '';
  return { reason, changes, add };
}

/**
 * Applies selected language changes and column additions to `fields`,
 * never exceeding `MAX_DECK_COLUMNS`.
 */
export function applyColumnSuggestion(
  fields: readonly FieldConfig[],
  changes: readonly ColumnLangChange[],
  add: readonly SuggestedColumn[]
): FieldConfig[] {
  const changeByIndex = new Map(changes.map((c) => [c.field, c.lang]));
  const next: FieldConfig[] = fields.map((f, i) => {
    const lang = changeByIndex.get(i);
    return lang ? { ...f, lang } : f;
  });
  for (const col of add) {
    if (next.length >= MAX_DECK_COLUMNS) break;
    next.push({
      label: col.label,
      type: fieldTypeForLabel(col.label) ?? 'text',
      lang: col.lang ?? langForNewField(next, col.label),
      role: 'none',
    });
  }
  return next;
}
