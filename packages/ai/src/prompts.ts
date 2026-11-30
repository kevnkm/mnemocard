import {
  findMainTermIndex,
  LIBRARY_CATEGORIES,
  planColumns,
  toFieldLabelId,
  type ColumnFillPlan,
  type FieldConfig,
} from '@mnemocard/core';

import { checkFilledCell } from './fill-checks';
import { columnHeading, columnName, describeFillColumn, MEMORY_AID_LABELS } from './fill-prompt';
import type {
  EvaluateRecallInput,
  EvaluateRecallOutput,
  GenerateCardMnemonicInput,
  GenerateCardMnemonicOutput,
  GenerateDeckInput,
  GeneratedDeckOutput,
} from './types';

/** How many interests a card mnemonic prompt lists. */
const MAX_MNEMONIC_INTERESTS = 8;

const APP_NAME = 'MnemoCard';

/** How many of the deck's existing terms the deck prompt lists, so new cards don't repeat them. */
const MAX_EXISTING_TERMS = 60;

/**
 * One line per field saying what goes in it, e.g. `2. definition (Korean): A concise
 * definition of column 1 (term), written in Korean.` Columns AI doesn't write
 * (media, an example in a language other than the term's…) are always "", as
 * when filling cards.
 */
export function describeDeckFields(fields: readonly FieldConfig[]): string[] {
  const columns = planColumns(fields);
  return fields.map((_, i) => {
    const description = columns[i]!.blocked ? 'always ""' : describeFillColumn(fields, columns, i);
    return `${columnHeading(fields, columns, i)}: ${description}`;
  });
}

/**
 * Rules that keep each generated value in its own column. Without them models
 * pack a definition and a memory hook into the term ("Tempo: Speed [like running]")
 * or write a definition as a mnemonic.
 */
function deckFieldRules(fields: readonly FieldConfig[], columns: readonly ColumnFillPlan[]): string[] {
  const ref = (i: number) => `column ${i + 1} (${columnName(fields[i]!)})`;
  const mainTerm = findMainTermIndex(fields);
  const memoryAids = memoryAidColumns(fields, columns);
  return [
    'Rules:',
    '- Each entry holds only what its column describes, as plain text with no brackets, labels, markdown or notes meant for another column.',
    ...(mainTerm !== -1 && !columns[mainTerm]!.blocked
      ? [`- Column ${mainTerm + 1} holds only the ${columnName(fields[mainTerm]!)} itself, with no definition or explanation.`]
      : []),
    memoryAids.length
      ? `- Memory hooks, imagery and analogies go only in ${memoryAids.map(ref).join(' and ')}; every other column states facts plainly.`
      : '- State facts plainly, with no memory tricks, imagery or analogies.',
    '- If a column cannot apply to a card at all (e.g. a formula for a vocabulary word), write "" for it instead of forcing something in.',
  ];
}

function memoryAidColumns(fields: readonly FieldConfig[], columns: readonly ColumnFillPlan[]): number[] {
  return fields
    .map((_, i) => i)
    .filter((i) => !columns[i]!.blocked && MEMORY_AID_LABELS.has(toFieldLabelId(fields[i]!.label) ?? ''));
}

/** The library's categories and their subjects, one line each, for the model to pick from. */
function libraryLines(): string[] {
  return [
    'Pick the most specific "category" and "subject" from this library (category: its subjects), using the ids exactly as written:',
    ...LIBRARY_CATEGORIES.map((c) => `- ${c.id}: ${c.subjects.join(', ')}`),
    'Decks teaching a language\'s words, phrases, or grammar go under "languages" with that language as "subject" (e.g. Japanese travel vocabulary -> "languages" / "japanese").',
    'If a category fits but no subject does, set "subject" to "". Use "other" / "other" only when nothing in the library fits.',
  ];
}

