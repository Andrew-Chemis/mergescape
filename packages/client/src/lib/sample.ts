import { POINTS, levelFor, sizePoints, zoneFor } from '@mergescape/shared';

export interface TickerLine {
  readonly label: string;
  readonly value: string;
  readonly kind: 'points' | 'power' | 'zone' | 'xp';
}

/**
 * The landing page's sample merge, computed with the real scorer constants so the copy can't
 * drift from the rules: a 415-line PR approved by a teammate, Power 3.5, level 23.
 */
export function sampleTicker(): readonly TickerLine[] {
  const size = sizePoints(318, 97);
  const points = POINTS.merged + size + POINTS.partyBonus;
  const power = 3.5;
  const level = levelFor(1_200_000);
  const zone = zoneFor(level);
  const xp = Math.floor(points * power * zone);
  const fmt = (n: number) => n.toLocaleString('en-US');
  return [
    { label: 'base merge', value: fmt(POINTS.merged), kind: 'points' },
    { label: 'size (log-scaled)', value: `+${fmt(size)}`, kind: 'points' },
    { label: 'reviewed by another human', value: `+${fmt(POINTS.partyBonus)}`, kind: 'points' },
    { label: 'Power (Rubber Duck, Night Owl)', value: `× ${power}`, kind: 'power' },
    { label: `Zone (level ${level})`, value: `× ${zone.toFixed(1)}`, kind: 'zone' },
    { label: 'XP to Smithing', value: fmt(xp), kind: 'xp' },
  ];
}
