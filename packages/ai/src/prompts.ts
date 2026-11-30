import { planColumns, type ColumnFillPlan, type FieldConfig } from '@mnemocard/core';

import { checkFilledCell } from './fill-checks';
import { columnHeading, describeFillColumn } from './fill-prompt';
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

export function buildGenerateDeckPrompt(input: GenerateDeckInput): string {
  const language = input.language || 'English';
  const fields = input.fieldConfigs?.length ? input.fieldConfigs : null;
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
    `You are ${APP_NAME}, an expert learning-science and mnemonic tutor.`,
    fields
      ? `Generate a flashcard study deck of exactly ${input.cardCount} cards. Write the title and description in ${language}.`
      : `Generate a flashcard study deck of exactly ${input.cardCount} cards in ${language}.`,
    ...(fields
      ? [
          `Each card's "content" has exactly ${fields.length} entries, in this order, each in the language given:`,
          ...describeDeckFields(fields),
        ]
      : []),
    ...(existing.length
      ? [`The deck already has cards for ${JSON.stringify(existing)}. Write cards for other items.`]
      : []),
    interestsText,
    'Return ONLY valid JSON matching this exact structure (no markdown fences):',
    '{',
    '  "title": "Short engaging deck title",',
    '  "description": "One-sentence summary of what the deck teaches",',
    `  "category": "${input.category || 'other'}",`,
    `  "subject": "${input.subject || 'general'}",`,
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

export function normalizeGeneratedDeck(
  raw: Partial<GeneratedDeckOutput>,
  fallback: GenerateDeckInput
): GeneratedDeckOutput {
  const cards = Array.isArray(raw.cards) ? raw.cards : [];
  const fields = fallback.fieldConfigs?.length ? fallback.fieldConfigs : null;
  const columns = fields ? planColumns(fields) : null;
  return {
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Generated Study Deck',
    description:
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim()
        : `Study deck generated from ${fallback.topicOrNotes.slice(0, 60)}`,
    category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : fallback.category || 'other',
    subject: typeof raw.subject === 'string' && raw.subject.trim() ? raw.subject.trim() : fallback.subject || 'general',
    cards: cards
      .filter((c) => Array.isArray(c?.content) && c.content.length >= 2)
      .map((c) => {
        const content = c.content.map((item) => String(item ?? '').trim());
        return {
          content: fields && columns ? keepValidCells(fields, columns, content) : content,
          mnemonic: c.mnemonic,
        };
      }),
  };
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
