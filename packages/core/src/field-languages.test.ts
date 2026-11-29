import { describe, expect, it } from 'vitest';

import {
  disambiguateFieldNames,
  effectiveFieldLang,
  fieldHasLanguage,
  fieldLangOptions,
  isFieldLangConfigurable,
  langBadge,
  langForNewField,
  normalizeLang,
  relabelField,
  speechLang,
} from './field-languages';
import type { FieldConfig } from './types';

const text = (label: string, lang = 'en'): FieldConfig => ({ label, type: 'text', lang, role: 'none' });

describe('normalizeLang', () => {
  it('maps regions and bare codes onto picker codes', () => {
    expect(normalizeLang('en-US')).toBe('en');
    expect(normalizeLang('zh')).toBe('zh-Hans');
    expect(normalizeLang('zh-TW')).toBe('zh-Hant');
    expect(normalizeLang('zh_hant')).toBe('zh-Hant');
    expect(normalizeLang('')).toBe('en');
  });
});

describe('field language rules', () => {
  it('gives prose fields every language', () => {
    expect(isFieldLangConfigurable(text('definition'))).toBe(true);
    expect(isFieldLangConfigurable(text('Field 3'))).toBe(true);
  });
  it('gives notation and media fields no language', () => {
    expect(fieldHasLanguage(text('latex'))).toBe(false);
    expect(fieldHasLanguage(text('Equation'))).toBe(false);
    expect(fieldHasLanguage({ label: 'image', type: 'image' })).toBe(false);
  });
  it('fixes kanji to Japanese without making it configurable', () => {
    expect(fieldHasLanguage(text('kanji'))).toBe(true);
    expect(isFieldLangConfigurable(text('kanji'))).toBe(false);
    expect(effectiveFieldLang(text('kanji', 'en'))).toBe('ja');
  });
  it('limits pinyin to the two Chinese scripts', () => {
    expect(fieldLangOptions(text('pinyin')).map((l) => l.code)).toEqual(['zh-Hans', 'zh-Hant']);
    expect(effectiveFieldLang(text('pinyin', 'en'))).toBe('zh-Hans');
    expect(effectiveFieldLang(text('pinyin', 'zh-TW'))).toBe('zh-Hant');
  });
});

describe('langForNewField', () => {
  it('follows the last freely configurable field when no label is given', () => {
    expect(langForNewField([text('term', 'ko'), text('latex', 'en')])).toBe('ko');
    expect(langForNewField([text('definition', 'ko'), text('kanji', 'ja')])).toBe('ko');
    expect(langForNewField([])).toBe('en');
  });

  it('gives word-based labels the term’s language and notes the definition’s', () => {
    const bilingual = [text('term', 'en'), text('definition', 'ko')];
    expect(langForNewField(bilingual, 'example')).toBe('en');
    expect(langForNewField(bilingual, 'synonym')).toBe('en');
    expect(langForNewField(bilingual, 'mnemonics')).toBe('ko');
    expect(langForNewField(bilingual, 'note')).toBe('ko');
  });

  it('finds the term by label, not by role', () => {
    const stale: FieldConfig[] = [
      { label: 'definition', type: 'text', lang: 'ko', role: 'subject' },
      { label: 'term', type: 'text', lang: 'en', role: 'target' },
    ];
    expect(langForNewField(stale, 'example')).toBe('en');
    expect(langForNewField(stale, 'hint')).toBe('ko');
  });
});

describe('relabelField', () => {
  it('applies a label rule', () => {
    expect(relabelField([text('term', 'ko')], 0, 'kanji')).toMatchObject({ label: 'kanji', lang: 'ja' });
    expect(relabelField([text('term', 'ko')], 0, 'image')).toMatchObject({ type: 'image' });
  });
  it('returns to the deck language when leaving a rule-bound label', () => {
    const fields = [text('kanji', 'ja'), text('definition', 'ko')];
    expect(relabelField(fields, 0, 'term').lang).toBe('ko');
  });
  it('keeps the language between free labels when no other column decides it', () => {
    expect(relabelField([text('term', 'fr')], 0, 'note').lang).toBe('fr');
  });
  it('moves word-based labels to the term’s language and notes to the definition’s', () => {
    const fields = [text('term', 'en'), text('definition', 'ko'), text('other', 'ko')];
    expect(relabelField(fields, 2, 'example').lang).toBe('en');
    expect(relabelField(fields, 2, 'pronunciation').lang).toBe('en');
    const withExample = [text('term', 'en'), text('definition', 'ko'), text('example', 'en')];
    expect(relabelField(withExample, 2, 'mnemonics').lang).toBe('ko');
  });
  it('reads a kanji column in Japanese', () => {
    expect(relabelField([text('term'), text('kanji', 'ja'), text('other')], 2, 'reading').lang).toBe('ja');
  });
  it('doesn’t translate into the term’s own language or repeat a column', () => {
    expect(relabelField([text('term'), text('definition'), text('other', 'ko')], 2, 'translation').lang).toBe('ko');
    expect(relabelField([text('term'), text('definition', 'ko'), text('other', 'fr')], 2, 'definition').lang).toBe('fr');
  });
});

describe('badges and speech', () => {
  it('uses compact badges', () => {
    expect(langBadge('en-US')).toBe('EN');
    expect(langBadge('zh-Hant')).toBe('繁');
  });
  it('maps Chinese scripts to voice regions', () => {
    expect(speechLang('zh-Hans')).toBe('zh-CN');
    expect(speechLang('zh-Hant')).toBe('zh-TW');
    expect(speechLang('ko')).toBe('ko');
    expect(speechLang(undefined)).toBeUndefined();
  });
});

describe('disambiguateFieldNames', () => {
  it('suffixes repeated names that differ in language', () => {
    const fields = [text('term'), text('definition'), text('definition', 'ko')];
    expect(disambiguateFieldNames(['Term', 'Definition', 'Definition'], fields)).toEqual([
      'Term',
      'Definition (EN)',
      'Definition (KO)',
    ]);
  });
  it('leaves repeats in the same language alone', () => {
    const fields = [text('note'), text('note')];
    expect(disambiguateFieldNames(['Note', 'Note'], fields)).toEqual(['Note', 'Note']);
  });
});
