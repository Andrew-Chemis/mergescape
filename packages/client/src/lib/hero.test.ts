/**
 * The composed hero (Requirements 10.4, 16.4 and 5.4): every worn piece, pet and Vocation draws, two builds
 * look different, a hero with nothing worn is the hero as it always was, and nothing the game does not
 * know yet can throw.
 */
import { describe, expect, it } from 'vitest';
import {
  GEAR_TIERS,
  makePiece,
  PETS,
  reclaimedPiece,
  UNIQUES,
  uniquePiece,
  WORN_SLOTS,
} from '@mergescape/shared';
import type { GearPiece } from '@mergescape/shared';
import { bareLook, heroArt, heroLayers } from './hero';
import type { HeroLook } from './hero';
import {
  BASE_PALETTE,
  gearSpriteId,
  HERO_TIER_PALETTES,
  paintLayers,
  renderSprite,
  shade,
} from './sprites';
import type { HeroPalette, SpriteArt, SpriteLayer } from './sprites';

const VOCATIONS = ['Journeyman', 'Smith', 'Warden', 'Herald', 'Pilgrim'] as const;

/** The pixels a set of paths covers, as `x,y`. */
function pixels(paths: SpriteArt['paths']): Set<string> {
  const covered = new Set<string>();
  for (const path of paths) {
    for (const run of path.d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let i = 0; i < Number(run[3]); i += 1) {
        covered.add(`${Number(run[1]) + i},${run[2]}`);
      }
    }
  }
  return covered;
}

/** The pixels of one layer on its own, on the hero's canvas. */
function layerPixels(layer: SpriteLayer, width: number): Set<string> {
  return pixels(paintLayers(width, 16, [layer]));
}

const look = (overrides: Partial<HeroLook> = {}, palette: HeroPalette = 'iron'): HeroLook => ({
  ...bareLook(palette),
  ...overrides,
});

const idOf = (piece: GearPiece): string => gearSpriteId(piece) as string;

/** A full loadout: a named unique weapon, Silver body, a Dyed cape, a trinket, a pet and a Vocation. */
const FULL: HeroLook = {
  palette: 'silver',
  cape: '#3a78d8',
  weapon: idOf(
    uniquePiece(
      UNIQUES.find((unique) => unique.id === 'cascade-pick')!,
      'w',
    ),
  ),
  trinket: 'trinket-mithril',
  pet: 'owl',
  vocation: 'Warden',
};

describe('what the hero wears', () => {
  it.each(GEAR_TIERS.flatMap((tier) => WORN_SLOTS.map((slot) => [tier, slot] as const)))(
    'draws a %s %s piece in the hand or on the body',
    (tier, slot) => {
      const piece = makePiece({ id: 'p', slot, tier });
      const worn = look({ [slot]: idOf(piece) } as Partial<HeroLook>);
      expect(heroArt(worn).paths.length).toBeGreaterThan(0);
    },
  );

  it('draws every named unique and every Reclaimed piece', () => {
    for (const unique of UNIQUES) {
      const id = idOf(uniquePiece(unique, 'u'));
      for (const slot of ['weapon', 'trinket'] as const) {
        expect(heroArt(look({ [slot]: id })).paths.length).toBeGreaterThan(0);
      }
    }
    for (const slot of WORN_SLOTS) {
      const id = idOf(reclaimedPiece('r', slot as 'weapon', 'Ambrel of the Low Road'));
      expect(heroArt(look({ weapon: id, trinket: id })).paths.length).toBeGreaterThan(0);
    }
  });

  it('draws every pet, and every Vocation', () => {
    for (const pet of PETS) {
      const art = heroArt(look({ pet: pet.id }));
      expect(art.width).toBe(24);
      // Something is drawn in the pet's eight columns.
      expect([...pixels(art.paths)].some((pixel) => Number(pixel.split(',')[0]) < 8)).toBe(true);
    }
    for (const vocation of VOCATIONS) {
      expect(heroArt(look({ vocation })).paths.length).toBeGreaterThan(0);
    }
  });

  it('gives each named unique weapon a shape of its own', () => {
    const weapons = UNIQUES.filter((unique) => unique.slot === 'weapon');
    expect(weapons.length).toBeGreaterThanOrEqual(6);
    const shapes = weapons.map((unique) => {
      const id = idOf(uniquePiece(unique, 'u'));
      const { layers } = heroLayers(look({ weapon: id }));
      return [...layerPixels(layers.weapon as SpriteLayer, 16)].sort().join(';');
    });
    expect(new Set(shapes).size).toBe(weapons.length);
    // And apart from the three shapes crafted weapons come in.
    for (const tier of ['leather', 'silver', 'rune'] as const) {
      const { layers } = heroLayers(look({ weapon: `weapon-${tier}` }));
      expect(shapes).not.toContain(
        [...layerPixels(layers.weapon as SpriteLayer, 16)].sort().join(';'),
      );
    }
  });

  it('colours a weapon by its tier', () => {
    const fills = (tier: string) =>
      heroArt(look({ weapon: `weapon-${tier}` })).paths.map((p) => p.fill);
    expect(fills('dragon')).toContain('#ff8a3d');
    expect(fills('iron')).not.toContain('#ff8a3d');
    expect(fills('mithril')).toContain('#78c9cf');
  });

  it('shows a trinket at the belt, the neck or the shoulder by its shape', () => {
    const where = (id: string) => {
      const ys = [
        ...layerPixels(heroLayers(look({ trinket: id })).layers.trinket as SpriteLayer, 16),
      ].map((pixel) => Number(pixel.split(',')[1]));
      return [Math.min(...ys), Math.max(...ys)];
    };
    expect(where('trinket-iron')).toEqual([12, 13]);
    expect(where('trinket-silver')).toEqual([6, 8]);
    expect(where('trinket-dragon')).toEqual([7, 8]);
  });
});

