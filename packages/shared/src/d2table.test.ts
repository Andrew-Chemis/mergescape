import { describe, expect, it } from 'vitest';
import { D2_XP, levelFor, progressWithinLevel, xpForLevel, xpToNext } from './d2table.js';

describe('D2_XP table (research.md §2)', () => {
  it('has 99 levels plus the unused index 0', () => {
    expect(D2_XP).toHaveLength(100);
    expect(D2_XP[0]).toBe(0);
    expect(D2_XP[1]).toBe(0);
  });

  it('is strictly increasing from level 1', () => {
    for (let level = 2; level <= 99; level++) {
      expect(D2_XP[level]).toBeGreaterThan(D2_XP[level - 1] ?? Infinity);
    }
  });

  it.each([
    [2, 500],
    [10, 57_715],
    [20, 537_513],
    [30, 4_663_553],
    [40, 17_270_791],
    [50, 47_116_709],
    [60, 117_772_849],
    [61, 128_782_495],
    [70, 285_041_630],
    [80, 681_027_665],
    [90, 1_618_470_619],
    [99, 3_520_485_254],
  ])('spot check: level %i = %i', (level, xp) => {
    expect(D2_XP[level]).toBe(xp);
    expect(xpForLevel(level)).toBe(xp);
  });

  it('step 98 → 99 is 291,058,498', () => {
    expect(xpForLevel(99) - xpForLevel(98)).toBe(291_058_498);
  });

  it('xpForLevel clamps out-of-range levels', () => {
    expect(xpForLevel(0)).toBe(0);
    expect(xpForLevel(150)).toBe(3_520_485_254);
    expect(xpForLevel(2.9)).toBe(500);
  });
});

describe('levelFor', () => {
  it('matches the task 2 verification values', () => {
    expect(levelFor(3_520_485_254)).toBe(99);
    expect(levelFor(3_520_485_253)).toBe(98);
    expect(levelFor(0)).toBe(1);
  });

  it('returns level 1 for negative or non-finite-low input', () => {
    expect(levelFor(-5)).toBe(1);
    expect(levelFor(Number.NaN)).toBe(1);
  });

  it('caps at 99 while XP keeps accumulating', () => {
    expect(levelFor(10_000_000_000)).toBe(99);
  });

  it('agrees with a linear scan at every boundary', () => {
    for (let level = 1; level <= 99; level++) {
      const at = xpForLevel(level);
      expect(levelFor(at)).toBe(level);
      if (at > 0) expect(levelFor(at - 1)).toBe(level - 1);
    }
  });
});

describe('xpToNext / progressWithinLevel', () => {
  it('counts XP to the next level', () => {
    expect(xpToNext(0)).toBe(500);
    expect(xpToNext(242)).toBe(258);
    expect(xpToNext(500)).toBe(1000);
    expect(xpToNext(-10)).toBe(500);
  });

  it('is 0 at level 99', () => {
    expect(xpToNext(3_520_485_254)).toBe(0);
    expect(xpToNext(4_000_000_000)).toBe(0);
  });

  it('reports the fraction of the current level', () => {
    expect(progressWithinLevel(0)).toBe(0);
    // design §4.5 example 1: 242 XP is "48% to level 2".
    expect(progressWithinLevel(242)).toBeCloseTo(0.484, 3);
    expect(progressWithinLevel(1000)).toBe(0.5);
    expect(progressWithinLevel(-1)).toBe(0);
  });

  it('is 1 at level 99', () => {
    expect(progressWithinLevel(3_520_485_254)).toBe(1);
  });
});
