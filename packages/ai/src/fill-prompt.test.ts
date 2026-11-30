import { describe, expect, it } from 'vitest';
import { planColumns, type FieldConfig } from '@mnemocard/core';

import { buildFillCellsPrompt, describeFillColumn, fillCellsLangs, normalizeFillCells } from './fill-prompt';
import type { FillFieldsInput } from './types';

const text = (label: string, lang = 'en'): FieldConfig => ({ label, type: 'text', lang, role: 'none' });

const describe1 = (fields: FieldConfig[], index: number) =>
  describeFillColumn(fields, planColumns(fields), index);

function request(fields: FieldConfig[], cards: FillFieldsInput['cards'], extra: Partial<FillFieldsInput> = {}) {
  return { fields, columns: planColumns(fields, cards), cards, ...extra } satisfies FillFieldsInput;
}

describe('describeFillColumn', () => {
  it('writes a definition in its own language about the term', () => {
    expect(describe1([text('term'), text('definition', 'ko')], 1)).toBe(
      'A concise definition of column 1 (term), written in Korean.'
    );
  });
  it('ties an example to the term in the term’s language', () => {
    expect(describe1([text('term'), text('example')], 1)).toBe(
      'One natural sentence in English that uses column 1 (term).'
    );
  });
  it('spells a pronunciation in another language’s script', () => {
    expect(describe1([text('term'), text('pronunciation', 'ko')], 1)).toBe(
      'How column 1 (term) sounds, spelled in Korean script for Korean speakers.'
    );
  });
  it('uses IPA or native phonetics for a same-language pronunciation', () => {
    expect(describe1([text('term'), text('pronunciation')], 1)).toContain('IPA');
  });
  it('reads the kanji column in hiragana', () => {
    expect(describe1([text('term'), text('kanji', 'ja'), text('reading', 'ja')], 2)).toBe(
      'The reading of column 2 (kanji) in hiragana.'
    );
  });
  it('romanizes the Japanese column', () => {
    expect(describe1([text('term'), text('kanji', 'ja'), text('romaji', 'ja')], 2)).toBe(
      'Hepburn romanization of column 2 (kanji).'
    );
  });
  it('lets kanji be empty for words without a kanji form', () => {
    expect(describe1([text('term'), text('kanji', 'ja')], 1)).toContain('"" if it has no kanji form');
    expect(describe1([text('kanji', 'ja'), text('definition', 'en')], 0)).toContain('"" if it has no kanji form');
  });
  it('answers the question column', () => {
    expect(describe1([text('question'), text('answer', 'ko')], 1)).toBe(
      'The answer to column 1 (question), written in Korean.'
    );
  });
  it('describes the main term', () => {
    expect(describe1([text('term', 'es'), text('definition')], 0)).toBe(
      'The word or phrase this card teaches, in Spanish.'
    );
  });
  it('leaves language out of notation', () => {
    expect(describe1([text('term'), text('latex')], 1)).toBe('LaTeX source without $ delimiters.');
  });
  it('points custom columns at their samples', () => {
    expect(describe1([text('term'), text('Page')], 1)).toBe(
      "The same kind of content as this column's samples in English."
    );
  });
});

