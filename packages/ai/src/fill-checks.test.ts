import { describe, expect, it } from 'vitest';
import { planColumns, type FieldConfig } from '@mnemocard/core';

import { checkFilledCell, countScripts, matchesLangScript, mentionsTerm } from './fill-checks';

const text = (label: string, lang = 'en'): FieldConfig => ({ label, type: 'text', lang, role: 'none' });

/** Checks `value` as column `index` of a deck with these fields. */
function check(fields: FieldConfig[], index: number, value: string, extra: { anchorValue?: string; samples?: string[] } = {}) {
  return checkFilledCell({ value, field: fields[index]!, column: planColumns(fields)[index]!, ...extra });
}

describe('countScripts', () => {
  it('counts letters by script and ignores digits and punctuation', () => {
    expect(countScripts('CPU의 약자, 2024!')).toEqual({ latin: 3, hangul: 3 });
    expect(countScripts('食べました')).toEqual({ han: 1, kana: 4 });
  });
});

describe('matchesLangScript', () => {
  it.each([
    ['사과나무의 열매', 'ko', true],
    ['CPU (Central Processing Unit)의 약자', 'ko', true],
    ['The fruit of an apple tree', 'ko', false],
    ['りんごを食べました', 'ja', true],
    ['林檎', 'ja', true],
    ['我昨天吃了一个苹果', 'ja', false],
    ['苹果', 'zh-Hans', true],
    ['りんご', 'zh-Hans', false],
    ['I ate an apple.', 'en', true],
    ['사과를 먹었다', 'en', false],
    ['Comí una manzana.', 'es', true],
    ['Я съел яблоко', 'ru', true],
    ['1945', 'ko', true],
    ['anything', 'xx', true],
  ])('%s in %s → %s', (value, lang, expected) => {
    expect(matchesLangScript(value, lang)).toBe(expected);
  });
});

describe('mentionsTerm', () => {
  it.each([
    ['I ate two apples.', 'apple', 'en', true],
    ['The plane took off at noon.', 'take off', 'en', true],
    ['Photosynthesis needs light.', 'photosynthesis', 'en', true],
    ['Él comió una manzana.', 'manzana', 'es', true],
    ['Il était déjà là.', 'déjà', 'fr', true],
    ['I ate a pear.', 'apple', 'en', false],
    ['밥을 먹었다.', '먹다', 'ko', true],
    ['사과를 샀어요.', '사과', 'ko', true],
    ['昨日ケーキを食べた。', '食べる', 'ja', true],
    ['我吃了苹果。', '苹果', 'zh-Hans', true],
    ['I went home.', 'go', 'en', false],
  ])('%s uses %s (%s) → %s', (sentence, term, lang, expected) => {
    expect(mentionsTerm(sentence, term, lang)).toBe(expected);
  });
});

describe('checkFilledCell', () => {
  const vocab = [text('term'), text('definition', 'ko'), text('example'), text('synonym'), text('formula')];

  it('passes a good value', () => {
    expect(check(vocab, 1, '사과나무의 열매')).toEqual({ ok: true, notApplicable: false });
  });

  it('accepts empty cells only where the column may not apply', () => {
    expect(check(vocab, 3, '')).toEqual({ ok: true, notApplicable: true });
    expect(check(vocab, 4, '')).toEqual({ ok: true, notApplicable: true });
    expect(check(vocab, 1, '  ')).toEqual({ ok: false, problem: 'missing', hard: true });
    expect(check(vocab, 2, '')).toEqual({ ok: false, problem: 'missing', hard: true });
  });

  it('rejects a value wholly in the wrong language', () => {
    expect(check(vocab, 1, 'The fruit of the apple tree')).toEqual({ ok: false, problem: 'wrong_script', hard: true });
  });

  it('flags an example that doesn’t use the term, softly', () => {
    expect(check(vocab, 2, 'I ate a pear.', { anchorValue: 'apple' })).toEqual({
      ok: false,
      problem: 'missing_term',
      hard: false,
    });
    expect(check(vocab, 2, 'I ate an apple.', { anchorValue: 'apple' }).ok).toBe(true);
  });

  it('skips the term check when the anchor is empty', () => {
    expect(check(vocab, 2, 'I ate a pear.', { anchorValue: '' }).ok).toBe(true);
  });

  it('flags values far longer than the column’s samples, softly', () => {
    expect(check(vocab, 1, '열매'.repeat(40), { samples: ['사과 열매'] })).toEqual({
      ok: false,
      problem: 'too_long',
      hard: false,
    });
    expect(check(vocab, 1, '열매'.repeat(20), { samples: ['사과 열매'] }).ok).toBe(true);
  });

  it('uses a per-kind limit without samples', () => {
    expect(check(vocab, 0, 'a'.repeat(101))).toMatchObject({ ok: false, problem: 'too_long' });
  });

  describe('format', () => {
    const ja = [text('term'), text('kanji', 'ja'), text('reading', 'ja'), text('romaji', 'ja')];
    it('requires kanji in a kanji column', () => {
      expect(check(ja, 1, '林檎').ok).toBe(true);
      expect(check(ja, 1, 'りんご')).toMatchObject({ ok: false, problem: 'bad_format', hard: true });
      expect(check(ja, 1, '')).toEqual({ ok: true, notApplicable: true });
    });
    it('rejects kanji in a Japanese reading', () => {
      expect(check(ja, 2, 'りんご').ok).toBe(true);
      expect(check(ja, 2, '林檎')).toMatchObject({ ok: false, problem: 'bad_format' });
    });
    it('requires Latin letters only in romaji and pinyin', () => {
      expect(check(ja, 3, 'ringo').ok).toBe(true);
      expect(check(ja, 3, 'りんご')).toMatchObject({ ok: false, problem: 'bad_format' });
      const zh = [text('character', 'zh-Hans'), text('pinyin', 'zh-Hans')];
      expect(check(zh, 1, 'píngguǒ').ok).toBe(true);
      expect(check(zh, 1, '苹果')).toMatchObject({ ok: false, problem: 'bad_format' });
    });
  });
});
