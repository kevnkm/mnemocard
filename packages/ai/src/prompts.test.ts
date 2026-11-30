import { describe, expect, it } from 'vitest';
import type { FieldConfig } from '@mnemocard/core';
import {
  buildCardMnemonicPrompt,
  buildEvaluateRecallPrompt,
  buildGenerateDeckPrompt,
  extractJsonObject,
  findBlankColumns,
  normalizeCardMnemonic,
  normalizeGeneratedDeck,
  normalizeRecallOutput,
} from './prompts';

describe('extractJsonObject', () => {
  it('parses plain JSON', () => {
    expect(extractJsonObject<{ a: number }>('{"a":1}')).toEqual({ a: 1 });
  });

  it('strips markdown fences', () => {
    expect(extractJsonObject<{ a: number }>('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it('ignores prose around the object', () => {
    expect(extractJsonObject<{ a: number }>('Sure! {"a":1} Hope that helps.')).toEqual({ a: 1 });
  });

  it('throws on invalid JSON', () => {
    expect(() => extractJsonObject('not json')).toThrow();
  });
});

describe('prompt builders', () => {
  it('includes card count, language, interests and notes in the deck prompt', () => {
    const p = buildGenerateDeckPrompt({
      topicOrNotes: '  Krebs cycle  ',
      cardCount: 7,
      language: 'French',
      interests: ['soccer'],
    });
    expect(p).toContain('exactly 7 cards in French');
    expect(p).toContain('soccer');
    expect(p).toContain('Krebs cycle');
  });

  it('describes each field the way filling cards does', () => {
    const p = buildGenerateDeckPrompt({
      topicOrNotes: 'Fruit',
      cardCount: 3,
      fieldConfigs: [
        { label: 'term', type: 'text', lang: 'en', role: 'subject' },
        { label: 'definition', type: 'text', lang: 'ko', role: 'target' },
        { label: 'example', type: 'text', lang: 'ko', role: 'none' },
        { label: 'latex', type: 'text', lang: 'en', role: 'none' },
        { label: 'image', type: 'image', lang: 'en', role: 'none' },
      ],
    });
    expect(p).toContain('exactly 5 entries');
    expect(p).toContain('1. term (English) [main term]: The word or phrase this card teaches, in English.');
    expect(p).toContain('2. definition (Korean): A concise definition of column 1 (term), written in Korean.');
    // An example has to be in the term's language, so a Korean one stays empty.
    expect(p).toContain('3. example (Korean): always ""');
    expect(p).toContain('4. latex: LaTeX source without $ delimiters.');
    expect(p).toContain('5. image: always ""');
  });

  it('lists the deck’s existing terms so new cards differ', () => {
    const input = { topicOrNotes: 'Fruit', cardCount: 3 };
    expect(buildGenerateDeckPrompt({ ...input, existingTerms: ['apple', ' ', 'pear'] })).toContain(
      'already has cards for ["apple","pear"]'
    );
    expect(buildGenerateDeckPrompt(input)).not.toContain('already has cards');
  });

  it('defaults the language to English', () => {
    expect(buildGenerateDeckPrompt({ topicOrNotes: 'x', cardCount: 1 })).toContain('in English');
  });

  const termDefinition: FieldConfig[] = [
    { label: 'term', type: 'text', lang: 'en', role: 'subject' },
    { label: 'definition', type: 'text', lang: 'en', role: 'target' },
  ];

  it('leaves memory hooks out of a deck with no memory-aid column', () => {
    const p = buildGenerateDeckPrompt({
      topicOrNotes: 'music theory',
      cardCount: 5,
      interests: ['basketball'],
      fieldConfigs: termDefinition,
    });
    expect(p).not.toMatch(/mnemonic|memory hook|basketball/i);
    expect(p).toContain('Column 1 holds only the term itself');
    expect(p).toMatch(/no brackets/i);
  });

  it('keeps memory hooks in the memory-aid column', () => {
    const p = buildGenerateDeckPrompt({
      topicOrNotes: 'music theory',
      cardCount: 5,
      interests: ['basketball'],
      fieldConfigs: [...termDefinition, { label: 'mnemonics', type: 'text', lang: 'en', role: 'none' }],
    });
    expect(p).toContain("Set every memory hook in a scene from one of the learner's interests (basketball)");
    expect(p).not.toMatch(/when helpful/i);
    expect(p).toContain('only in column 3 (mnemonics)');
  });

  it('asks for a subject from the library list instead of a free-form one', () => {
    const p = buildGenerateDeckPrompt({ topicOrNotes: 'music theory', cardCount: 5, fieldConfigs: termDefinition });
    expect(p).toContain('- other: music-theory, cooking, business, trivia, other');
    expect(p).toContain('Pick the most specific "category" and "subject"');
    expect(p).toContain('"languages"');
    expect(p).toContain('Use "other" / "other" only when nothing in the library fits.');
    expect(p).not.toContain('"subject": "general"');
  });

  it('includes the learner answer in the recall prompt', () => {
    const p = buildEvaluateRecallPrompt({
      term: 'ATP',
      expectedDefinition: 'energy currency',
      userAnswer: 'cell fuel',
    });
    expect(p).toContain('Learner Answer: cell fuel');
  });
});

describe('normalizeGeneratedDeck', () => {
  const fallback = { topicOrNotes: 'Biology notes', cardCount: 2, category: 'science', subject: 'biology' };

  it('fills defaults for an empty response', () => {
    const deck = normalizeGeneratedDeck({}, fallback);
    expect(deck.title).toBe('Generated Study Deck');
    expect(deck.category).toBe('science');
    expect(deck.subject).toBe('biology');
    expect(deck.cards).toEqual([]);
  });

  describe('library placement', () => {
    const place = (category?: string, subject?: string, base: { category?: string; subject?: string } = {}) => {
      const deck = normalizeGeneratedDeck({ category, subject }, { topicOrNotes: 'x', cardCount: 1, ...base });
      return [deck.category, deck.subject];
    };

    it('matches a loosely written subject to its library id and category', () => {
      expect(place('other', 'Music Theory')).toEqual(['other', 'music-theory']);
      expect(place('science', 'computer_science')).toEqual(['science', 'computer-science']);
      expect(place('Other', 'Other > Music Theory')).toEqual(['other', 'music-theory']);
    });

    it('takes a subject written in the category field', () => {
      expect(place('music theory', 'general')).toEqual(['other', 'music-theory']);
    });

    it('uses the subject’s own category when the two disagree', () => {
      expect(place('science', 'statistics')).toEqual(['math', 'statistics']);
    });

    it('keeps a known category when no subject fits', () => {
      expect(place('Humanities', 'geography')).toEqual(['humanities', '']);
      expect(place('languages', 'other')).toEqual(['languages', '']);
      expect(place('japanese', 'other')).toEqual(['languages', 'japanese']);
    });

    it('files what fits nowhere under Other > Other', () => {
      expect(place('music', 'jazz')).toEqual(['other', 'other']);
      expect(place('music', 'jazz', { category: 'bogus', subject: 'nope' })).toEqual(['other', 'other']);
      expect(place('Other', 'geography')).toEqual(['other', 'other']);
    });

    it('never returns a category or subject outside the library', () => {
      expect(place(undefined, undefined, { category: 'languages' })).toEqual(['languages', '']);
    });
  });

  it('drops malformed cards and trims content', () => {
    const deck = normalizeGeneratedDeck(
      {
        title: ' T ',
        cards: [
          { content: [' a ', ' b '] },
          { content: ['only one'] },
          {} as never,
        ],
      },
      fallback
    );
    expect(deck.title).toBe('T');
    expect(deck.cards).toHaveLength(1);
    expect(deck.cards[0]!.content).toEqual(['a', 'b']);
  });

  it('shapes content to the deck’s fields, leaving out what filling would reject', () => {
    const fieldConfigs: FieldConfig[] = [
      { label: 'term', type: 'text', lang: 'en', role: 'none' },
      { label: 'definition', type: 'text', lang: 'ko', role: 'none' },
      { label: 'example', type: 'text', lang: 'ko', role: 'none' },
      { label: 'image', type: 'image', lang: 'en', role: 'none' },
    ];
    const deck = normalizeGeneratedDeck(
      {
        cards: [
          { content: ['apple', '사과', '사과를 먹었다.', 'https://x/apple.png', 'extra'] },
          { content: ['pear', 'a sweet fruit', '', ''] },
        ],
      },
      { ...fallback, fieldConfigs }
    );
    expect(deck.cards.map((c) => c.content)).toEqual([
      ['apple', '사과', '', ''],
      ['pear', '', '', ''],
    ]);
  });

  it('drops cards left with no text', () => {
    const deck = normalizeGeneratedDeck({ cards: [{ content: [' ', ''] }, { content: ['a', 'b'] }] }, fallback);
    expect(deck.cards.map((c) => c.content)).toEqual([['a', 'b']]);
  });
});

describe('findBlankColumns', () => {
  it('counts the cards that left each writable column blank', () => {
    const fields: FieldConfig[] = [
      { label: 'term', type: 'text', lang: 'en', role: 'subject' },
      { label: 'definition', type: 'text', lang: 'en', role: 'target' },
      { label: 'formula', type: 'text', lang: 'en', role: 'none' },
      { label: 'synonym', type: 'text', lang: 'en', role: 'none' },
      { label: 'image', type: 'image', lang: 'en', role: 'none' },
    ];
    const cards = [
      { content: ['tempo', 'the speed of music', '', 'pace', ''] },
      { content: ['pitch', 'how high a note sounds', ' ', '', ''] },
    ];
    // The image column is never written by AI, so it isn't reported.
    expect(findBlankColumns(fields, cards)).toEqual([
      { field: 2, cards: 2 },
      { field: 3, cards: 1 },
    ]);
  });

  it('reports nothing when every column is filled', () => {
    const fields: FieldConfig[] = [
      { label: 'term', type: 'text', lang: 'en', role: 'subject' },
      { label: 'definition', type: 'text', lang: 'en', role: 'target' },
    ];
    expect(findBlankColumns(fields, [{ content: ['a', 'b'] }])).toEqual([]);
  });
});

describe('normalizeRecallOutput', () => {
  it('clamps score to [0, 1]', () => {
    expect(normalizeRecallOutput({ score: 4 }).score).toBe(1);
    expect(normalizeRecallOutput({ score: -2 }).score).toBe(0);
  });

  it('derives isCorrect from score when missing', () => {
    expect(normalizeRecallOutput({ score: 0.8 }).isCorrect).toBe(true);
    expect(normalizeRecallOutput({ score: 0.2 }).isCorrect).toBe(false);
  });

  it('defaults to a neutral result', () => {
    const out = normalizeRecallOutput({});
    expect(out.score).toBe(0.5);
    expect(out.feedback).not.toBe('');
  });
});

describe('card mnemonic prompt', () => {
  it('names the card and the learner interests', () => {
    const p = buildCardMnemonicPrompt({
      term: 'mitochondria',
      definition: 'Powerhouse of the cell',
      interests: ['  Soccer ', '', 'K-Pop'],
      language: 'Korean',
    });
    expect(p).toContain('Term: mitochondria');
    expect(p).toContain('Meaning: Powerhouse of the cell');
    expect(p).toContain("scene from one of the learner's interests: Soccer, K-Pop.");
    expect(p).toContain('the scene must come from an interest');
    expect(p).toContain('in Korean');
  });

  it('falls back to everyday imagery without interests', () => {
    const p = buildCardMnemonicPrompt({ term: 'gato', definition: 'cat' });
    expect(p).toContain('everyday imagery');
    expect(p).toContain('in English');
  });

  it('trims the reply and rejects an empty one', () => {
    expect(normalizeCardMnemonic({ mnemonic: '  Gato sounds like gateau.  ' })).toEqual({
      mnemonic: 'Gato sounds like gateau.',
    });
    expect(() => normalizeCardMnemonic({ mnemonic: '  ' })).toThrow();
    expect(() => normalizeCardMnemonic({})).toThrow();
  });
});
