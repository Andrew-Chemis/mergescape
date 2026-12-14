import { SPRITES, type SpriteName } from './sprite-data.js';

export type { SpriteName } from './sprite-data.js';

/** Gear tiers: one hero sprite, palette-swapped by level (design §7.2). */
export type GearTier = 'rags' | 'leather' | 'iron' | 'mithril' | 'rune' | 'dragon' | 'cape';

type Palette = Readonly<Record<string, string>>;

const BASE: Palette = {
  H: '#4a2a12',
  S: '#e8b28a',
  E: '#111',
  M: '#a05a3a',
  B: '#3b2f2a',
  F: '#241a16',
  W: '#c9c9c9',
  G: '#5fae46',
  T: '#fff',
  P: '#a371f7',
  R: '#d13b3b',
  Y: '#ffe26a',
  Q: '#fff',
  O: '#ff9c2b',
  K: '#15110f',
  V: '#4f8a3e',
  D: '#7a4bd6',
};

const HERO: Readonly<Record<GearTier, Palette>> = {
  rags: { A: '#7a5330', W: '#9c7b55' },
  leather: { A: '#8c5a2b', W: '#bfb9ae' },
  iron: { A: '#8e8e8e', W: '#d6d6d6' },
  mithril: { A: '#2f6f73', W: '#78c9cf' },
  rune: { A: '#3a8fb5', W: '#9fe6ff' },
  dragon: { A: '#b3272b', W: '#ff8a3d' },
  cape: { A: '#b3272b', W: '#f2c14e', H: '#f2c14e' },
};

const MONSTER: Partial<Record<SpriteName, Palette>> = {
  goblin: { E: '#ff3b3b' },
  imp: { W: '#fff', R: '#d13b3b' },
  wraith: { W: '#bfeff5', E: '#000', R: '#ff5c5c', G: '#49c178' },
  golem: { S: '#7d7a74', O: '#ff9c2b', R: '#e0a84a' },
  hydra: { H: '#3e8f7b', E: '#ffe26a' },
  creep: { T: '#ead98f', K: '#8a7d5a', E: '#ffe26a' },
  dragon: { E: '#ffe26a', T: '#fff', G: '#f2c14e' },
  monolith: { K: '#1c1a1f', R: '#ff3b3b' },
};

/** Level thresholds for each gear tier. */
export function tierForLevel(level: number): GearTier {
  if (level >= 99) return 'cape';
  if (level >= 90) return 'dragon';
  if (level >= 70) return 'rune';
  if (level >= 50) return 'mithril';
  if (level >= 30) return 'iron';
  if (level >= 10) return 'leather';
  return 'rags';
}

/** Renders a sprite to an inline SVG string at an integer scale with crisp edges. */
export function spriteSvg(name: SpriteName, scale = 4, tier: GearTier = 'rags'): string {
  const z = Math.max(1, Math.round(scale));
  const pal: Palette = {
    ...BASE,
    ...(MONSTER[name] ?? {}),
    ...(name === 'hero' ? HERO[tier] : {}),
  };
  const rects: string[] = [];
  SPRITES[name].forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = row[x];
      const fill = c === undefined || c === '.' ? undefined : pal[c];
      if (fill) rects.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/>`);
    }
  });
  const size = 16 * z;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="${size}" height="${size}" shape-rendering="crispEdges" aria-hidden="true">${rects.join('')}</svg>`;
}
