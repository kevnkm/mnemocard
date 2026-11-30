import {
  fieldLanguage,
  findMainTermIndex,
  toFieldLabelId,
  type ColumnFillPlan,
  type FieldConfig,
} from '@mnemocard/core';
import type { FillFieldsInput, FillFieldsOutput, FilledCell } from './types';

const APP_NAME = 'MnemoCard';

/** Labels whose cells are memory aids, which the learner's interests can shape. */
export const MEMORY_AID_LABELS: ReadonlySet<string> = new Set(['mnemonics', 'story', 'analogy', 'acronym']);

const SAMPLE_MAX_CHARS = 160;

/** How many of the learner's interests a prompt lists. */
const MAX_INTERESTS = 8;

/** The learner's interests, trimmed, without blanks, at most `MAX_INTERESTS`. */
export function cleanInterests(interests: readonly string[] | undefined): string[] {
  return (interests ?? [])
    .map((interest) => interest.trim())
    .filter(Boolean)
    .slice(0, MAX_INTERESTS);
}

/**
 * Asks for every memory hook to be set in one of the learner's interests, or null
 * without interests. It's a requirement on purpose: worded as optional ("when
 * helpful"), models fall back to plain sound-alikes ("psycho fan" for sycophant)
 * and leave the interests out. The iOS and Android apps mirror this wording.
 */
export function interestHookRule(interests: readonly string[] | undefined): string | null {
  const picked = cleanInterests(interests);
  if (!picked.length) return null;
  return (
    `Set every memory hook in a scene from one of the learner's interests (${picked.join(', ')}), varying which one across cards. ` +
    'A sound-alike or wordplay can be part of the hook, but the scene must come from an interest.'
  );
}

/** A column's name in a prompt, e.g. "key takeaway". */
export function columnName(field: FieldConfig): string {
  const id = toFieldLabelId(field.label);
  return id ? id.replace(/_/g, ' ') : field.label.trim();
}

function languageName(code: string | undefined): string | undefined {
  return code === undefined ? undefined : fieldLanguage(code).english;
}

/**
 * What to write in column `index`, e.g. "One natural sentence in English that uses
 * column 1 (term)." Columns are numbered from 1, as in the prompt.
 */
export function describeFillColumn(
  fields: readonly FieldConfig[],
  columns: readonly ColumnFillPlan[],
  index: number
): string {
  const field = fields[index]!;
  const plan = columns[index]!;
  const id = toFieldLabelId(field.label);
  const mainTerm = findMainTermIndex(fields);
  const ref = (i: number) => `column ${i + 1} (${columnName(fields[i]!)})`;
  const lang = languageName(plan.lang);
  const inLang = lang ? ` in ${lang}` : '';
  const source = plan.anchor !== undefined ? ref(plan.anchor) : mainTerm !== -1 ? ref(mainTerm) : 'the card';
  const sourceLang = plan.anchor !== undefined ? columns[plan.anchor]?.lang : undefined;
  const subject = mainTerm !== -1 ? ref(mainTerm) : 'the card';
  const questionColumn = fields.findIndex((f) => toFieldLabelId(f.label) === 'question');

  switch (id) {
    case 'term':
    case 'character':
    case 'kanji':
      if (index === mainTerm) {
        return id === 'kanji'
          ? 'The Japanese word this card teaches, written in kanji; "" if it has no kanji form.'
          : `The word or phrase this card teaches, in ${lang}.`;
      }
      if (id === 'kanji') return `${source} as a Japanese word written in kanji; "" if it has no kanji form.`;
      if (id === 'character') return `${source} written in ${lang} characters; "" if there is no such form.`;
      return `The ${lang} equivalent of ${source}.`;
    case 'translation':
      return `The ${lang} translation of ${source}.`;
    case 'definition':
      return `A concise definition of ${source}, written${inLang}.`;
    case 'question':
      return `A question, written${inLang}, that the card's other columns answer.`;
    case 'answer':
      return questionColumn !== -1
        ? `The answer to ${ref(questionColumn)}, written${inLang}.`
        : `The answer this card teaches, written${inLang}.`;
    case 'example':
      return `One natural sentence${inLang} that uses ${source}.`;
    case 'synonym':
      return `1-3 ${lang} synonyms of ${source}, comma-separated; "" if there are none.`;
    case 'antonym':
      return `1-3 ${lang} antonyms of ${source}, comma-separated; "" if there are none.`;
    case 'conjugation':
      return `The key conjugated forms of ${source}, comma-separated; "" if it doesn't conjugate (e.g. a noun).`;
    case 'pronunciation':
      return sourceLang === plan.lang
        ? `How ${source} is pronounced: IPA for languages written in the Latin alphabet, otherwise its standard phonetic spelling.`
        : `How ${source} sounds, spelled in ${lang} script for ${lang} speakers.`;
    case 'reading':
      if (sourceLang !== plan.lang) return `How ${source} sounds, spelled in ${lang} script for ${lang} speakers.`;
      return plan.lang === 'ja'
        ? `The reading of ${source} in hiragana.`
        : `The phonetic reading of ${source} in ${lang} script.`;
    case 'romaji':
      return `Hepburn romanization of ${source}.`;
    case 'pinyin':
      return `Hanyu Pinyin of ${source}, with tone marks.`;
    case 'mnemonics':
      return `One vivid memory hook${inLang} that links ${subject} to its meaning.`;
    case 'story':
      return `A one-sentence vivid story${inLang} that makes ${subject} memorable.`;
    case 'acronym':
      return `A memorable acronym for the card's key points, explained${inLang}; "" if none fits.`;
    case 'analogy':
      return `A vivid, relatable analogy${inLang} for ${subject}.`;
    case 'grammar':
      return `A brief grammar pattern or usage note${inLang} for ${subject}.`;
    case 'etymology':
      return `A brief origin or root breakdown of ${subject}, written${inLang}.`;
    case 'note':
      return `A brief, helpful study note${inLang}.`;
    case 'context':
      return `Brief usage context or nuance of ${subject}, written${inLang}.`;
    case 'hint':
      return `A subtle cue${inLang} that helps recall the card without giving the answer away.`;
    case 'key_takeaway':
      return `The card's single key takeaway, written${inLang}.`;
    case 'rule':
      return `The rule, stated concisely${inLang}.`;
    case 'law':
      return `The law, stated concisely${inLang}.`;
    case 'timeline':
      return `The key dates or sequence, written concisely${inLang}.`;
    case 'formula':
      return 'The formula in plain text.';
    case 'equation':
      return 'The equation in plain text.';
    case 'latex':
      return 'LaTeX source without $ delimiters.';
    case 'code':
      return 'Source code, without markdown fences.';
    case 'syntax':
      return 'The syntax pattern.';
    case 'variable':
      return 'The variable or its symbol.';
    case 'symbol':
      return 'The symbol.';
    case 'date':
      return 'The date.';
    default:
      return `The same kind of content as this column's samples${inLang}.`;
  }
}