export function buildGenerateDeckPrompt(input: GenerateDeckInput): string {
  const language = input.language || 'English';
  const fields = input.fieldConfigs?.length ? input.fieldConfigs : null;
  const columns = fields ? planColumns(fields) : null;
  // Decks without fields get the classic term, definition and mnemonic card.
  const writesMemoryAids = !fields || !columns || memoryAidColumns(fields, columns).length > 0;
  const interestsText =
    input.interests && input.interests.length > 0
      ? `Personalize mnemonic hooks around these user interests when helpful: ${input.interests.join(', ')}.`
      : 'Use vivid, concrete everyday imagery for memory hooks.';
  const exampleContent = fields
    ? `[${fields.map((_, i) => `"field ${i + 1}"`).join(', ')}]`
    : '["Term or prompt", "Concise clear definition", "One-sentence vivid mnemonic story"]';
  const existing = (input.existingTerms ?? [])
    .map((term) => term.trim())
    .filter(Boolean)
    .slice(0, MAX_EXISTING_TERMS);

  return [
    writesMemoryAids
      ? `You are ${APP_NAME}, an expert learning-science and mnemonic tutor.`
      : `You are ${APP_NAME}, an expert tutor who writes clear, accurate flashcards.`,
    fields
      ? `Generate a flashcard study deck of exactly ${input.cardCount} cards. Write the title and description in ${language}.`
      : `Generate a flashcard study deck of exactly ${input.cardCount} cards in ${language}.`,
    ...(fields && columns
      ? [
          `Each card's "content" has exactly ${fields.length} entries, in this order, each in the language given:`,
          ...describeDeckFields(fields),
          ...deckFieldRules(fields, columns),
        ]
      : []),
    ...(existing.length
      ? [`The deck already has cards for ${JSON.stringify(existing)}. Write cards for other items.`]
      : []),
    ...(writesMemoryAids ? [interestsText] : []),
    ...libraryLines(),
    'Return ONLY valid JSON matching this exact structure (no markdown fences):',
    '{',
    '  "title": "Short engaging deck title",',
    '  "description": "One-sentence summary of what the deck teaches",',
    '  "category": "<category id>",',
    '  "subject": "<subject id, or empty>",',
    '  "cards": [',
    '    {',
    `      "content": ${exampleContent}`,
    '    }',
    '  ]',
    '}',
    '',
    `Topic or study notes:\n${input.topicOrNotes.trim()}`,
  ].join('\n');
}

export function buildEvaluateRecallPrompt(input: EvaluateRecallInput): string {
  const language = input.language || 'English';
  return [
    `You are ${APP_NAME}, an encouraging active-recall tutor.`,
    `Grade the learner's free-recall answer semantically in ${language}.`,
    `Prompt/Term: ${input.term}`,
    `Expected Meaning: ${input.expectedDefinition}`,
    `Learner Answer: ${input.userAnswer}`,
    'Return ONLY valid JSON:',
    '{"score":0.85,"isCorrect":true,"feedback":"1 concise encouraging sentence","memoryTip":"1 brief retention nudge"}',
  ].join('\n');
}

/**
 * Asks for one memory hook for a single card, built around the learner's interests.
 * The iOS and Android apps mirror this prompt in MnemonicPrompt.
 */
export function buildCardMnemonicPrompt(input: GenerateCardMnemonicInput): string {
  const language = input.language || 'English';
  const interests = (input.interests ?? [])
    .map((interest) => interest.trim())
    .filter(Boolean)
    .slice(0, MAX_MNEMONIC_INTERESTS);
  return [
    `You are ${APP_NAME}, an expert learning-science and mnemonic tutor.`,
    `Write one vivid, memorable mnemonic in ${language} that links the term to its meaning.`,
    interests.length
      ? `Build the image around one of the learner's interests: ${interests.join(', ')}.`
      : 'Use vivid, concrete everyday imagery.',
    'Use a sound-alike, story, acronym or analogy, whichever fits best. Keep it to one or two sentences and keep the facts accurate.',
    `Term: ${input.term}`,
    `Meaning: ${input.definition}`,
    'Return ONLY valid JSON:',
    '{"mnemonic":"One or two sentence memory hook"}',
  ].join('\n');
}

export function normalizeCardMnemonic(raw: Partial<GenerateCardMnemonicOutput>): GenerateCardMnemonicOutput {
  const mnemonic = typeof raw.mnemonic === 'string' ? raw.mnemonic.trim() : '';
  if (!mnemonic) throw new Error('The model did not return a mnemonic.');
  return { mnemonic };
}

/** A model reply that isn't the JSON asked for, or has nothing usable in it. */
export class InvalidModelReplyError extends Error {
  /** The reply as received, for debugging. */
  readonly rawText?: string;

  constructor(message: string, rawText?: string) {
    super(message);
    this.name = 'InvalidModelReplyError';
    this.rawText = rawText;
  }
}

export function extractJsonObject<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const slice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? cleaned.slice(firstBrace, lastBrace + 1)
      : cleaned;

  return JSON.parse(slice) as T;
}

/**
 * A generated card's content shaped to the deck's fields: one entry per field, ""
 * in columns AI doesn't write, and "" for values in the wrong script or format
 * (an example that isn't in the term's language), as when filling cards.
 */
