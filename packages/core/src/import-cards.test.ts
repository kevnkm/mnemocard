import { describe, expect, it } from 'vitest';

import { detectImportDelimiter, parseDelimited, parseImportText } from './import-cards';

describe('parseDelimited', () => {
  it('splits rows and cells', () => {
    expect(parseDelimited('a,b\nc,d', ',')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('keeps delimiters, quotes and newlines inside quoted cells', () => {
    expect(parseDelimited('"a, b","say ""hi"""\n"line 1\nline 2",x', ',')).toEqual([
      ['a, b', 'say "hi"'],
      ['line 1\nline 2', 'x'],
    ]);
  });

  it('keeps quotes inside unquoted text, and quotes a cell after leading spaces', () => {
    expect(parseDelimited('5\'11",sounds like "pear-oh"\na, "b, c"', ',')).toEqual([
      ['5\'11"', 'sounds like "pear-oh"'],
      ['a', ' b, c'],
    ]);
  });

  it('handles CRLF, a BOM and a trailing newline, and drops blank rows', () => {
    expect(parseDelimited('\uFEFFa\tb\r\n\r\nc\td\r\n', '\t')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });
});

describe('detectImportDelimiter', () => {
  it('prefers tab, then semicolon over comma, else comma', () => {
    expect(detectImportDelimiter('a\tb, c')).toBe('\t');
    expect(detectImportDelimiter('a;b;c, d')).toBe(';');
    expect(detectImportDelimiter('a,b;c')).toBe(',');
    expect(detectImportDelimiter('single')).toBe(',');
  });

  it('looks at the first non-blank line', () => {
    expect(detectImportDelimiter('\n\na;b\nc,d,e')).toBe(';');
  });
});

describe('parseImportText', () => {
  it('trims cells, drops blank rows and trailing empty cells', () => {
    expect(parseImportText('  hola , hello ,\n , \nadiós,goodbye')).toEqual([
      ['hola', 'hello'],
      ['adiós', 'goodbye'],
    ]);
  });

  it('skips the header row when asked', () => {
    expect(parseImportText('term\tdefinition\nperro\tdog', { skipHeader: true })).toEqual([['perro', 'dog']]);
  });

  it('caps the number of columns', () => {
    expect(parseImportText('1,2,3,4,5,6')).toEqual([['1', '2', '3', '4', '5']]);
    expect(parseImportText('1,2,3,4', { maxColumns: 3 })).toEqual([['1', '2', '3']]);
  });

  it('keeps empty cells between filled ones', () => {
    expect(parseImportText('a,,c')).toEqual([['a', '', 'c']]);
  });

  it('returns nothing for blank text', () => {
    expect(parseImportText('  \n ')).toEqual([]);
  });
});
