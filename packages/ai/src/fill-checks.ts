import { toFieldLabelId, type ColumnFillPlan, type FieldConfig, type FieldKind } from '@mnemocard/core';

export type Script =
  | 'latin'
  | 'hangul'
  | 'kana'
  | 'han'
  | 'cyrillic'
  | 'arabic'
  | 'hebrew'
  | 'devanagari'
  | 'thai'
  | 'greek';

const SCRIPT_PATTERNS: readonly [Script, RegExp][] = [
  ['latin', /\p{Script=Latin}/u],
  ['hangul', /\p{Script=Hangul}/u],
  ['kana', /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ['han', /\p{Script=Han}/u],
  ['cyrillic', /\p{Script=Cyrillic}/u],
  ['arabic', /\p{Script=Arabic}/u],
  ['hebrew', /\p{Script=Hebrew}/u],
  ['devanagari', /\p{Script=Devanagari}/u],
  ['thai', /\p{Script=Thai}/u],
  ['greek', /\p{Script=Greek}/u],
];

/** How many letters of each script `text` has. Digits, punctuation and symbols aren't counted. */
export function countScripts(text: string): Partial<Record<Script, number>> {
  const counts: Partial<Record<Script, number>> = {};
  for (const char of text) {
    if (!/\p{L}/u.test(char)) continue;
    const script = SCRIPT_PATTERNS.find(([, pattern]) => pattern.test(char))?.[0];
    if (script) counts[script] = (counts[script] ?? 0) + 1;
  }
  return counts;
}

/** Scripts a language is written in. Languages not listed aren't checked. */
const LANG_SCRIPTS: Readonly<Record<string, readonly Script[]>> = {
  ko: ['hangul'],
  ja: ['kana', 'han'],
  'zh-Hans': ['han'],
  'zh-Hant': ['han'],
  ru: ['cyrillic'],
  ar: ['arabic'],
  he: ['hebrew'],
  hi: ['devanagari'],
  th: ['thai'],
  el: ['greek'],
  en: ['latin'],
  es: ['latin'],
  fr: ['latin'],
  de: ['latin'],
  it: ['latin'],
  pt: ['latin'],
  vi: ['latin'],
  id: ['latin'],
  tr: ['latin'],
  nl: ['latin'],
  pl: ['latin'],
  sv: ['latin'],
  la: ['latin'],
};

/** Japanese text this long with no kana is most likely Chinese. */
const JA_MIN_CHARS_FOR_KANA = 6;

/**
 * Whether `text` could be in `lang`. Deliberately loose: it passes as long as some
 * of the text is in the language's script, since a Korean definition can quote an
 * English term. It catches a value written wholly in the wrong language, but can't
 * tell apart languages that share a script (English and Spanish).
 */
export function matchesLangScript(text: string, lang: string): boolean {
  const scripts = LANG_SCRIPTS[lang];
  if (!scripts) return true;
  const counts = countScripts(text);
  const letters = Object.values(counts).reduce((a, b) => a + b, 0);
  if (letters === 0) return true;
  if (!scripts.some((s) => (counts[s] ?? 0) > 0)) return false;
  const kana = counts.kana ?? 0;
  if (lang === 'ja' && kana === 0 && (counts.han ?? 0) >= JA_MIN_CHARS_FOR_KANA) return false;
  if (lang.startsWith('zh-') && kana > 0) return false;
  return true;
}

function fold(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Parts of `term` a sentence using it should contain, allowing for common inflections. */
function termStems(term: string, lang: string | undefined): string[] {
  const t = term.normalize('NFC').trim();
  if (!t) return [];
  // Korean verbs and adjectives drop 다 when conjugated (먹다 → 먹었다).
  if (lang === 'ko') return [t.length > 1 && t.endsWith('다') ? t.slice(0, -1) : t];
  // Japanese verbs and adjectives change their last kana (食べる → 食べた, 高い → 高かった).
  if (lang === 'ja') return [[...t].length > 1 && /\p{Script=Hiragana}$/u.test(t) ? t.slice(0, -1) : t];
  if (lang?.startsWith('zh-') || lang === 'th') return [t];
  const words = t.split(/[\s/,;()\-–—]+/u).filter(Boolean);
  const longer = words.filter((w) => [...w].length >= 3);
  return (longer.length ? longer : words).map((w) => (w.length <= 4 ? w : w.slice(0, -2)));
}

/** Whether `sentence` appears to use `term`. Misses irregular forms (go → went). */
export function mentionsTerm(sentence: string, term: string, lang: string | undefined): boolean {
  const stems = termStems(term, lang);
  if (stems.length === 0) return true;
  const folded = fold(sentence);
  return stems.some((stem) => folded.includes(fold(stem)));
}

/** Labels whose cells may stay empty when they don't apply to a card. */
const MAY_BE_EMPTY_LABELS: ReadonlySet<string> = new Set([
  'synonym',
  'antonym',
  'conjugation',
  'kanji',
  'character',
  'acronym',
]);
const MAY_BE_EMPTY_KINDS: ReadonlySet<FieldKind> = new Set(['notation', 'custom']);

/** Longest value expected per kind when a column has no samples to compare with. */
const DEFAULT_MAX_CHARS: Record<FieldKind, number> = {
  equivalent: 100,
  meaning: 400,
  lexical: 300,
  phonetic: 150,
  explanation: 500,
  notation: 500,
  custom: 500,
  media: 0,
};

export type CellProblem =
  /** Empty where the column always applies, or not returned at all. */
  | 'missing'
  /** None of the text is in the column language's script. */
  | 'wrong_script'
  /** Breaks the column's form: romaji with kana, a Japanese reading with kanji, kanji with no kanji. */
  | 'bad_format'
  /** An example that doesn't seem to use the card's word. */
  | 'missing_term'
  /** Much longer than the column's other values. */
  | 'too_long';

/** Problems that mean the value is wrong. The others may be false alarms, so a value with them is kept after a retry. */
const HARD_PROBLEMS: ReadonlySet<CellProblem> = new Set(['missing', 'wrong_script', 'bad_format']);

export type CellCheck =
  | { ok: true; notApplicable: boolean }
  | { ok: false; problem: CellProblem; hard: boolean };

export interface CellCheckInput {
  value: string;
  field: FieldConfig;
  column: ColumnFillPlan;
  /** The card's value in the column's anchor, for checking that an example uses it. */
  anchorValue?: string;
  /** Filled values from other cards in this column. */
  samples?: readonly string[];
}

const fail = (problem: CellProblem): CellCheck => ({ ok: false, problem, hard: HARD_PROBLEMS.has(problem) });

export function checkFilledCell({ value, field, column, anchorValue, samples }: CellCheckInput): CellCheck {
  const id = toFieldLabelId(field.label);
  const text = value.trim();

  if (!text) {
    const allowed = MAY_BE_EMPTY_KINDS.has(column.kind) || (id !== null && MAY_BE_EMPTY_LABELS.has(id));
    return allowed ? { ok: true, notApplicable: true } : fail('missing');
  }

  const counts = countScripts(text);
  const otherThan = (...scripts: Script[]) =>
    Object.entries(counts).some(([s, n]) => n > 0 && !scripts.includes(s as Script));

  if ((id === 'romaji' || id === 'pinyin') && otherThan('latin')) return fail('bad_format');
  if (id === 'reading' && column.lang === 'ja' && (counts.han ?? 0) > 0) return fail('bad_format');
  if (id === 'kanji' && (counts.han ?? 0) === 0) return fail('bad_format');

  const scriptChecked = id !== 'romaji' && id !== 'pinyin';
  if (scriptChecked && column.lang !== undefined && !matchesLangScript(text, column.lang)) {
    return fail('wrong_script');
  }

  if (id === 'example' && anchorValue?.trim() && !mentionsTerm(text, anchorValue, column.lang)) {
    return fail('missing_term');
  }

  const longestSample = Math.max(0, ...(samples ?? []).map((s) => s.trim().length));
  const maxChars = longestSample > 0 ? Math.max(60, longestSample * 3) : DEFAULT_MAX_CHARS[column.kind];
  if (maxChars > 0 && text.length > maxChars) return fail('too_long');

  return { ok: true, notApplicable: false };
}