/** A column's name in a prompt: "2. definition (Korean)", plus " [main term]" on the main term. */
export function columnHeading(
  fields: readonly FieldConfig[],
  columns: readonly ColumnFillPlan[],
  index: number
): string {
  const lang = languageName(columns[index]!.lang);
  const role = index === findMainTermIndex(fields) ? ' [main term]' : '';
  return `${index + 1}. ${columnName(fields[index]!)}${lang ? ` (${lang})` : ''}${role}`;
}

function quote(value: string): string {
  const trimmed = value.trim();
  return JSON.stringify(trimmed.length > SAMPLE_MAX_CHARS ? `${trimmed.slice(0, SAMPLE_MAX_CHARS)}…` : trimmed);
}

/**
 * Columns the model sees: text columns (media cells hold URLs), leaving out blocked
 * columns no card in the request has a value in, which would only distract it.
 */
function promptColumns(input: FillFieldsInput): number[] {
  const { fields, columns, cards } = input;
  return fields
    .map((_, i) => i)
    .filter((i) => fields[i]!.type === 'text')
    .filter((i) => !columns[i]!.blocked || cards.some((c) => (c.content[i] ?? '').trim() !== ''));
}

export function buildFillCellsPrompt(input: FillFieldsInput): string {
  const { fields, columns, cards } = input;
  const visible = promptColumns(input);
  const writing = new Set(cards.flatMap((c) => c.cells));

  const columnLines = visible.map((i) => {
    const description = columns[i]!.blocked ? 'Read-only.' : describeFillColumn(fields, columns, i);
    return `${columnHeading(fields, columns, i)}: ${description}`;
  });

  const sampleLines: string[] = [];
  for (const i of visible) {
    const samples = input.samples?.[i];
    if (!writing.has(i) || !samples?.length) continue;
    const shown = samples.map((s) => (s.term ? `${quote(s.term)} → ${quote(s.value)}` : quote(s.value)));
    sampleLines.push(`- column ${i + 1}: ${shown.join('; ')}`);
  }

  const contextLines: string[] = [];
  if (input.deckTitle?.trim()) contextLines.push(`Deck: ${input.deckTitle.trim()}`);
  if (input.deckDescription?.trim()) contextLines.push(`About: ${input.deckDescription.trim()}`);
  const fillsMemoryAid = [...writing].some((i) => MEMORY_AID_LABELS.has(toFieldLabelId(fields[i]!.label) ?? ''));
  const interestRule = fillsMemoryAid ? interestHookRule(input.interests) : null;

  const cardLines = cards.map((card, n) => {
    const fill = new Set(card.cells);
    const known: Record<string, string> = {};
    for (const i of visible) {
      const value = (card.content[i] ?? '').trim();
      if (value && !fill.has(i)) known[String(i + 1)] = value;
    }
    return JSON.stringify({ card: n + 1, known, fill: card.cells.map((i) => i + 1) });
  });

  return [
    `You are ${APP_NAME}, a careful flashcard editor and multilingual tutor.`,
    'Write the missing cells of these flashcards. Each card is a row, and each numbered column has a fixed language and purpose:',
    ...columnLines,
    ...(sampleLines.length
      ? ['', 'Values other cards already have in these columns. Match their length, format and style:', ...sampleLines]
      : []),
    ...(contextLines.length ? ['', ...contextLines] : []),
    '',
    'Rules:',
    "- Write each value only in its column's language, exactly as the column describes.",
    "- Base each value on the card's known cells, and keep a card's values consistent with each other.",
    '- Use "" only where a column allows it.',
    '- Write plain text: no column names, labels, surrounding quotes or markdown.',
    ...(interestRule ? [`- ${interestRule}`] : []),
    ...(input.retry
      ? [
          "- Earlier answers for these cells were rejected for the wrong language or format, or for not using the card's word. Follow the column descriptions exactly.",
        ]
      : []),
    '',
    'Cards ("known" maps column numbers to existing values; "fill" lists the columns to write, in order):',
    ...cardLines,
    '',
    'Return ONLY valid JSON (no markdown fences) with one entry for every column in each card\'s "fill" list, in that order:',
    '{"cells":[{"card":1,"field":3,"value":"..."}]}',
  ].join('\n');
}

