import { describe, expect, it } from 'vitest';
import { latestThoughtHeading, scanDeckStream } from './deck-stream';

describe('scanDeckStream', () => {
  it('finds finished cards and the term being written', () => {
    const scan = scanDeckStream('{"title":"Music","cards":[{"content":["tempo","speed"]},{"content":["pitch","hei');
    expect(scan.cards).toEqual([{ content: ['tempo', 'speed'] }]);
    expect(scan.fields).toEqual({ title: 'Music' });
    expect(scan.inCards).toBe(true);
    expect(scan.currentTerm).toBe('pitch');
  });

  it('has no cards before the array starts', () => {
    const scan = scanDeckStream('{"title":"Mus');
    expect(scan.cards).toEqual([]);
    expect(scan.inCards).toBe(false);
    expect(scan.fields).toEqual({});
    expect(scan.currentTerm).toBeUndefined();
  });

  it('is not fooled by braces and quotes inside values', () => {
    const scan = scanDeckStream('{"cards":[{"content":["a } ] {","say \\"hi\\" }"]},{"content":["b"');
    expect(scan.cards).toEqual([{ content: ['a } ] {', 'say "hi" }'] }]);
    expect(scan.currentTerm).toBe('b');
  });

  it('skips fences and prose before the object', () => {
    const scan = scanDeckStream('Sure!\n```json\n{"cards":[{"content":["x","y"]}]}\n```');
    expect(scan.cards).toEqual([{ content: ['x', 'y'] }]);
  });

  it("ignores a cards key that isn't top level", () => {
    const scan = scanDeckStream('{"meta":{"cards":[{"content":["no","no"]}]},"cards":[');
    expect(scan.cards).toEqual([]);
    expect(scan.inCards).toBe(true);
  });
});

describe('latestThoughtHeading', () => {
  it('returns the last bold heading of a thought summary', () => {
    expect(latestThoughtHeading('**Scoping**\n\ntext\n\n**Picking core terms**\n\nmore')).toBe('Picking core terms');
  });

  it('returns undefined without a heading', () => {
    expect(latestThoughtHeading('no heading here')).toBeUndefined();
  });
});
