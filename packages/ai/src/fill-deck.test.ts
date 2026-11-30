import { describe, expect, it, vi } from 'vitest';
import type { FieldConfig, FillCard } from '@mnemocard/core';

import { fillDeck } from './fill-deck';
import {
  HybridInferenceMode,
  HybridInferenceSource,
  type FilledCell,
  type FillFieldsInput,
  type HybridAIClient,
} from './types';

const text = (label: string, lang = 'en'): FieldConfig => ({ label, type: 'text', lang, role: 'none' });
const card = (id: string, ...content: string[]): FillCard => ({ id, content });

type Responder = (cardId: string, field: number, request: FillFieldsInput, attempt: number) => string | undefined;

/** A client that answers every requested cell with `respond`; `undefined` leaves the cell out. */
function fakeClient(respond: Responder, source: HybridInferenceSource = HybridInferenceSource.IN_CLOUD) {
  let attempt = 0;
  const fillFields = vi.fn<HybridAIClient['fillFields']>(async (request) => {
    attempt += 1;
    const cells: FilledCell[] = [];
    for (const c of request.cards) {
      for (const field of c.cells) {
        const value = respond(c.id, field, request, attempt);
        if (value !== undefined) cells.push({ cardId: c.id, field, value });
      }
    }
    return {
      data: { cells },
      telemetry: {
        inferenceSource: source,
        inferenceMode: HybridInferenceMode.PREFER_ON_DEVICE,
        latencyMs: 1,
        runtimeLabel: 'test',
        appCheckEnabled: false,
      },
    };
  });
  return { fillFields };
}

const vocab = [text('term'), text('definition', 'ko'), text('example'), text('synonym')];

/** Good values for the vocab deck. */
const good: Responder = (id, field) =>
  [`${id}`, `${id}의 뜻`, `I like the ${id}.`, ''][field];

