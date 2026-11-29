import { describe, expect, it } from 'vitest';

import { fieldKind, findMainTermIndex } from './field-kinds';
import { planColumns, planFill, type FillCard } from './fill-plan';
import { FIELD_LABEL_IDS, type FieldConfig } from './types';

const text = (label: string, lang = 'en'): FieldConfig => ({ label, type: 'text', lang, role: 'none' });
const card = (id: string, ...content: string[]): FillCard => ({ id, content });

/** The plan for column `index` of a deck with these fields. */
const column = (fields: FieldConfig[], index: number, cards: FillCard[] = []) =>
  planColumns(fields, cards)[index]!;

describe('fieldKind', () => {
  it('classifies every predefined label', () => {
    for (const label of FIELD_LABEL_IDS) {
      expect(fieldKind(text(label))).toBeTypeOf('string');
    }
  });
  it('treats non-text columns as media whatever the label', () => {
    expect(fieldKind({ label: 'definition', type: 'image' })).toBe('media');
  });
  it('treats unknown labels and "other" as custom', () => {
    expect(fieldKind(text('Field 3'))).toBe('custom');
    expect(fieldKind(text('other'))).toBe('custom');
  });
});

describe('findMainTermIndex', () => {
  it('prefers term, then character, then kanji', () => {
    expect(findMainTermIndex([text('definition'), text('kanji', 'ja'), text('term')])).toBe(2);
    expect(findMainTermIndex([text('kanji', 'ja'), text('character', 'zh-Hans')])).toBe(1);
    expect(findMainTermIndex([text('definition'), text('kanji', 'ja')])).toBe(1);
  });
  it('takes the leftmost of two term columns', () => {
    expect(findMainTermIndex([text('definition'), text('term', 'ko'), text('term')])).toBe(1);
  });
  it('ignores role', () => {
    const fields: FieldConfig[] = [
      { label: 'example', type: 'text', lang: 'en', role: 'subject' },
      { label: 'term', type: 'text', lang: 'en', role: 'none' },
    ];
    expect(findMainTermIndex(fields)).toBe(1);
  });
  it('is -1 without a term, character or kanji column', () => {
    expect(findMainTermIndex([text('question'), text('answer')])).toBe(-1);
  });
});