function keepValidCells(
  fields: readonly FieldConfig[],
  columns: readonly ColumnFillPlan[],
  content: readonly string[]
): string[] {
  const shaped = fields.map((_, i) => (columns[i]!.blocked ? '' : (content[i] ?? '')));
  return shaped.map((value, i) => {
    if (!value) return value;
    const column = columns[i]!;
    const anchorValue = column.anchor === undefined ? undefined : shaped[column.anchor];
    const check = checkFilledCell({ value, field: fields[i]!, column, anchorValue });
    return !check.ok && check.hard ? '' : value;
  });
}

/** A library id as a model might write it: "Music Theory", "music_theory", "Other > Music Theory" → "music-theory". */
function toLibraryId(value: unknown): string {
  if (typeof value !== 'string') return '';
  const last = value.split(/[>›/]/).pop() ?? '';
  return last
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

interface LibraryPlacement {
  category: string;
  /** "" when no subject fits. */
  subject: string;
}

function findSubject(value: unknown): LibraryPlacement | undefined {
  const id = toLibraryId(value);
  if (!id || id === 'other') return undefined;
  const category = LIBRARY_CATEGORIES.find((c) => c.subjects.includes(id));
  return category ? { category: category.id, subject: id } : undefined;
}

/**
 * Matches a category and subject a model wrote to the library's own ids. A known
 * subject decides the category, even one written in the category field; otherwise
 * a known category is kept with no subject, except Other, which becomes Other > Other.
 */
function placeInLibrary(category: unknown, subject: unknown): LibraryPlacement | undefined {
  const bySubject = findSubject(subject) ?? findSubject(category);
  if (bySubject) return bySubject;
  const id = toLibraryId(category);
  const match = id ? LIBRARY_CATEGORIES.find((c) => c.id === id || toLibraryId(c.label) === id) : undefined;
  if (!match) return undefined;
  // "Other" with no subject of its own is filed under Other > Other.
  return { category: match.id, subject: match.id === 'other' ? 'other' : '' };
}

export function normalizeGeneratedDeck(
  raw: Partial<GeneratedDeckOutput> | null,
  fallback: GenerateDeckInput
): GeneratedDeckOutput {
  const reply: Partial<GeneratedDeckOutput> = raw && typeof raw === 'object' ? raw : {};
  const cards = Array.isArray(reply.cards) ? reply.cards : [];
  const fields = fallback.fieldConfigs?.length ? fallback.fieldConfigs : null;
  const columns = fields ? planColumns(fields) : null;
  const placement = placeInLibrary(reply.category, reply.subject) ??
    placeInLibrary(fallback.category, fallback.subject) ?? { category: 'other', subject: 'other' };
  return {
    title: typeof reply.title === 'string' && reply.title.trim() ? reply.title.trim() : 'Generated Study Deck',
    description:
      typeof reply.description === 'string' && reply.description.trim()
        ? reply.description.trim()
        : `Study deck generated from ${fallback.topicOrNotes.slice(0, 60)}`,
    category: placement.category,
    subject: placement.subject,
    cards: cards
      .filter((c) => Array.isArray(c?.content) && c.content.length >= 2)
      .map((c) => {
        const content = c.content.map((item) => String(item ?? '').trim());
        return {
          content: fields && columns ? keepValidCells(fields, columns, content) : content,
          mnemonic: c.mnemonic,
        };
      })
      .filter((c) => c.content.some(Boolean)),
  };
}

export interface BlankColumn {
  /** The column's index in the deck's fields. */
  field: number;
  /** How many of the cards have nothing in it. */
  cards: number;
}

/**
 * Columns generated cards left blank: the model found they don't apply to a card,
 * or a value was dropped for the wrong language or format. Columns AI never writes
 * (media, blocked) aren't listed, since the editor already warns about those.
 */
export function findBlankColumns(
  fields: readonly FieldConfig[],
  cards: readonly { content: readonly string[] }[]
): BlankColumn[] {
  const columns = planColumns(fields);
  return fields.flatMap((_, i) => {
    if (columns[i]!.blocked) return [];
    const count = cards.filter((c) => !(c.content[i] ?? '').trim()).length;
    return count ? [{ field: i, cards: count }] : [];
  });
}

export function normalizeRecallOutput(raw: Partial<EvaluateRecallOutput>): EvaluateRecallOutput {
  const score = typeof raw.score === 'number' ? Math.min(1, Math.max(0, raw.score)) : 0.5;
  return {
    score,
    isCorrect: typeof raw.isCorrect === 'boolean' ? raw.isCorrect : score >= 0.7,
    feedback: typeof raw.feedback === 'string' && raw.feedback.trim() ? raw.feedback : 'Good effort — compare with the definition.',
    memoryTip: typeof raw.memoryTip === 'string' ? raw.memoryTip : '',
  };
}