describe('two builds', () => {
  it('look different when any one thing differs', () => {
    const variants: Partial<HeroLook>[] = [
      { palette: 'dragon' },
      { cape: '#c4343a' },
      { weapon: 'weapon-rune' },
      { trinket: 'trinket-dragon' },
      { pet: 'linter-cat' },
      { vocation: 'Pilgrim' },
    ];
    const renders = [FULL, ...variants.map((change) => ({ ...FULL, ...change }))].map((l) =>
      renderSprite(heroArt(l)),
    );
    expect(new Set(renders).size).toBe(renders.length);
  });

  it('look different with different weapons, pets and Vocations on one body', () => {
    const base = look();
    const renders = [
      ...['weapon-leather', 'weapon-silver', 'weapon-rune', 'unique-scalpel'].map((weapon) =>
        look({ weapon }),
      ),
      ...PETS.map((pet) => look({ pet: pet.id })),
      ...VOCATIONS.map((vocation) => look({ vocation })),
      base,
    ].map((l) => renderSprite(heroArt(l)));
    expect(new Set(renders).size).toBe(renders.length);
  });

  it('has a different mark for each Vocation, and none for no Vocation or an unknown one', () => {
    const marks = VOCATIONS.map((vocation) =>
      [...layerPixels(heroLayers(look({ vocation })).layers.vocation as SpriteLayer, 16)]
        .sort()
        .join(';'),
    );
    expect(new Set(marks).size).toBe(5);
    expect(heroLayers(look()).layers.vocation).toBeNull();
    expect(heroLayers(look({ vocation: 'Archmage' })).layers.vocation).toBeNull();
    expect(renderSprite(heroArt(look({ vocation: 'Archmage' })))).toBe(
      renderSprite(heroArt(look())),
    );
  });
});

describe('the canvas', () => {
  it('is 16 by 16, or 24 wide with a pet, and everything drawn is on it', () => {
    expect(heroArt(look())).toMatchObject({ width: 16, height: 16 });
    expect(heroArt(FULL)).toMatchObject({ width: 24, height: 16 });
    for (const art of [heroArt(look()), heroArt(FULL), heroArt(FULL, true)]) {
      for (const pixel of pixels(art.paths)) {
        const [x, y] = pixel.split(',').map(Number) as [number, number];
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThan(art.width);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThan(16);
      }
    }
  });

  it('draws at whole-pixel scales with crisp edges', () => {
    const svg = renderSprite(heroArt(FULL), { scale: 5.4, label: 'Your character' });
    expect(svg).toContain('width="120"');
    expect(svg).toContain('height="80"');
    expect(svg).toContain('viewBox="0 0 24 16"');
    expect(svg).toContain('shape-rendering="crispEdges"');
  });

  it('never covers gear with the Vocation mark, and keeps the weapon off the trinket', () => {
    const weapons = [
      'weapon-leather',
      'weapon-silver',
      'weapon-dragon',
      ...UNIQUES.map((u) => `unique-${u.id}`),
    ];
    const trinkets = ['trinket-iron', 'trinket-silver', 'trinket-rune', 'unique-loupe'];
    for (const vocation of VOCATIONS) {
      for (const weapon of weapons) {
        for (const trinket of trinkets) {
          const { layers } = heroLayers(look({ vocation, weapon, trinket, pet: 'owl' }));
          const drawn = (layer: SpriteLayer | null) => [...layerPixels(layer as SpriteLayer, 24)];
          const [w, t, v] = [layers.weapon, layers.trinket, layers.vocation].map(drawn) as [
            string[],
            string[],
            string[],
          ];
          expect(w.filter((pixel) => v.includes(pixel))).toEqual([]);
          expect(t.filter((pixel) => v.includes(pixel))).toEqual([]);
          expect(w.filter((pixel) => t.includes(pixel))).toEqual([]);
          // The mark stays on the head.
          expect(Math.max(...v.map((pixel) => Number(pixel.split(',')[1])))).toBeLessThanOrEqual(2);
        }
      }
    }
  });
});

