import { describe, expect, it } from 'vitest';
import { fmt, fmtCut, fmtLong, roundCut } from '../src/units';

describe('formatting', () => {
  it('formats inches with fractions', () => {
    expect(fmt(2.54 * 3.5, 'in')).toBe('3½″');
    expect(fmt(2.54 * 0.25, 'in')).toBe('¼″');
    expect(fmt(2.54 * 12, 'in')).toBe('12″');
  });
  it('rounds cut sizes up so the paper is never short', () => {
    expect(fmtCut(2.54 * 16.2, 'in')).toBe('16¼″');
    expect(fmtCut(41.2, 'cm')).toBe('41.5 cm');
    expect(fmtCut(41.5, 'cm')).toBe('41.5 cm');
    expect(roundCut(41.01, 'cm')).toBe(41.5);
  });
  it('formats long ribbon lengths', () => {
    expect(fmtLong(207, 'cm')).toBe('2.07 m');
    expect(fmtLong(2.54 * 100, 'in')).toBe('2 yd 28″');
  });
});