describe('planColumns: one row per language combination', () => {
  const cases: {
    name: string;
    fields: FieldConfig[];
    index: number;
    expected: Record<string, unknown>;
    cards?: FillCard[];
  }[] = [
    // Equivalents
    {
      name: 'English term + Korean translation',
      fields: [text('term'), text('translation', 'ko')],
      index: 1,
      expected: { kind: 'equivalent', lang: 'ko', anchor: 0 },
    },
    {
      name: 'translation in the term’s own language, with another deck language to offer',
      fields: [text('term'), text('definition', 'ko'), text('translation')],
      index: 2,
      expected: { blocked: { reason: 'same_lang_translation', fixLang: 'ko' } },
    },
    {
      name: 'translation in the term’s own language, nothing to offer',
      fields: [text('term'), text('translation')],
      index: 1,
      expected: { blocked: { reason: 'same_lang_translation' } },
    },
    {
      name: 'kanji with a non-Japanese term is filled without a flag',
      fields: [text('term'), text('kanji', 'ja')],
      index: 1,
      expected: { kind: 'equivalent', lang: 'ja', anchor: 0 },
    },
    {
      name: 'the main term itself has no anchor',
      fields: [text('term'), text('definition', 'ko')],
      index: 0,
      expected: { kind: 'equivalent', lang: 'en' },
    },

    // Meaning
    {
      name: 'English term + Korean definition',
      fields: [text('term'), text('definition', 'ko')],
      index: 1,
      expected: { kind: 'meaning', lang: 'ko', anchor: 0 },
    },
    {
      name: 'definition in the term’s own language',
      fields: [text('term'), text('definition')],
      index: 1,
      expected: { kind: 'meaning', lang: 'en', anchor: 0 },
    },
    {
      name: 'answer in a Q&A deck has no anchor',
      fields: [text('question'), text('answer', 'ko')],
      index: 1,
      expected: { kind: 'meaning', lang: 'ko' },
    },

    // Lexical
    {
      name: 'English term + English example',
      fields: [text('term'), text('definition', 'ko'), text('example')],
      index: 2,
      expected: { kind: 'lexical', lang: 'en', anchor: 0 },
    },
    {
      name: 'English term + Korean example',
      fields: [text('term'), text('definition', 'ko'), text('example', 'ko')],
      index: 2,
      expected: { blocked: { reason: 'lang_mismatch', fixLang: 'en' } },
    },
    {
      name: 'a Korean translation doesn’t make a Korean example fillable',
      fields: [text('term'), text('translation', 'ko'), text('example', 'ko')],
      index: 2,
      expected: { blocked: { reason: 'lang_mismatch', fixLang: 'en' } },
    },
    {
      name: 'Korean synonym of an English term',
      fields: [text('term'), text('synonym', 'ko')],
      index: 1,
      expected: { blocked: { reason: 'lang_mismatch', fixLang: 'en' } },
    },
    {
      name: 'example with no term column',
      fields: [text('question'), text('answer'), text('example')],
      index: 2,
      expected: { blocked: { reason: 'no_main_term' } },
    },
    {
      name: 'synonym in a formula deck',
      fields: [text('formula'), text('definition'), text('synonym')],
      index: 2,
      expected: { blocked: { reason: 'no_main_term' } },
    },
    {
      name: 'Korean term + Korean conjugation',
      fields: [text('term', 'ko'), text('definition'), text('conjugation', 'ko')],
      index: 2,
      expected: { kind: 'lexical', lang: 'ko', anchor: 0 },
    },
    {
      name: 'Chinese term + conjugation',
      fields: [text('term', 'zh-Hans'), text('conjugation', 'zh-Hans')],
      index: 1,
      expected: { blocked: { reason: 'no_conjugation' } },
    },
    {
      name: 'Vietnamese term + English conjugation is blocked for conjugation, not language',
      fields: [text('term', 'vi'), text('conjugation')],
      index: 1,
      expected: { blocked: { reason: 'no_conjugation' } },
    },
    {
      name: 'Thai term + conjugation',
      fields: [text('term', 'th'), text('conjugation', 'th')],
      index: 1,
      expected: { blocked: { reason: 'no_conjugation' } },
    },
    {
      name: 'no fix offered when it would duplicate another example column',
      fields: [text('term'), text('example'), text('example', 'ko')],
      index: 2,
      expected: { blocked: { reason: 'lang_mismatch' } },
    },

    // Phonetic
    {
      name: 'English term + Korean pronunciation (Hangul spelling)',
      fields: [text('term'), text('pronunciation', 'ko')],
      index: 1,
      expected: { kind: 'phonetic', lang: 'ko', anchor: 0 },
    },
    {
      name: 'pronunciation with no term column',
      fields: [text('question'), text('pronunciation')],
      index: 1,
      expected: { blocked: { reason: 'no_main_term' } },
    },
    {
      name: 'Japanese reading of the kanji column, not the English term',
      fields: [text('term'), text('kanji', 'ja'), text('reading', 'ja')],
      index: 2,
      expected: { kind: 'phonetic', lang: 'ja', anchor: 1 },
    },
    {
      name: 'reading in a language no column uses falls back to the term',
      fields: [text('term'), text('reading', 'ko')],
      index: 1,
      expected: { kind: 'phonetic', lang: 'ko', anchor: 0 },
    },
    {
      name: 'Japanese term + romaji',
      fields: [text('term', 'ja'), text('definition'), text('romaji', 'ja')],
      index: 2,
      expected: { kind: 'phonetic', lang: 'ja', anchor: 0 },
    },
    {
      name: 'English term + kanji + romaji romanizes the kanji',
      fields: [text('term'), text('kanji', 'ja'), text('romaji', 'ja')],
      index: 2,
      expected: { kind: 'phonetic', anchor: 1 },
    },
    {
      name: 'English term + Japanese translation + romaji romanizes the translation',
      fields: [text('term'), text('translation', 'ja'), text('romaji', 'ja')],
      index: 2,
      expected: { kind: 'phonetic', anchor: 1 },
    },
    {
      name: 'English term + romaji',
      fields: [text('term'), text('romaji', 'ja')],
      index: 1,
      expected: { blocked: { reason: 'no_japanese_source' } },
    },
    {
      name: 'Traditional Chinese character + pinyin',
      fields: [text('character', 'zh-Hant'), text('pinyin', 'zh-Hant')],
      index: 1,
      expected: { kind: 'phonetic', lang: 'zh-Hant', anchor: 0 },
    },
    {
      name: 'pinyin falls back to the other Chinese script',
      fields: [text('term'), text('translation', 'zh-Hant'), text('pinyin', 'zh-Hans')],
      index: 2,
      expected: { kind: 'phonetic', anchor: 1 },
    },
    {
      name: 'English term + pinyin',
      fields: [text('term'), text('pinyin', 'zh-Hans')],
      index: 1,
      expected: { blocked: { reason: 'no_chinese_source' } },
    },

    // Explanation
    {
      name: 'English term + Korean definition + Korean mnemonic',
      fields: [text('term'), text('definition', 'ko'), text('mnemonics', 'ko')],
      index: 2,
      expected: { kind: 'explanation', lang: 'ko' },
    },
    {
      name: 'Japanese hint when only English is used elsewhere',
      fields: [text('term'), text('definition'), text('hint', 'ja')],
      index: 2,
      expected: { kind: 'explanation', lang: 'ja', flag: { reason: 'unusual_lang', suggestedLang: 'en' } },
    },
    {
      name: 'suggests the definition’s language over the term’s',
      fields: [text('term'), text('definition', 'ko'), text('note', 'ja')],
      index: 2,
      expected: { flag: { reason: 'unusual_lang', suggestedLang: 'ko' } },
    },
    {
      name: 'no flag when nothing else has a language',
      fields: [text('formula'), text('note', 'ja')],
      index: 1,
      expected: { kind: 'explanation', lang: 'ja' },
    },

    // Notation, media, custom
    {
      name: 'formula has no language',
      fields: [text('term'), text('formula')],
      index: 1,
      expected: { kind: 'notation', lang: undefined },
    },
    {
      name: 'image column',
      fields: [text('term'), { label: 'image', type: 'image', lang: 'en', role: 'none' }],
      index: 1,
      expected: { blocked: { reason: 'media' } },
    },
    {
      name: 'diagram stored as text',
      fields: [text('term'), text('diagram')],
      index: 1,
      expected: { blocked: { reason: 'media' } },
    },
    {
      name: 'custom column with no filled cells',
      fields: [text('term'), text('Field 3')],
      index: 1,
      cards: [card('a', 'apple', '')],
      expected: { blocked: { reason: 'unknown_label' } },
    },
    {
      name: 'custom column with a filled cell to learn from',
      fields: [text('term'), text('Field 3')],
      index: 1,
      cards: [card('a', 'apple', ''), card('b', 'pear', 'p. 12')],
      expected: { kind: 'custom', lang: 'en' },
    },

    // Duplicates
    {
      name: 'second English definition, Korean in use elsewhere',
      fields: [text('term', 'ko'), text('definition'), text('definition')],
      index: 2,
      expected: { blocked: { reason: 'duplicate', fixLang: 'ko' } },
    },
    {
      name: 'two definitions in different languages are both fine',
      fields: [text('term'), text('definition'), text('definition', 'ko')],
      index: 2,
      expected: { kind: 'meaning', lang: 'ko', anchor: 0 },
    },
    {
      name: 'second formula column has no language to offer',
      fields: [text('term'), text('formula'), text('formula')],
      index: 2,
      expected: { blocked: { reason: 'duplicate' } },
    },
  ];

  it.each(cases)('$name', ({ fields, index, expected, cards }) => {
    const plan = column(fields, index, cards);
    expect(plan).toMatchObject(expected);
    if (!('blocked' in expected)) expect(plan.blocked).toBeUndefined();
    if (!('flag' in expected)) expect(plan.flag).toBeUndefined();
    if (!('anchor' in expected) && !('blocked' in expected)) expect(plan.anchor).toBeUndefined();
  });
});

