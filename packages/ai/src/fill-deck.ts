import { planFill, type CardFillPlan, type FieldConfig, type FillCard, type FillPlan } from '@mnemocard/core';
import { checkFilledCell } from './fill-checks';
import {
  HybridInferenceSource,
  type FilledCell,
  type FillFieldsInput,
  type FillSample,
  type HybridAIClient,
  type HybridTelemetry,
} from './types';

/** Cards per request, and requests in flight. Runs start small, as on-device models have small contexts. */
const ON_DEVICE_BATCH = { cards: 5, parallel: 1 };
/** Used once a request has run in the cloud. */
const CLOUD_BATCH = { cards: 20, parallel: 3 };
const SAMPLES_PER_COLUMN = 3;

export interface FillDeckInput {
  fields: readonly FieldConfig[];
  cards: readonly FillCard[];
  /** Columns whose filled cells are written again too (see `planFill`). */
  rewrite?: readonly number[];
  deckTitle?: string;
  deckDescription?: string;
  interests?: readonly string[];
}

export interface FillDeckOptions {
  /** Called with cells that passed the checks, as each request finishes. */
  onCells?: (cells: FilledCell[]) => void;
  /** Cards done so far out of all cards with cells to write. */
  onProgress?: (done: number, total: number) => void;
  /** Stops new requests; replies that arrive afterwards are ignored. */
  signal?: AbortSignal;
}

export interface FillDeckResult {
  /** Cells written. */
  filled: number;
  /** Cells left empty because the column doesn't apply to the card. */
  notApplicable: number;
  /** Cells left as they were because no value passed the checks. */
  failed: number;
  /** Cards with at least one cell written. */
  cards: number;
  aborted: boolean;
  /** From the last request. */
  telemetry?: HybridTelemetry;
}

/**
 * Filled values from other cards, for each column that will be written. A column
 * being rewritten gets none, so the old values aren't copied, unless it's a custom
 * column that has nothing else to say what it holds.
 */
function collectSamples(input: FillDeckInput, plan: FillPlan): Record<number, FillSample[]> {
  const rewrite = new Set(input.rewrite ?? []);
  const writing = new Set(plan.cards.flatMap((c) => c.cells));
  const samples: Record<number, FillSample[]> = {};

  for (const i of writing) {
    if (rewrite.has(i) && plan.columns[i]!.kind !== 'custom') continue;
    const seen = new Set<string>();
    const list: FillSample[] = [];
    for (const card of input.cards) {
      const value = (card.content[i] ?? '').trim();
      if (!value || seen.has(value)) continue;
      seen.add(value);
      const term = plan.mainTerm !== -1 && plan.mainTerm !== i ? (card.content[plan.mainTerm] ?? '').trim() : '';
      list.push(term ? { term, value } : { value });
      if (list.length === SAMPLES_PER_COLUMN) break;
    }
    if (list.length) samples[i] = list;
  }
  return samples;
}

/**
 * Fills a deck's empty cells (and any `rewrite` columns) with AI, following
 * `planFill`. Each value is checked, cells that fail are asked for once more, and
 * a value that still fails is dropped. Never changes a cell `planFill` leaves out.
 */
