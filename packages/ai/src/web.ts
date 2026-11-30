import type { FirebaseApp } from 'firebase/app';
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  InferenceSource,
  Schema,
  ThinkingLevel,
  type GenerativeModel,
} from 'firebase/ai';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from 'firebase/app-check';
import {
  buildEvaluateRecallPrompt,
  buildGenerateDeckPrompt,
  extractJsonObject,
  InvalidModelReplyError,
  normalizeGeneratedDeck,
  normalizeRecallOutput,
} from './prompts';
import {
  buildFillCellsPrompt,
  fillCellsLangs,
  FILL_CELLS_JSON_SCHEMA,
  normalizeFillCells,
} from './fill-prompt';
import {
  buildSuggestColumnsPrompt,
  normalizeColumnSuggestion,
  SUGGEST_COLUMNS_JSON_SCHEMA,
} from './column-suggestions';
import { latestThoughtHeading, scanDeckStream } from './deck-stream';
import { fieldOutputLangs, planInference, toLangCode, type InferencePlan } from './output-languages';
import {
  DEFAULT_CLOUD_MODEL,
  HybridInferenceMode,
  HybridInferenceSource,
  type ColumnSuggestion,
  type EvaluateRecallInput,
  type EvaluateRecallOutput,
  type FillFieldsInput,
  type FillFieldsOutput,
  type GenerateDeckHandlers,
  type GenerateDeckInput,
  type GeneratedCardDraft,
  type GeneratedDeckOutput,
  type GenerateStreamHandlers,
  type HybridAIClient,
  type HybridResult,
  type HybridTelemetry,
  type SuggestColumnsInput,
  type ThinkingLevelOption,
} from './types';

export interface WebHybridAIConfig {
  firebaseApp: FirebaseApp;
  /** A function is read on every request, so the model can change at runtime. */
  cloudModel?: string | (() => string);
  initialMode?: HybridInferenceMode;
  thinkingLevel?: ThinkingLevelOption;
  reCaptchaEnterpriseSiteKey?: string;
  appCheckDebugToken?: string | boolean;
}

/** Requests per deck generation: the first, plus one more if its reply is unusable. */
const DECK_ATTEMPTS = 2;

const DECK_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    category: { type: 'string' },
    subject: { type: 'string' },
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          content: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['content'],
      },
    },
  },
  required: ['title', 'description', 'cards'],
} as const;

const DECK_FIREBASE_SCHEMA = Schema.object({
  properties: {
    title: Schema.string(),
    description: Schema.string(),
    category: Schema.string(),
    subject: Schema.string(),
    cards: Schema.array({
      items: Schema.object({
        properties: {
          content: Schema.array({ items: Schema.string() }),
        },
      }),
    }),
  },
  optionalProperties: ['category', 'subject'],
});

const RECALL_JSON_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'number' },
    isCorrect: { type: 'boolean' },
    feedback: { type: 'string' },
    memoryTip: { type: 'string' },
  },
  required: ['score', 'isCorrect', 'feedback', 'memoryTip'],
} as const;

const RECALL_FIREBASE_SCHEMA = Schema.object({
  properties: {
    score: Schema.number(),
    isCorrect: Schema.boolean(),
    feedback: Schema.string(),
    memoryTip: Schema.string(),
  },
});

const FILL_CELLS_FIREBASE_SCHEMA = Schema.object({
  properties: {
    cells: Schema.array({
      items: Schema.object({
        properties: {
          card: Schema.integer(),
          field: Schema.integer(),
          value: Schema.string(),
        },
      }),
    }),
  },
});

const SUGGEST_COLUMNS_FIREBASE_SCHEMA = Schema.object({
  properties: {
    suggest: Schema.boolean(),
    reason: Schema.string(),
    changes: Schema.array({
      items: Schema.object({
        properties: {
          field: Schema.integer(),
          lang: Schema.string(),
        },
      }),
    }),
    add: Schema.array({
      items: Schema.object({
        properties: {
          label: Schema.string(),
          lang: Schema.string(),
        },
        optionalProperties: ['lang'],
      }),
    }),
  },
});

/**
 * The deck in a finished reply. A reply that isn't valid JSON, usually one that
 * broke off, keeps the cards and fields it finished.
 */
function parseDeckReply(rawText: string, input: GenerateDeckInput): GeneratedDeckOutput {
  let parsed: Partial<GeneratedDeckOutput>;
  try {
    parsed = extractJsonObject<Partial<GeneratedDeckOutput>>(rawText);
  } catch {
    const scan = scanDeckStream(rawText);
    parsed = { ...scan.fields, cards: scan.cards } as Partial<GeneratedDeckOutput>;
  }
  return normalizeGeneratedDeck(parsed, input);
}

