import { describe, expect, it } from 'vitest';
import { alignCells } from './row-cells';

describe('alignCells', () => {
  it('moves values to where their columns are now', () => {
    expect(alignCells(['tempo', 'speed'], ['a', 'b'], ['b', 'a'])).toEqual(['speed', 'tempo']);
  });

  it('leaves added columns empty and drops removed ones', () => {
    expect(alignCells(['tempo', 'speed', 'hook'], ['a', 'b', 'c'], ['a', 'new', 'c'])).toEqual(['tempo', '', 'hook']);
  });
});
