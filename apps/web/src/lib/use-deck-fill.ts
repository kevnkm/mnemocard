import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { fillDeck, type FillDeckInput, type FillDeckResult, type HybridAIClient } from '@mnemocard/ai';

export interface FillableCard {
  id: string;
  content: string[];
}

/** A cell AI wrote. Columns are tracked by id, so reordering them mid-fill doesn't matter. */
interface FillWrite {
  cardId: string;
  fieldId: string;
  before: string;
  after: string;
}

const cellKey = (cardId: string, fieldId: string) => `${cardId}\u0000${fieldId}`;

/**
 * `cards` with `writes` applied, or reverted. A cell only changes while it still
 * holds the value it had before (or, to revert, the value AI wrote), so nothing
 * the user typed in the meantime is lost.
 */
function changeCells<C extends FillableCard>(
  cards: C[],
  writes: readonly FillWrite[],
  fieldIds: readonly string[],
  direction: 'apply' | 'revert'
): C[] {
  const byCard = new Map<string, FillWrite[]>();
  for (const w of writes) byCard.set(w.cardId, [...(byCard.get(w.cardId) ?? []), w]);
  return cards.map((card) => {
    const own = byCard.get(card.id);
    if (!own) return card;
    const content = [...card.content];
    let changed = false;
    for (const w of own) {
      const i = fieldIds.indexOf(w.fieldId);
      const [from, to] = direction === 'apply' ? [w.before, w.after] : [w.after, w.before];
      if (i === -1 || (content[i] ?? '') !== from) continue;
      content[i] = to;
      changed = true;
    }
    return changed ? { ...card, content } : card;
  });
}

/**
 * Fills a draft deck's empty cells with AI, writing them into `setCards` as each
 * request finishes. Tracks which cells AI wrote, so they can be highlighted until
 * edited and the last fill can be undone.
 */
export function useDeckFill<C extends FillableCard>(
  setCards: Dispatch<SetStateAction<C[]>>,
  fieldIds: readonly string[]
) {
  const fieldIdsRef = useRef(fieldIds);
  useEffect(() => {
    fieldIdsRef.current = fieldIds;
  }, [fieldIds]);

  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<FillDeckResult | null>(null);
  const [lastWrites, setLastWrites] = useState<readonly FillWrite[]>([]);
  const [aiValues, setAiValues] = useState<ReadonlyMap<string, string>>(() => new Map());
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  /** Runs a fill. `fieldIds` must line up with `input.fields`. Throws when the first request fails. */
  const run = useCallback(
    async (client: Pick<HybridAIClient, 'fillFields'>, input: FillDeckInput, ids: readonly string[]) => {
      const controller = new AbortController();
      controllerRef.current = controller;
      const before = new Map(input.cards.map((c) => [c.id, c.content]));
      const writes: FillWrite[] = [];
      setResult(null);
      setLastWrites([]);
      setProgress({ done: 0, total: 0 });
      try {
        const outcome = await fillDeck(client, input, {
          signal: controller.signal,
          onProgress: (done, total) => setProgress({ done, total }),
          onCells: (cells) => {
            const batch = cells.flatMap((cell): FillWrite[] => {
              const fieldId = ids[cell.field];
              if (fieldId === undefined) return [];
              const prior = before.get(cell.cardId)?.[cell.field] ?? '';
              return [{ cardId: cell.cardId, fieldId, before: prior, after: cell.value }];
            });
            writes.push(...batch);
            setCards((prev) => changeCells(prev, batch, fieldIdsRef.current, 'apply'));
            setAiValues((prev) => {
              const next = new Map(prev);
              for (const w of batch) next.set(cellKey(w.cardId, w.fieldId), w.after);
              return next;
            });
          },
        });
        setResult(outcome);
        return outcome;
      } finally {
        if (controllerRef.current === controller) controllerRef.current = null;
        setLastWrites(writes);
        setProgress(null);
      }
    },
    [setCards]
  );

  const cancel = useCallback(() => controllerRef.current?.abort(), []);

  /** Puts back what the last fill replaced, in cells the user hasn't edited since. */
  const undo = useCallback(() => {
    setCards((prev) => changeCells(prev, lastWrites, fieldIdsRef.current, 'revert'));
    setAiValues((prev) => {
      const next = new Map(prev);
      for (const w of lastWrites) {
        const key = cellKey(w.cardId, w.fieldId);
        if (next.get(key) === w.after) next.delete(key);
      }
      return next;
    });
    setLastWrites([]);
    setResult(null);
  }, [lastWrites, setCards]);

  /** Accepts the filled cells, clearing their AI highlight and dismissing the result. */
  const confirm = useCallback(() => {
    setAiValues(new Map());
    setLastWrites([]);
    setResult(null);
  }, []);

  const dismiss = useCallback(() => setResult(null), []);

  /** Whether `value` in this cell is still what AI wrote there. */
  const isAIFilled = useCallback(
    (cardId: string, fieldId: string, value: string) =>
      value !== '' && aiValues.get(cellKey(cardId, fieldId)) === value,
    [aiValues]
  );

  return {
    busy: progress !== null,
    progress,
    result,
    canUndo: lastWrites.length > 0,
    run,
    cancel,
    undo,
    confirm,
    dismiss,
    isAIFilled,
  };
}