function toSdkInferenceMode(mode: HybridInferenceMode): InferenceMode {
  switch (mode) {
    case HybridInferenceMode.ONLY_ON_DEVICE:
      return InferenceMode.ONLY_ON_DEVICE;
    case HybridInferenceMode.PREFER_IN_CLOUD:
      return InferenceMode.PREFER_IN_CLOUD;
    case HybridInferenceMode.ONLY_IN_CLOUD:
      return InferenceMode.ONLY_IN_CLOUD;
    case HybridInferenceMode.PREFER_ON_DEVICE:
    default:
      return InferenceMode.PREFER_ON_DEVICE;
  }
}

function toSdkThinkingLevel(level: ThinkingLevelOption): ThinkingLevel {
  switch (level) {
    case 'minimal':
      return ThinkingLevel.MINIMAL;
    case 'low':
      return ThinkingLevel.LOW;
    case 'high':
      return ThinkingLevel.HIGH;
    case 'medium':
    default:
      return ThinkingLevel.MEDIUM;
  }
}

function mapSource(source?: InferenceSource): HybridInferenceSource {
  return source === InferenceSource.ON_DEVICE
    ? HybridInferenceSource.ON_DEVICE
    : HybridInferenceSource.IN_CLOUD;
}

export function createWebHybridAIClient(config: WebHybridAIConfig): HybridAIClient {
  let currentMode: HybridInferenceMode =
    config.initialMode ?? HybridInferenceMode.ONLY_ON_DEVICE;
  const resolveCloudModel = (): string =>
    (typeof config.cloudModel === 'function' ? config.cloudModel() : config.cloudModel) ??
    DEFAULT_CLOUD_MODEL;
  const defaultThinkingLevel: ThinkingLevelOption = config.thinkingLevel ?? 'medium';
  let appCheckInstance: AppCheck | null = null;

  if (typeof window !== 'undefined' && (config.reCaptchaEnterpriseSiteKey || config.appCheckDebugToken)) {
    if (config.appCheckDebugToken) {
      (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
        config.appCheckDebugToken;
    }
    if (config.reCaptchaEnterpriseSiteKey) {
      appCheckInstance = initializeAppCheck(config.firebaseApp, {
        provider: new ReCaptchaEnterpriseProvider(config.reCaptchaEnterpriseSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    }
  }

  const ai = getAI(config.firebaseApp, { backend: new GoogleAIBackend() });

  function getModel(
    plan: InferencePlan,
    responseConstraint?: object,
    responseSchema?: ReturnType<typeof Schema.object>,
    thinkingLevel: ThinkingLevelOption = defaultThinkingLevel,
    cloudModelName: string = resolveCloudModel()
  ): GenerativeModel {
    return getGenerativeModel(ai, {
      mode: toSdkInferenceMode(plan.mode),
      onDeviceParams: {
        createOptions: { expectedOutputs: [{ type: 'text', languages: plan.onDeviceLangs }] },
        ...(responseConstraint ? { promptOptions: { responseConstraint } } : {}),
      },
      inCloudParams: {
        model: cloudModelName,
        generationConfig: {
          responseMimeType: 'application/json',
          ...(responseSchema ? { responseSchema } : {}),
          thinkingConfig: {
            includeThoughts: true,
            thinkingLevel: toSdkThinkingLevel(thinkingLevel),
          },
        },
      },
    });
  }

  /** Streams a prompt's reply, passing thoughts and response text on as they arrive. */
  async function streamPrompt(
    prompt: string,
    outputLangs: readonly string[],
    responseConstraint?: object,
    responseSchema?: ReturnType<typeof Schema.object>,
    options?: GenerateStreamHandlers
  ): Promise<{ rawText: string; telemetry: HybridTelemetry }> {
    const startedAt = performance.now();
    const cloudModelName = resolveCloudModel();
    const model = getModel(
      planInference(currentMode, outputLangs),
      responseConstraint,
      responseSchema,
      options?.thinkingLevel,
      cloudModelName
    );
    const streamResult = await model.generateContentStream(prompt);

    let thoughtSummary = '';
    let finalResponse = '';

    for await (const chunk of streamResult.stream) {
      const parts = chunk.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        const text = 'text' in part && typeof part.text === 'string' ? part.text : '';
        if (!text) continue;
        if ('thought' in part && part.thought === true) {
          thoughtSummary += text;
          options?.onThought?.(thoughtSummary, text);
        } else {
          finalResponse += text;
          options?.onResponseChunk?.(finalResponse, text);
        }
      }
    }

    const aggregatedResponse = await streamResult.response;
    const rawText = finalResponse || aggregatedResponse.text();
    const source = mapSource(aggregatedResponse.inferenceSource);
    const usage = aggregatedResponse.usageMetadata;
    const thoughtsTokenCount = usage?.thoughtsTokenCount;
    const outputTokenCount = usage?.candidatesTokenCount;

    return {
      rawText,
      telemetry: {
        inferenceSource: source,
        inferenceMode: currentMode,
        latencyMs: Math.round(performance.now() - startedAt),
        runtimeLabel:
          source === HybridInferenceSource.ON_DEVICE
            ? 'Chrome Gemini Nano (On-Device)'
            : `Firebase AI Logic (${cloudModelName})`,
        appCheckEnabled: Boolean(appCheckInstance),
        thoughtsTokenCount,
        outputTokenCount,
      },
    };
  }

  async function runStructuredPrompt<T>(
    ...args: Parameters<typeof streamPrompt>
  ): Promise<{ parsed: T; telemetry: HybridTelemetry }> {
    const { rawText, telemetry } = await streamPrompt(...args);
    try {
      return { parsed: extractJsonObject<T>(rawText), telemetry };
    } catch {
      throw new InvalidModelReplyError("The model's reply wasn't valid JSON.", rawText);
    }
  }

  return {
    getMode: () => currentMode,
    setMode: (mode) => {
      currentMode = mode;
    },

    async generateDeck(
      input: GenerateDeckInput,
      options?: GenerateDeckHandlers
    ): Promise<HybridResult<GeneratedDeckOutput>> {
      const prompt = buildGenerateDeckPrompt(input);
      // The title and description use `language`, and each field has its own.
      const outputLangs = [toLangCode(input.language), ...fieldOutputLangs(input.fieldConfigs ?? [])];
      // Models, the on-device one especially, now and then reply with broken JSON
      // or no usable cards. That rarely happens twice in a row, so ask once more.
      let lastError: InvalidModelReplyError | undefined;
      for (let attempt = 1; attempt <= DECK_ATTEMPTS; attempt++) {
        // A retry stays "retrying" until the new reply arrives: a "starting" right after
        // it would be batched into the same render and hide it.
        options?.onStage?.(attempt > 1 ? { stage: 'retrying' } : { stage: 'starting' });
        let streamedCount = 0;
        const { rawText, telemetry } = await streamPrompt(prompt, outputLangs, DECK_JSON_SCHEMA, DECK_FIREBASE_SCHEMA, {
          thinkingLevel: options?.thinkingLevel,
          onThought: (summary, delta) => {
            options?.onThought?.(summary, delta);
            options?.onStage?.({ stage: 'thinking', heading: latestThoughtHeading(summary) });
          },
          onResponseChunk: (text, delta) => {
            options?.onResponseChunk?.(text, delta);
            const scan = scanDeckStream(text);
            const finished = scan.cards.slice(streamedCount);
            streamedCount = scan.cards.length;
            // Checked one by one like the final result, so streamed cards match its first cards.
            const cards = finished.length ? normalizeGeneratedDeck({ cards: finished as GeneratedCardDraft[] }, input).cards : [];
            if (cards.length) options?.onCards?.(cards);
            options?.onStage?.(
              scan.inCards
                ? {
                    stage: 'writing_card',
                    index: Math.min(scan.cards.length + 1, input.cardCount),
                    total: input.cardCount,
                    ...(scan.currentTerm ? { term: scan.currentTerm } : {}),
                  }
                : { stage: 'writing_details' }
            );
          },
        });

        const data = parseDeckReply(rawText, input);
        if (data.cards.length > 0) return { data, telemetry };
        lastError = new InvalidModelReplyError('The model returned no usable cards.', rawText);
        console.warn(`[AI] Deck reply ${attempt} of ${DECK_ATTEMPTS} was unusable: ${lastError.message}`, rawText);
      }
      throw lastError!;
    },

    async fillFields(
      input: FillFieldsInput,
      options?: GenerateStreamHandlers
    ): Promise<HybridResult<FillFieldsOutput>> {
      const { parsed, telemetry } = await runStructuredPrompt<unknown>(
        buildFillCellsPrompt(input),
        fillCellsLangs(input),
        FILL_CELLS_JSON_SCHEMA,
        FILL_CELLS_FIREBASE_SCHEMA,
        // Filling cells needs little reasoning, so it thinks less than deck generation.
        { thinkingLevel: 'low', ...options }
      );
      return { data: normalizeFillCells(parsed, input), telemetry };
    },

    async evaluateRecall(
      input: EvaluateRecallInput,
      options?: GenerateStreamHandlers
    ): Promise<HybridResult<EvaluateRecallOutput>> {
      const prompt = buildEvaluateRecallPrompt(input);
      const { parsed, telemetry } = await runStructuredPrompt<Partial<EvaluateRecallOutput>>(
        prompt,
        [toLangCode(input.language)],
        RECALL_JSON_SCHEMA,
        RECALL_FIREBASE_SCHEMA,
        options
      );
      return {
        data: normalizeRecallOutput(parsed),
        telemetry,
      };
    },

    async suggestColumns(
      input: SuggestColumnsInput,
      options?: GenerateStreamHandlers
    ): Promise<HybridResult<ColumnSuggestion | null>> {
      const { parsed, telemetry } = await runStructuredPrompt<unknown>(
        buildSuggestColumnsPrompt(input),
        [toLangCode(input.language)],
        SUGGEST_COLUMNS_JSON_SCHEMA,
        SUGGEST_COLUMNS_FIREBASE_SCHEMA,
        // Quick pre-generation check: minimal thinking to keep latency low.
        { thinkingLevel: 'minimal', ...options }
      );
      return {
        data: normalizeColumnSuggestion(parsed, input),
        telemetry,
      };
    },
  };
}
