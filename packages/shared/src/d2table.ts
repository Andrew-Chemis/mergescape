import { MAX_LEVEL } from './constants.js';

/**
 * Diablo II (Lord of Destruction) experience table, verbatim from research.md §2.
 * Cumulative XP required to reach each level; index = level, index 0 unused.
 */
// prettier-ignore
export const D2_XP: readonly number[] = [
  0, // index 0 unused
  0, 500, 1500, 3750, 7875, 14175, 22680, 32886, 44396, 57715,
  72144, 90180, 112725, 140906, 176132, 220165, 275207, 344008, 430010, 537513,
  671891, 839864, 1049830, 1312287, 1640359, 2050449, 2563061, 3203826, 3902260, 4663553,
  5493363, 6397855, 7383752, 8458379, 9629723, 10906488, 12298162, 13815086, 15468534, 17270791,
  19235252, 21376515, 23710491, 26254525, 29027522, 32050088, 35344686, 38935798, 42850109, 47116709,
  51767302, 56836449, 62361819, 68384473, 74949165, 82104680, 89904191, 98405658, 107672256, 117772849,
  128782495, 140783010, 153863570, 168121381, 183662396, 200602101, 219066380, 239192444, 261129853, 285041630,
  311105466, 339515048, 370481492, 404234916, 441026148, 481128591, 524840254, 572485967, 624419793, 681027665,
  742730244, 809986056, 883294891, 963201521, 1050299747, 1145236814, 1248718217, 1361512946, 1484459201, 1618470619,
  1764543065, 1923762030, 2097310703, 2286478756, 2492671933, 2717422497, 2962400612, 3229426756, 3520485254,
];

/** Cumulative XP needed to reach `level` (1..99). */
export function xpForLevel(level: number): number {
  const clamped = Math.min(MAX_LEVEL, Math.max(1, Math.floor(level)));
  return D2_XP[clamped] ?? 0;
}

/** Largest L in 1..99 with D2_XP[L] <= xp (binary search; the table is strictly increasing). */
export function levelFor(xp: number): number {
  if (!(xp > 0)) return 1;
  let lo = 1;
  let hi = MAX_LEVEL;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (xpForLevel(mid) <= xp) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** XP still needed to reach the next level; 0 at level 99 (XP keeps accumulating). */
export function xpToNext(xp: number): number {
  const level = levelFor(xp);
  if (level >= MAX_LEVEL) return 0;
  return xpForLevel(level + 1) - Math.max(0, xp);
}

/** Fraction in [0, 1) of the way through the current level; 1 at level 99. */
export function progressWithinLevel(xp: number): number {
  const level = levelFor(xp);
  if (level >= MAX_LEVEL) return 1;
  const start = xpForLevel(level);
  const span = xpForLevel(level + 1) - start;
  return (Math.max(0, xp) - start) / span;
}