describe('fillDeck', () => {
  it('fills only empty cells and reports them', async () => {
    const client = fakeClient(good);
    const onCells = vi.fn();
    const result = await fillDeck(
      client,
      { fields: vocab, cards: [card('apple', 'apple', '사과', '', ''), card('pear', 'pear', '', '', 'x')] },
      { onCells }
    );
    const written = onCells.mock.calls.flatMap(([cells]) => cells as FilledCell[]);
    expect(written).toEqual([
      { cardId: 'apple', field: 2, value: 'I like the apple.' },
      { cardId: 'pear', field: 1, value: 'pear의 뜻' },
      { cardId: 'pear', field: 2, value: 'I like the pear.' },
    ]);
    expect(result).toMatchObject({ filled: 3, notApplicable: 1, failed: 0, cards: 2, aborted: false });
  });

  it('does nothing when there is nothing to fill', async () => {
    const client = fakeClient(good);
    const result = await fillDeck(client, { fields: vocab, cards: [card('a', '', '', '', '')] });
    expect(client.fillFields).not.toHaveBeenCalled();
    expect(result.filled).toBe(0);
  });

  it('sends a small first request, then larger parallel ones in the cloud', async () => {
    const cards = Array.from({ length: 30 }, (_, i) => card(`c${i}`, `c${i}`, '', '', ''));
    const client = fakeClient(good);
    await fillDeck(client, { fields: vocab, cards });
    expect(client.fillFields.mock.calls.map(([r]) => r.cards.length)).toEqual([5, 20, 5]);
  });

  it('keeps requests small and sequential on device', async () => {
    const cards = Array.from({ length: 12 }, (_, i) => card(`c${i}`, `c${i}`, '', '', ''));
    const client = fakeClient(good, HybridInferenceSource.ON_DEVICE);
    const progress: number[] = [];
    await fillDeck(client, { fields: vocab, cards }, { onProgress: (done) => progress.push(done) });
    expect(client.fillFields.mock.calls.map(([r]) => r.cards.length)).toEqual([5, 5, 2]);
    expect(progress).toEqual([5, 10, 12]);
  });

  it('asks again for a cell in the wrong language and takes the retry', async () => {
    const client = fakeClient((id, field, _r, attempt) =>
      field === 1 ? (attempt === 1 ? 'meaning in English' : '사과') : good(id, field, _r, attempt)
    );
    const result = await fillDeck(client, { fields: vocab, cards: [card('apple', 'apple', '', 'An apple.', '')] });
    expect(client.fillFields).toHaveBeenCalledTimes(2);
    const retry = client.fillFields.mock.calls[1]![0];
    expect(retry.retry).toBe(true);
    expect(retry.cards).toEqual([{ id: 'apple', content: ['apple', '', 'An apple.', ''], cells: [1] }]);
    expect(result).toMatchObject({ filled: 1, failed: 0 });
  });

  it('drops a cell that fails twice', async () => {
    const onCells = vi.fn();
    const client = fakeClient((id, field, r, attempt) => (field === 1 ? 'still English' : good(id, field, r, attempt)));
    const result = await fillDeck(client, { fields: vocab, cards: [card('apple', 'apple', '', '', '')] }, { onCells });
    const written = onCells.mock.calls.flatMap(([cells]) => cells as FilledCell[]);
    expect(written.map((c) => c.field)).toEqual([2]);
    expect(result).toMatchObject({ filled: 1, failed: 1 });
  });

  it('counts a cell left out of the reply as missing and retries it', async () => {
    const client = fakeClient((id, field, r, attempt) => (field === 1 && attempt === 1 ? undefined : good(id, field, r, attempt)));
    const result = await fillDeck(client, { fields: vocab, cards: [card('apple', 'apple', '', 'An apple.', '')] });
    expect(client.fillFields).toHaveBeenCalledTimes(2);
    expect(result.filled).toBe(1);
  });

  it('keeps a soft-problem first value when the retry is worse', async () => {
    const onCells = vi.fn();
    const client = fakeClient((_id, field, _r, attempt) => {
      if (field !== 2) return undefined;
      return attempt === 1 ? 'I ate a fruit.' : '사과를 먹었다';
    });
    const result = await fillDeck(
      client,
      { fields: vocab, cards: [card('apple', 'apple', '사과', '', 'x')] },
      { onCells }
    );
    expect(onCells.mock.calls.flatMap(([cells]) => cells as FilledCell[])).toEqual([
      { cardId: 'apple', field: 2, value: 'I ate a fruit.' },
    ]);
    expect(result).toMatchObject({ filled: 1, failed: 0 });
  });

  it('checks an example against a term written in the same request', async () => {
    const client = fakeClient((_id, field) => ['apple', '', 'I ate an apple.', ''][field]);
    const result = await fillDeck(client, {
      fields: [text('term'), text('definition'), text('example')],
      cards: [card('a', '', 'A round fruit.', '')],
    });
    expect(client.fillFields).toHaveBeenCalledTimes(1);
    expect(result.filled).toBe(2);
  });

  it('sends samples paired with their term, but none for rewritten columns', async () => {
    const client = fakeClient(good);
    await fillDeck(client, {
      fields: vocab,
      cards: [card('apple', 'apple', '사과', 'I like apples.', ''), card('pear', 'pear', '', '', '')],
      rewrite: [2],
    });
    const request = client.fillFields.mock.calls[0]![0];
    expect(request.samples).toEqual({ 1: [{ term: 'apple', value: '사과' }] });
    expect(request.cards.find((c) => c.id === 'apple')!.cells).toEqual([2, 3]);
  });

  it('throws when the first request fails, without sending more', async () => {
    const client = { fillFields: vi.fn().mockRejectedValue(new Error('offline')) };
    const cards = Array.from({ length: 8 }, (_, i) => card(`c${i}`, `c${i}`, '', '', ''));
    await expect(fillDeck(client, { fields: vocab, cards })).rejects.toThrow('offline');
    expect(client.fillFields).toHaveBeenCalledTimes(1);
  });

  it('retries the cards of a later request that failed', async () => {
    const inner = fakeClient(good);
    let calls = 0;
    const client = {
      fillFields: vi.fn<HybridAIClient['fillFields']>(async (request, options) => {
        calls += 1;
        if (calls === 2) throw new Error('blip');
        return inner.fillFields(request, options);
      }),
    };
    const cards = Array.from({ length: 8 }, (_, i) => card(`c${i}`, `c${i}`, '', '', ''));
    const result = await fillDeck(client, { fields: vocab, cards });
    expect(client.fillFields.mock.calls.map(([r]) => [r.cards.length, r.retry])).toEqual([
      [5, false],
      [3, false],
      [3, true],
    ]);
    expect(result).toMatchObject({ filled: 16, failed: 0 });
  });

  it('counts kana-only words in a kanji-only main term as not applicable instead of failed', async () => {
    const kanjiOnly = [text('kanji', 'ja'), text('definition', 'en')];
    const client = fakeClient(() => '');
    const result = await fillDeck(client, {
      fields: kanjiOnly,
      cards: [
        card('1', '', 'Hello'),
        card('2', '', 'Thank you'),
        card('3', '', 'Excuse me/Sorry'),
        card('4', '', 'Yes'),
        card('5', '', 'No'),
      ],
    });
    expect(client.fillFields).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ filled: 0, notApplicable: 5, failed: 0, cards: 0 });
  });

  it('retries kana returned for a kanji main term and accepts "" on retry as not applicable', async () => {
    const kanjiOnly = [text('kanji', 'ja'), text('definition', 'en')];
    const client = fakeClient((_id, _field, _r, attempt) => (attempt === 1 ? 'こんにちは' : ''));
    const result = await fillDeck(client, {
      fields: kanjiOnly,
      cards: [card('1', '', 'Hello')],
    });
    expect(client.fillFields).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ filled: 0, notApplicable: 1, failed: 0, cards: 0 });
  });

  it('stops after the user cancels', async () => {
    const controller = new AbortController();
    const client = fakeClient(good, HybridInferenceSource.ON_DEVICE);
    const cards = Array.from({ length: 12 }, (_, i) => card(`c${i}`, `c${i}`, '', '', ''));
    const result = await fillDeck(
      client,
      { fields: vocab, cards },
      { signal: controller.signal, onCells: () => controller.abort() }
    );
    expect(client.fillFields).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ filled: 10, aborted: true });
  });
});
