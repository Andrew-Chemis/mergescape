import { describe, expect, it } from 'vitest';
import { GEAR_TIER_LEVELS } from '@mergescape/shared';
import { MONSTER_NAMES } from './names';
import {
  charmSprite,
  CHARM_SPRITES,
  gearTierFor,
  heroPaletteFor,
  HERO_PALETTES,
  integerScale,
  MOGUL_SPRITES,
  MONSTER_SPRITE,
  MONSTER_SPRITES,
  nextGearTier,
  paintLayers,
  paletteForTier,
  renderSprite,
  SPRITE_NAMES,
  spritePaths,
} from './sprites';
import type { SpriteName } from './sprites';

/** Pixels covered by a sprite's paths: every `M x y h w v1 h-w z` run, expanded. */
function coveredPixels(name: SpriteName): string[] {
  const pixels: string[] = [];
  for (const path of spritePaths(name)) {
    for (const run of path.d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      const [x, y, width] = [Number(run[1]), Number(run[2]), Number(run[3])];
      for (let i = 0; i < width; i += 1) {
        pixels.push(`${x + i},${y}`);
      }
    }
  }
  return pixels;
}

describe('sprite set', () => {
  it('has 8 monsters, 6 Moguls and 3 Charm icons', () => {
    expect(MONSTER_SPRITES).toHaveLength(8);
    expect(MOGUL_SPRITES).toHaveLength(6);
    expect(CHARM_SPRITES).toHaveLength(3);
    // The hero is composed (hero.test.ts), so it is not on this list.
    expect(SPRITE_NAMES).toHaveLength(8 + 6 + 3);
  });

  it('has the hero in 7 palettes, one per gear tier', () => {
    expect(HERO_PALETTES).toHaveLength(7);
    expect(HERO_PALETTES).toHaveLength(GEAR_TIER_LEVELS.length);
  });

  it('maps every Bestiary id to a sprite', () => {
    expect(Object.keys(MONSTER_SPRITE).sort()).toEqual(Object.keys(MONSTER_NAMES).sort());
    for (const sprite of Object.values(MONSTER_SPRITE)) {
      expect(SPRITE_NAMES).toContain(sprite);
    }
  });

  it.each(SPRITE_NAMES)('%s draws inside the 16x16 grid without overlapping runs', (name) => {
    const pixels = coveredPixels(name);
    expect(pixels.length).toBeGreaterThan(8);
    expect(new Set(pixels).size).toBe(pixels.length);
    for (const pixel of pixels) {
      const [x, y] = pixel.split(',').map(Number) as [number, number];
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(16);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(16);
    }
  });

  it('draws the Flaky Test Wraith translucent', () => {
    const translucent = spritePaths('wraith').filter((path) => path.opacity !== undefined);
    expect(translucent).toHaveLength(1);
    expect(translucent[0]?.opacity).toBe(0.78);
  });

  it('builds each sprite once and hands the same paths back', () => {
    expect(spritePaths('goblin')).toBe(spritePaths('goblin'));
    expect(spritePaths('goblin')).not.toBe(spritePaths('imp'));
  });
});

describe('paintLayers', () => {
  const palette = { A: '#111111', B: '#222222', C: '#333333' };

  it('lays later layers over earlier ones and merges runs of one colour', () => {
    const paths = paintLayers(4, 2, [
      { rows: ['AAAA', 'AAAA'], palette },
      { rows: ['BB'], palette, x: 1 },
    ]);
    expect(paths.map((path) => path.fill)).toEqual(['#111111', '#222222']);
    expect(paths[0]?.d).toBe('M0 0h1v1h-1zM3 0h1v1h-1zM0 1h4v1h-4z');
    expect(paths[1]?.d).toBe('M1 0h2v1h-2z');
  });

  it('skips transparent pixels, unknown letters and pixels off the canvas without throwing', () => {
    const paths = paintLayers(2, 2, [
      { rows: ['A.', 'Z?'], palette },
      { rows: ['CCCC', 'CC'], palette, x: -1, y: 1 },
      { rows: ['A'], palette, y: 5 },
    ]);
    const pixels = paths
      .flatMap((path) => [...path.d.matchAll(/M(\d+) (\d+)h(\d+)/g)])
      .map((m) => m.slice(1, 4).join(','));
    expect(pixels.sort()).toEqual(['0,0,1', '0,1,2']);
  });

  it('keeps one opacity for the translucent letter of the first layer', () => {
    const paths = paintLayers(2, 1, [{ rows: ['AB'], palette }], { letter: 'A', opacity: 0.5 });
    expect(paths).toEqual([
      { fill: '#111111', opacity: 0.5, d: 'M0 0h1v1h-1z' },
      { fill: '#222222', d: 'M1 0h1v1h-1z' },
    ]);
  });
});

describe('renderSprite', () => {
  it('emits inline SVG with crisp edges at an integer scale', () => {
    const svg = renderSprite('goblin', { scale: 3 });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain('width="48"');
    expect(svg).toContain('height="48"');
    expect(svg).toContain('viewBox="0 0 16 16"');
    expect(svg).toContain('<path');
  });

  it('rounds fractional or bad scales to whole pixels', () => {
    expect(integerScale(2.6)).toBe(3);
    expect(integerScale(0)).toBe(1);
    expect(integerScale(-4)).toBe(1);
    expect(integerScale(Number.NaN)).toBe(1);
    expect(renderSprite('imp', { scale: 2.4 })).toContain('width="32"');
  });

  it('hides decorative sprites from assistive technology and names labelled ones', () => {
    expect(renderSprite('duck')).toContain('aria-hidden="true"');
    const labelled = renderSprite('duck', { label: 'Rubber Duck "deluxe"' });
    expect(labelled).toContain('role="img"');
    expect(labelled).toContain('aria-label="Rubber Duck &quot;deluxe&quot;"');
    expect(labelled).not.toContain('aria-hidden');
  });
});

describe('gear tiers (Requirement 5.4)', () => {
  it.each([
    [1, 'Rags'],
    [9, 'Rags'],
    [10, 'Leather'],
    [29, 'Leather'],
    [30, 'Iron'],
    [49, 'Iron'],
    [50, 'Mithril'],
    [69, 'Mithril'],
    [70, 'Rune'],
    [89, 'Rune'],
    [90, 'Dragon'],
    [98, 'Dragon'],
    [99, 'Trimmed'],
  ])('level %i wears %s', (level, tier) => {
    expect(gearTierFor(level).tier).toBe(tier);
  });

  it('uses the cape palette for the Trimmed tier and finds the next tier', () => {
    expect(heroPaletteFor(99)).toBe('cape');
    expect(paletteForTier('Iron')).toBe('iron');
    expect(nextGearTier(41)).toMatchObject({ tier: 'Mithril', level: 50 });
    expect(nextGearTier(99)).toBeNull();
  });
});

describe('charmSprite', () => {
  it('knows the three drawn Charm icons and nothing else', () => {
    expect(charmSprite('rubber-duck')).toBe('duck');
    expect(charmSprite('small-hands')).toBe('hands');
    expect(charmSprite('hot-potato')).toBe('potato');
    expect(charmSprite('lantern')).toBeNull();
  });
});