describe('a hero with nothing worn', () => {
  /** The hero as it was drawn before gear showed: one 16x16 grid with the staff in the hand. */
  const WAS = [
    '....HHHHHH......',
    '...HHHHHHHH.....',
    '...HSSSSSSH.....',
    '...HSESSESH.....',
    '...HSSSSSSH.....',
    '....SSMMSS......',
    '.....SSSS.......',
    '.C.AAAAAAAA..W..',
    '.CASAAAAAASACW..',
    '.CASAAAAAASACW..',
    '.CS.AAAAAA.SCW..',
    '.C..AAAAAA..CW..',
    '.cc.BBBBBB.cc...',
    '....BB..BB......',
    '....BB..BB......',
    '...FFF..FFF.....',
  ];

  const wasPaths = (palette: HeroPalette, cape: string | null, rows = WAS) =>
    paintLayers(16, 16, [
      {
        rows,
        palette: {
          ...BASE_PALETTE,
          ...HERO_TIER_PALETTES[palette],
          ...(cape ? { C: cape, c: shade(cape, 0.35) } : {}),
        },
      },
    ]);

  it.each([...Object.keys(HERO_TIER_PALETTES)] as HeroPalette[])(
    'is the same hero in the %s palette, with or without a cape',
    (palette) => {
      expect(heroArt(bareLook(palette)).paths).toEqual(wasPaths(palette, null));
      expect(heroArt(look({ cape: '#3a78d8' }, palette)).paths).toEqual(
        wasPaths(palette, '#3a78d8'),
      );
    },
  );

  it('sleeps with closed eyes and nothing else changed', () => {
    const asleep = WAS.map((row) => row.replace('SESSES', 'SMSSMS'));
    expect(heroArt(bareLook('iron'), true).paths).toEqual(wasPaths('iron', null, asleep));
    expect(pixels(heroArt(bareLook('iron'), true).paths).size).toBe(
      pixels(heroArt(bareLook('iron')).paths).size,
    );
  });

  it('keeps one silhouette in every palette', () => {
    const shapes = Object.keys(HERO_TIER_PALETTES).map((palette) =>
      [...pixels(heroArt(bareLook(palette as HeroPalette)).paths)].sort().join(';'),
    );
    expect(new Set(shapes).size).toBe(1);
  });

  it('paints the cape only when it is worn, behind the body', () => {
    const bare = pixels(heroArt(bareLook('iron')).paths);
    const caped = pixels(heroArt(look({ cape: '#3a78d8' })).paths);
    expect(caped.size).toBeGreaterThan(bare.size);
    for (const pixel of bare) {
      expect(caped.has(pixel)).toBe(true);
    }
    expect(heroArt(look({ cape: '#3a78d8' })).paths.map((p) => p.fill)).toContain('#3a78d8');
    expect(heroArt(bareLook('iron')).paths.map((p) => p.fill)).not.toContain('#3a78d8');
  });
});

describe('what the game does not know yet', () => {
  it('draws a plain stand-in and never throws', () => {
    const odd = look({
      palette: 'obsidian' as HeroPalette,
      cape: 'not a colour',
      weapon: 'weapon-obsidian',
      trinket: 'amulet-of-nothing',
      pet: 'zzz',
      vocation: 'Archmage',
    });
    const art = heroArt(odd);
    expect(art.width).toBe(24);
    expect(art.paths.length).toBeGreaterThan(0);
    // An unknown weapon is a plain dagger; an unknown pet is a small round critter.
    expect(heroLayers(odd).layers.weapon?.rows).toBe(
      heroLayers(look({ weapon: 'weapon-leather' })).layers.weapon?.rows,
    );
    expect(heroLayers(odd).layers.pet?.rows).toHaveLength(6);
    for (const bad of ['', 'x', 'unique-', 'reclaimed-ring', 'body-iron']) {
      expect(() => heroArt(look({ weapon: bad, trinket: bad, pet: bad }))).not.toThrow();
    }
  });

  it('draws a body piece id given as a weapon with a sensible shape', () => {
    expect(heroLayers(look({ weapon: 'body-iron' })).layers.weapon?.rows).toBeDefined();
  });
});

describe('the cache', () => {
  it('hands back the same art for the same look, and different art for another', () => {
    expect(heroArt(FULL)).toBe(heroArt({ ...FULL }));
    expect(heroArt(FULL)).not.toBe(heroArt(FULL, true));
    expect(heroArt(FULL)).not.toBe(heroArt({ ...FULL, pet: null }));
  });

  it('stays correct when odd input fills it', () => {
    const before = heroArt(FULL);
    for (let i = 0; i < 300; i += 1) {
      heroArt({ ...FULL, cape: `#${i.toString(16).padStart(6, '0')}` });
    }
    expect(heroArt(FULL)).toEqual(before);
  });
});
