import { toFieldLabelId, type FieldConfig, type FieldLabelId } from './types';

/**
 * What a column holds. The kind decides which language the column has to be in
 * and which column its content is written from when AI fills it.
 */
export type FieldKind =
  /** The studied item in some language or script: term, translation, character, kanji. */
  | 'equivalent'
  /** Free text about the item, in any language: definition, question, answer. */
  | 'meaning'
  /** Uses the studied word itself, so it shares the main term's language: example, synonym, antonym, conjugation. */
  | 'lexical'
  /** How the item sounds, written in the column's script: pronunciation, reading, romaji, pinyin. */
  | 'phonetic'
  /** Notes about the card, in any language: note, hint, mnemonics, etymology… */
  | 'explanation'
  /** Not in a spoken language: formula, code, date… */
  | 'notation'
  /** Can't be written as text: image, audio, diagram. */
  | 'media'
  /** A label the app doesn't know ("other", "Field 3"). Only its filled cells say what it holds. */
  | 'custom';

const LABEL_KINDS: Record<FieldLabelId, FieldKind> = {
  term: 'equivalent',
  translation: 'equivalent',
  character: 'equivalent',
  kanji: 'equivalent',

  definition: 'meaning',
  question: 'meaning',
  answer: 'meaning',

  example: 'lexical',
  synonym: 'lexical',
  antonym: 'lexical',
  conjugation: 'lexical',

  pronunciation: 'phonetic',
  reading: 'phonetic',
  romaji: 'phonetic',
  pinyin: 'phonetic',

  mnemonics: 'explanation',
  story: 'explanation',
  acronym: 'explanation',
  analogy: 'explanation',
  grammar: 'explanation',
  etymology: 'explanation',
  note: 'explanation',
  context: 'explanation',
  hint: 'explanation',
  key_takeaway: 'explanation',
  rule: 'explanation',
  law: 'explanation',
  timeline: 'explanation',

  formula: 'notation',
  equation: 'notation',
  latex: 'notation',
  code: 'notation',
  syntax: 'notation',
  variable: 'notation',
  symbol: 'notation',
  date: 'notation',

  diagram: 'media',
  image: 'media',
  audio: 'media',

  other: 'custom',
};

export function fieldKind(field: Pick<FieldConfig, 'label' | 'type'>): FieldKind {
  if (field.type !== 'text') return 'media';
  const id = toFieldLabelId(field.label);
  return id ? LABEL_KINDS[id] : 'custom';
}

/** Labels that can be the main term, most preferred first. */
const MAIN_TERM_LABELS: readonly FieldLabelId[] = ['term', 'character', 'kanji'];

/**
 * The column a card is about: the first term column, else the first character
 * column, else the first kanji column. -1 when there is none. Decided by label
 * rather than `role`, which users can't edit and which survives relabeling.
 */
export function findMainTermIndex(fields: readonly Pick<FieldConfig, 'label' | 'type'>[]): number {
  for (const label of MAIN_TERM_LABELS) {
    const i = fields.findIndex((f) => f.type === 'text' && toFieldLabelId(f.label) === label);
    if (i !== -1) return i;
  }
  return -1;
}