/** Constrains on-device replies to the shape `normalizeFillCells` reads. */
export const FILL_CELLS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    cells: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          card: { type: 'integer' },
          field: { type: 'integer' },
          value: { type: 'string' },
        },
        required: ['card', 'field', 'value'],
      },
    },
  },
  required: ['cells'],
} as const;

interface RawFillCell {
  card?: unknown;
  field?: unknown;
  value?: unknown;
}

const WRAPPING_QUOTES: readonly [string, string][] = [
  ['"', '"'],
  ['“', '”'],
  ['「', '」'],
];

function cleanValue(value: unknown): string {
  let text = typeof value === 'string' ? value : value == null ? '' : String(value);
  text = text.trim();
  for (const [open, close] of WRAPPING_QUOTES) {
    if (text.length >= 2 && text.startsWith(open) && text.endsWith(close)) {
      const inner = text.slice(open.length, -close.length);
      if (!inner.includes(open) && !inner.includes(close)) text = inner.trim();
    }
  }
  return text;
}

/**
 * Maps the model's reply back onto card ids and 0-based columns. Cells that weren't
 * asked for are dropped, and only the first value for a cell is kept.
 */
export function normalizeFillCells(raw: unknown, input: FillFieldsInput): FillFieldsOutput {
  const rawCells = (raw as { cells?: unknown } | null)?.cells;
  const list: RawFillCell[] = Array.isArray(rawCells) ? rawCells : [];
  const requested = new Set(input.cards.flatMap((c, n) => c.cells.map((i) => `${n}:${i}`)));
  const seen = new Set<string>();
  const cells: FilledCell[] = [];

  for (const item of list) {
    const n = Number(item?.card) - 1;
    const field = Number(item?.field) - 1;
    const key = `${n}:${field}`;
    if (!Number.isInteger(n) || !Number.isInteger(field) || !requested.has(key) || seen.has(key)) continue;
    seen.add(key);
    cells.push({ cardId: input.cards[n]!.id, field, value: cleanValue(item.value) });
  }
  return { cells };
}

/**
 * Languages a fill request reads or writes: those of the columns being written
 * and of the columns with known values. Used to decide whether it can run on device.
 */
export function fillCellsLangs(input: FillFieldsInput): string[] {
  const langs = new Set<string>();
  for (const card of input.cards) {
    const fill = new Set(card.cells);
    input.fields.forEach((field, i) => {
      const lang = input.columns[i]?.lang;
      if (lang === undefined || field.type !== 'text') return;
      if (fill.has(i) || (card.content[i] ?? '').trim()) langs.add(lang);
    });
  }
  return [...langs];
}