describe('planFill', () => {
  const vocab = [text('term'), text('definition', 'ko'), text('example'), text('mnemonics', 'ko')];

  it('fills only empty cells and never touches filled ones', () => {
    const plan = planFill(vocab, [card('a', 'apple', '사과', '', '')]);
    expect(plan.cards).toEqual([{ id: 'a', cells: [2, 3] }]);
    expect(plan.cellCount).toBe(2);
  });

  it('skips cards with no text and cards with nothing to fill', () => {
    const plan = planFill(vocab, [
      card('empty', '', '', '', ''),
      card('full', 'apple', '사과', 'I ate an apple.', '...'),
      card('a', 'pear', '', '', ''),
    ]);
    expect(plan.cards.map((c) => c.id)).toEqual(['a']);
  });

  it('writes the main term first, then meanings, then examples, then notes', () => {
    const fields = [text('mnemonics', 'ko'), text('example'), text('definition', 'ko'), text('term')];
    const plan = planFill(fields, [card('a', '', '', '사과', '')]);
    // term (3), then example (1), then mnemonics (0); the definition (2) is already filled.
    expect(plan.cards[0]!.cells).toEqual([3, 1, 0]);
  });

  it('fills an empty main term from the other columns', () => {
    const plan = planFill(vocab, [card('a', '', '사과', '', '')]);
    expect(plan.cards[0]!.cells[0]).toBe(0);
  });

  it('leaves blocked columns alone but still counts their text', () => {
    const fields = [text('term'), text('definition', 'ko'), text('example', 'ko')];
    const plan = planFill(fields, [card('a', '', '', '사과를 먹었다.')]);
    expect(plan.columns[2]!.blocked?.reason).toBe('lang_mismatch');
    expect(plan.cards).toEqual([{ id: 'a', cells: [0, 1] }]);
  });

  it('only counts text columns when deciding whether a card has content', () => {
    const fields: FieldConfig[] = [text('term'), { label: 'image', type: 'image', lang: 'en', role: 'none' }];
    const plan = planFill(fields, [card('a', '', 'https://example.com/apple.png')]);
    expect(plan.cards).toEqual([]);
  });

  describe('rewrite', () => {
    it('rewrites the chosen columns along with empty cells', () => {
      const plan = planFill(vocab, [card('a', 'apple', '사과', 'Old example.', '')], { rewrite: [2] });
      expect(plan.cards[0]!.cells).toEqual([2, 3]);
    });

    it('never rewrites the main term or a blocked column', () => {
      const fields = [text('term'), text('definition', 'ko'), text('example', 'ko')];
      const plan = planFill(fields, [card('a', 'apple', '사과', '예문')], { rewrite: [0, 1, 2] });
      expect(plan.cards).toEqual([{ id: 'a', cells: [1] }]);
    });

    it('keeps a card’s only text instead of rewriting it', () => {
      const plan = planFill(vocab, [card('a', '', '사과', '', '')], { rewrite: [1] });
      expect(plan.cards[0]!.cells).toEqual([0, 2, 3]);
    });
  });
});