export async function fillDeck(
  client: Pick<HybridAIClient, 'fillFields'>,
  input: FillDeckInput,
  options: FillDeckOptions = {}
): Promise<FillDeckResult> {
  const plan = planFill(input.fields, input.cards, { rewrite: input.rewrite });
  const result: FillDeckResult = { filled: 0, notApplicable: 0, failed: 0, cards: 0, aborted: false };
  if (plan.cellCount === 0) return result;

  const samples = collectSamples(input, plan);
  const sampleValues = (i: number) => samples[i]?.map((s) => s.value);
  // Rows as they're being filled, so a cell's check sees the anchor written before it.
  const rows = new Map(input.cards.map((c) => [c.id, [...c.content]]));
  const changedCards = new Set<string>();
  /** First-attempt values with only soft problems, kept in case the retry does worse. */
  const fallbacks = new Map<string, string>();
  const retries: CardFillPlan[] = [];
  let firstError: unknown;
  let done = 0;
  const aborted = () => options.signal?.aborted === true;

  const accept = (accepted: FilledCell[], cell: FilledCell) => {
    rows.get(cell.cardId)![cell.field] = cell.value;
    changedCards.add(cell.cardId);
    accepted.push(cell);
  };

  async function runBatch(batch: CardFillPlan[], retry: boolean): Promise<void> {
    const request: FillFieldsInput = {
      fields: input.fields,
      columns: plan.columns,
      cards: batch.map((c) => ({ id: c.id, content: [...rows.get(c.id)!], cells: c.cells })),
      samples,
      deckTitle: input.deckTitle,
      deckDescription: input.deckDescription,
      interests: input.interests,
      retry,
    };
    const response = await client.fillFields(request);
    if (aborted()) return;
    result.telemetry = response.telemetry;

    const returned = new Map(response.data.cells.map((c) => [`${c.cardId}:${c.field}`, c]));
    const accepted: FilledCell[] = [];
    for (const card of batch) {
      const row = rows.get(card.id)!;
      const redo: number[] = [];
      for (const field of card.cells) {
        const key = `${card.id}:${field}`;
        const cell = returned.get(key);
        const column = plan.columns[field]!;
        const check = cell
          ? checkFilledCell({
              value: cell.value,
              field: input.fields[field]!,
              column,
              anchorValue: column.anchor !== undefined ? row[column.anchor] : undefined,
              samples: sampleValues(field),
            })
          : ({ ok: false, problem: 'missing', hard: true } as const);

        if (check.ok) {
          if (check.notApplicable) result.notApplicable += 1;
          else accept(accepted, cell!);
        } else if (!retry) {
          redo.push(field);
          if (!check.hard) fallbacks.set(key, cell!.value);
        } else if (!check.hard) {
          accept(accepted, cell!);
        } else if (fallbacks.has(key)) {
          accept(accepted, { cardId: card.id, field, value: fallbacks.get(key)! });
        } else {
          result.failed += 1;
        }
      }
      if (redo.length) retries.push({ id: card.id, cells: redo });
    }

    result.filled += accepted.length;
    if (accepted.length) options.onCells?.(accepted);
  }

  /** After a request fails: first-pass cells get another try, retried cells keep a fallback or fail. */
  function giveUp(batch: CardFillPlan[], retry: boolean): void {
    if (!retry) {
      retries.push(...batch);
      return;
    }
    const accepted: FilledCell[] = [];
    for (const card of batch) {
      for (const field of card.cells) {
        const value = fallbacks.get(`${card.id}:${field}`);
        if (value !== undefined) accept(accepted, { cardId: card.id, field, value });
        else result.failed += 1;
      }
    }
    result.filled += accepted.length;
    if (accepted.length) options.onCells?.(accepted);
  }

  async function drain(queue: CardFillPlan[], retry: boolean, size: { cards: number }): Promise<void> {
    while (queue.length && !aborted()) {
      const batch = queue.splice(0, size.cards);
      try {
        await runBatch(batch, retry);
      } catch (err) {
        firstError ??= err;
        giveUp(batch, retry);
      }
      if (!retry) {
        done += batch.length;
        options.onProgress?.(done, plan.cards.length);
      }
    }
  }

  async function runAll(queue: CardFillPlan[], retry: boolean): Promise<void> {
    // One small request first. If it fails nothing else is tried, as the rest would
    // likely fail the same way; if it ran in the cloud, the rest go in larger,
    // parallel batches.
    const size = { ...ON_DEVICE_BATCH };
    const first = queue.splice(0, size.cards);
    if (!retry && done === 0) {
      await runBatch(first, retry);
      done += first.length;
      options.onProgress?.(done, plan.cards.length);
    } else {
      await drain(first, retry, size);
    }
    const inCloud = result.telemetry?.inferenceSource === HybridInferenceSource.IN_CLOUD;
    const { cards, parallel } = inCloud ? CLOUD_BATCH : ON_DEVICE_BATCH;
    size.cards = cards;
    await Promise.all(Array.from({ length: parallel }, () => drain(queue, retry, size)));
  }

  await runAll([...plan.cards], false);
  if (retries.length && !aborted()) await runAll(retries, true);

  result.cards = changedCards.size;
  result.aborted = aborted();
  if (firstError !== undefined && result.filled === 0 && result.notApplicable === 0) throw firstError;
  return result;
}