describe('buildFillCellsPrompt', () => {
  const fields = [text('term'), text('definition', 'ko'), text('example', 'ko'), text('mnemonics', 'ko')];

  it('lists columns with languages, marking the main term and blocked columns read-only', () => {
    const prompt = buildFillCellsPrompt(
      request(fields, [{ id: 'x', content: ['apple', '', '사과를 먹었다.', ''], cells: [1, 3] }])
    );
    expect(prompt).toContain('1. term (English) [main term]: The word or phrase this card teaches, in English.');
    expect(prompt).toContain('2. definition (Korean): A concise definition of column 1 (term), written in Korean.');
    expect(prompt).toContain('3. example (Korean): Read-only.');
  });

  it('leaves out blocked columns with nothing in them', () => {
    const prompt = buildFillCellsPrompt(request(fields, [{ id: 'x', content: ['apple', '', '', ''], cells: [1, 3] }]));
    expect(prompt).not.toContain('example');
    expect(prompt).toContain('4. mnemonics (Korean)');
  });

  it('numbers cards from 1 and lists only known values outside the fill list', () => {
    const prompt = buildFillCellsPrompt(
      request(fields, [
        { id: 'draft-1', content: ['apple', '사과', '', ''], cells: [3] },
        { id: 'draft-2', content: ['pear', 'old definition', '', ''], cells: [1, 3] },
      ])
    );
    expect(prompt).toContain('{"card":1,"known":{"1":"apple","2":"사과"},"fill":[4]}');
    expect(prompt).toContain('{"card":2,"known":{"1":"pear"},"fill":[2,4]}');
    expect(prompt).not.toContain('draft-1');
    expect(prompt).not.toContain('old definition');
  });

  it('shows samples for columns being written, paired with their term', () => {
    const prompt = buildFillCellsPrompt(
      request(fields, [{ id: 'a', content: ['pear', '', '', ''], cells: [1] }], {
        samples: { 1: [{ term: 'apple', value: '사과나무의 열매' }], 3: [{ value: 'unused' }] },
      })
    );
    expect(prompt).toContain('- column 2: "apple" → "사과나무의 열매"');
    expect(prompt).not.toContain('unused');
  });

  it('mentions interests only when a memory aid is being written', () => {
    const withAid = request(fields, [{ id: 'a', content: ['apple', '', '', ''], cells: [3] }], {
      interests: ['soccer'],
    });
    const withoutAid = request(fields, [{ id: 'a', content: ['apple', '', '', ''], cells: [1] }], {
      interests: ['soccer'],
    });
    expect(buildFillCellsPrompt(withAid)).toContain("- Set every memory hook in a scene from one of the learner's interests (soccer)");
    expect(buildFillCellsPrompt(withoutAid)).not.toContain('soccer');
  });

  it('leaves media columns out', () => {
    const withImage: FieldConfig[] = [text('term'), { label: 'image', type: 'image', lang: 'en', role: 'none' }, text('definition')];
    const prompt = buildFillCellsPrompt(
      request(withImage, [{ id: 'a', content: ['apple', 'https://x/apple.png', ''], cells: [2] }])
    );
    expect(prompt).not.toContain('image');
    expect(prompt).not.toContain('apple.png');
  });

  it('adds a stricter rule on retries', () => {
    const cards = [{ id: 'a', content: ['apple', '', '', ''], cells: [1] }];
    expect(buildFillCellsPrompt(request(fields, cards, { retry: true }))).toContain('were rejected');
    expect(buildFillCellsPrompt(request(fields, cards))).not.toContain('were rejected');
  });
});

describe('normalizeFillCells', () => {
  const input = request(
    [text('term'), text('definition', 'ko'), text('example')],
    [
      { id: 'a', content: ['apple', '', ''], cells: [1, 2] },
      { id: 'b', content: ['pear', '배', ''], cells: [2] },
    ]
  );

  it('maps 1-based cards and columns back onto ids and 0-based indexes', () => {
    const out = normalizeFillCells(
      {
        cells: [
          { card: 1, field: 2, value: '사과' },
          { card: 2, field: 3, value: 'I ate a pear.' },
        ],
      },
      input
    );
    expect(out.cells).toEqual([
      { cardId: 'a', field: 1, value: '사과' },
      { cardId: 'b', field: 2, value: 'I ate a pear.' },
    ]);
  });

  it('drops cells that weren’t asked for and keeps the first of duplicates', () => {
    const out = normalizeFillCells(
      {
        cells: [
          { card: 1, field: 1, value: 'rewritten term' },
          { card: 2, field: 2, value: '변경' },
          { card: 3, field: 2, value: 'no such card' },
          { card: 1, field: 2, value: '첫 번째' },
          { card: 1, field: 2, value: '두 번째' },
        ],
      },
      input
    );
    expect(out.cells).toEqual([{ cardId: 'a', field: 1, value: '첫 번째' }]);
  });

  it('accepts numeric strings and strips wrapping quotes', () => {
    const out = normalizeFillCells({ cells: [{ card: '1', field: '3', value: ' "I ate an apple." ' }] }, input);
    expect(out.cells).toEqual([{ cardId: 'a', field: 2, value: 'I ate an apple.' }]);
  });

  it('keeps quotes that are part of the value', () => {
    const out = normalizeFillCells({ cells: [{ card: 1, field: 3, value: '"Hi," she said, "apple?"' }] }, input);
    expect(out.cells[0]!.value).toBe('"Hi," she said, "apple?"');
  });

  it('handles a reply without cells', () => {
    expect(normalizeFillCells({}, input).cells).toEqual([]);
    expect(normalizeFillCells(null, input).cells).toEqual([]);
  });
});

describe('fillCellsLangs', () => {
  it('includes languages of written and known columns only', () => {
    const fields = [text('term'), text('definition', 'ko'), text('note', 'ja'), text('formula')];
    const langs = fillCellsLangs(request(fields, [{ id: 'a', content: ['apple', '', '', 'x'], cells: [1] }]));
    expect(langs.sort()).toEqual(['en', 'ko']);
  });
});
