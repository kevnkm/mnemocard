import { describe, expect, it } from 'vitest';
import type { FieldConfig } from '@mnemocard/core';

import {
  applyColumnSuggestion,
  buildSuggestColumnsPrompt,
  normalizeColumnSuggestion,
} from './column-suggestions';

const text = (label: string, lang = 'en'): FieldConfig => ({ label, type: 'text', lang, role: 'none' });

describe('buildSuggestColumnsPrompt', () => {
  it('lists the current columns, topic, language codes, and remaining column budget', () => {
    const prompt = buildSuggestColumnsPrompt({
      topicOrNotes: '  Japan Travel  ',
      fields: [text('term', 'en'), text('definition', 'en')],
      language: 'Korean',
    });
    expect(prompt).toContain('1. term (English, code: en)');
    expect(prompt).toContain('2. definition (English, code: en)');
    expect(prompt).toContain('Japan Travel');
    expect(prompt).toContain('up to 3 extra columns');
    expect(prompt).toContain('in Korean');
  });

  it('forbids adding columns when the deck already has 5', () => {
    const five = [text('term'), text('definition'), text('example'), text('note'), text('hint')];
    const prompt = buildSuggestColumnsPrompt({ topicOrNotes: 'Japan Travel', fields: five });
    expect(prompt).toContain('Do not add new columns');
  });
});

describe('normalizeColumnSuggestion', () => {
  const enPair = [text('term', 'en'), text('definition', 'en')];

  it('returns null when the model says no suggestion is needed', () => {
    expect(
      normalizeColumnSuggestion(
        { suggest: false, reason: 'Looks good', changes: [{ field: 1, lang: 'ja' }], add: [] },
        { topicOrNotes: 'Biology', fields: enPair }
      )
    ).toBeNull();
  });

  it('maps 1-based field indexes and validates language changes and additions', () => {
    const out = normalizeColumnSuggestion(
      {
        suggest: true,
        reason: 'Learning Japanese phrases? Switch Term to Japanese and add Reading and Romaji.',
        changes: [{ field: 1, lang: 'ja' }],
        add: [
          { label: 'kanji', lang: 'ja' },
          { label: 'reading', lang: 'ja' },
          { label: 'romaji', lang: 'ja' },
        ],
      },
      { topicOrNotes: 'Japan Travel', fields: enPair }
    );
    expect(out).toEqual({
      reason: 'Learning Japanese phrases? Switch Term to Japanese and add Reading and Romaji.',
      changes: [{ field: 0, lang: 'ja' }],
      add: [
        { label: 'kanji', lang: 'ja' },
        { label: 'reading', lang: 'ja' },
        { label: 'romaji', lang: 'ja' },
      ],
    });
  });

  it('drops no-op language changes, unknown labels, media, duplicates, and blocked additions', () => {
    const out = normalizeColumnSuggestion(
      {
        suggest: true,
        reason: 'Try these',
        changes: [
          { field: 1, lang: 'en' }, // no-op
          { field: 99, lang: 'ja' }, // out of range
          { field: 2, lang: 'bogus' }, // unsupported lang
        ],
        add: [
          { label: 'term', lang: 'en' }, // duplicate
          { label: 'image' }, // media
          { label: 'other' }, // custom
          { label: 'romaji', lang: 'ja' }, // blocked: no Japanese column
          { label: 'example', lang: 'en' }, // valid
        ],
      },
      { topicOrNotes: 'English idioms', fields: enPair }
    );
    expect(out).toEqual({
      reason: 'Try these',
      changes: [],
      add: [{ label: 'example', lang: 'en' }],
    });
  });

  it('caps added columns at 5 total columns', () => {
    const four = [text('term', 'en'), text('definition', 'en'), text('note', 'en'), text('hint', 'en')];
    const out = normalizeColumnSuggestion(
      {
        suggest: true,
        reason: 'Japanese setup',
        changes: [{ field: 1, lang: 'ja' }],
        add: [
          { label: 'reading', lang: 'ja' },
          { label: 'romaji', lang: 'ja' },
        ],
      },
      { topicOrNotes: 'Japan Travel', fields: four }
    );
    expect(out?.add).toEqual([{ label: 'reading', lang: 'ja' }]);
  });

  it('returns null when every proposed change or addition is dropped', () => {
    expect(
      normalizeColumnSuggestion(
        { suggest: true, reason: 'Nothing valid', changes: [{ field: 1, lang: 'en' }], add: [{ label: 'image' }] },
        { topicOrNotes: 'Biology', fields: enPair }
      )
    ).toBeNull();
  });

  it('keeps language-neutral additions without a lang field', () => {
    const out = normalizeColumnSuggestion(
      { suggest: true, reason: 'Add formulas for physics.', changes: [], add: [{ label: 'formula', lang: 'en' }] },
      { topicOrNotes: 'Kinematics', fields: enPair }
    );
    expect(out).toEqual({
      reason: 'Add formulas for physics.',
      changes: [],
      add: [{ label: 'formula' }],
    });
  });
});

describe('applyColumnSuggestion', () => {
  it('updates selected column languages and appends selected additions up to 5 columns', () => {
    const fields = [text('term', 'en'), text('definition', 'en')];
    const next = applyColumnSuggestion(
      fields,
      [{ field: 0, lang: 'ja' }],
      [
        { label: 'reading', lang: 'ja' },
        { label: 'romaji', lang: 'ja' },
      ]
    );
    expect(next).toEqual([
      { label: 'term', type: 'text', lang: 'ja', role: 'none' },
      { label: 'definition', type: 'text', lang: 'en', role: 'none' },
      { label: 'reading', type: 'text', lang: 'ja', role: 'none' },
      { label: 'romaji', type: 'text', lang: 'ja', role: 'none' },
    ]);
  });
});
