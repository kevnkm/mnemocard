import type { ColumnFillPlan, FieldConfig, MnemonicPayload } from '@mnemocard/core';

/**
 * The cloud Gemini model used when Remote Config doesn't set one. Use a stable model
 * from https://firebase.google.com/docs/ai-logic/models, not a preview, so it isn't
 * shut down without notice. The iOS and Android apps keep their own copy in `HybridAI`.
 */
export const DEFAULT_CLOUD_MODEL = 'gemini-3.8-flash';

export const HybridInferenceMode = {
  ONLY_ON_DEVICE: 'only_on_device',
  PREFER_ON_DEVICE: 'prefer_on_device',
  PREFER_IN_CLOUD: 'prefer_in_cloud',
  ONLY_IN_CLOUD: 'only_in_cloud',
} as const;
export type HybridInferenceMode =
  (typeof HybridInferenceMode)[keyof typeof HybridInferenceMode];

export const HybridInferenceSource = {
  ON_DEVICE: 'on_device',
  IN_CLOUD: 'in_cloud',
} as const;
export type HybridInferenceSource =
  (typeof HybridInferenceSource)[keyof typeof HybridInferenceSource];

export type ThinkingLevelOption = 'minimal' | 'low' | 'medium' | 'high';

export interface GenerateStreamHandlers {
  onThought?: (thoughtSummary: string, delta: string) => void;
  onResponseChunk?: (finalResponse: string, delta: string) => void;
  thinkingLevel?: ThinkingLevelOption;
}

/** What a deck generation is doing, for status text. */
export type GenerateDeckStage =
  | { stage: 'starting' }
  /** The model's own heading from its thought summary, when it has one. */
  | { stage: 'thinking'; heading?: string }
  | { stage: 'writing_details' }
  /** `index` is the 1-based card being written, never more than `total`. */
  | { stage: 'writing_card'; index: number; total: number; term?: string }
  | { stage: 'retrying' };

export interface GenerateDeckHandlers extends GenerateStreamHandlers {
  onStage?: (stage: GenerateDeckStage) => void;
  /**
   * Cards finished since the last call, checked the same way as the final result.
   * The final result's cards start with every card passed here, in order.
   */
  onCards?: (cards: GeneratedCardDraft[]) => void;
}

export interface HybridTelemetry {
  inferenceSource: HybridInferenceSource;
  inferenceMode: HybridInferenceMode;
  latencyMs: number;
  runtimeLabel: string;
  appCheckEnabled: boolean;
  thoughtsTokenCount?: number;
  outputTokenCount?: number;
}

export interface HybridResult<T> {
  data: T;
  telemetry: HybridTelemetry;
}

export interface GenerateDeckInput {
  topicOrNotes: string;
  cardCount: number;
  language?: string;
  category?: string;
  subject?: string;
  interests?: string[];
  fieldConfigs?: FieldConfig[];
  /** Main terms of the deck's existing cards, so new cards don't repeat them. */
  existingTerms?: string[];
}

export interface GeneratedCardDraft {
  content: string[];
  mnemonic?: MnemonicPayload;
}

export interface GeneratedDeckOutput {
  title: string;
  description: string;
  category: string;
  subject: string;
  cards: GeneratedCardDraft[];
}

export interface EvaluateRecallInput {
  term: string;
  expectedDefinition: string;
  userAnswer: string;
  language?: string;
}

export interface EvaluateRecallOutput {
  score: number;
  isCorrect: boolean;
  feedback: string;
  memoryTip: string;
}

export interface GenerateCardMnemonicInput {
  term: string;
  definition: string;
  /** The user's interests from onboarding, used to make the hook personal. */
  interests?: readonly string[];
  language?: string;
}

export interface GenerateCardMnemonicOutput {
  /** One or two sentences that tie the term to its meaning. */
  mnemonic: string;
}

/** A filled value from another card, shown to the model as a style sample. */
export interface FillSample {
  /** The sample card's main term, when the sample isn't from that column. */
  term?: string;
  value: string;
}

export interface FillFieldsCard {
  id: string;
  content: readonly string[];
  /** Column indexes to write, in the order to write them. */
  cells: readonly number[];
}

export interface FillFieldsInput {
  fields: readonly FieldConfig[];
  /** Column plans for the whole deck, so every request follows the same rules. */
  columns: readonly ColumnFillPlan[];
  cards: readonly FillFieldsCard[];
  /** Filled values from other cards, by column index. */
  samples?: Readonly<Record<number, readonly FillSample[]>>;
  deckTitle?: string;
  deckDescription?: string;
  interests?: readonly string[];
  /** Set when asking again for cells whose first values failed the checks. */
  retry?: boolean;
}

export interface FilledCell {
  cardId: string;
  field: number;
  value: string;
}

export interface FillFieldsOutput {
  /** Only cells that were asked for, at most one per card and column. */
  cells: FilledCell[];
}

export interface SuggestColumnsInput {
  topicOrNotes: string;
  fields: readonly FieldConfig[];
  /** UI language for the short explanation, e.g. "English", "Japanese". */
  language?: string;
}

export interface ColumnLangChange {
  /** 0-based index in `fields`. */
  field: number;
  /** Suggested BCP 47 language code from `FIELD_LANGUAGES`. */
  lang: string;
}

export interface SuggestedColumn {
  /** Canonical field label id, e.g. "kanji", "reading", "romaji". */
  label: string;
  /** BCP 47 language code, or undefined for language-neutral labels. */
  lang?: string;
}

export interface ColumnSuggestion {
  /** Short user-facing explanation of why these changes fit the topic. */
  reason: string;
  /** Language changes to existing columns. */
  changes: ColumnLangChange[];
  /** Additional columns to add, within the 5-column limit. */
  add: SuggestedColumn[];
}

export interface HybridAIClient {
  getMode(): HybridInferenceMode;
  setMode(mode: HybridInferenceMode): void;
  generateDeck(
    input: GenerateDeckInput,
    options?: GenerateDeckHandlers
  ): Promise<HybridResult<GeneratedDeckOutput>>;
  fillFields(
    input: FillFieldsInput,
    options?: GenerateStreamHandlers
  ): Promise<HybridResult<FillFieldsOutput>>;
  evaluateRecall(
    input: EvaluateRecallInput,
    options?: GenerateStreamHandlers
  ): Promise<HybridResult<EvaluateRecallOutput>>;
  suggestColumns?(
    input: SuggestColumnsInput,
    options?: GenerateStreamHandlers
  ): Promise<HybridResult<ColumnSuggestion | null>>;
}
