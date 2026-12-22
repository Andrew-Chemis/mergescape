/**
 * The hero, composed from layers (Requirements 10.4, 16.4 and 5.4). One function, `heroArt`, builds every
 * hero on screen from a `HeroLook`: the pet standing beside, the body in the palette of its piece, the
 * cape, a small trinket, the held weapon and a Vocation mark on the head. Each layer is a 16x16-style
 * grid of palette letters; the canvas is 16 wide, or 24 with a pet.
 *
 * What a worn piece looks like comes from the gear sprite sheet in ./sprites (its sheet id and palette), so
 * a piece is the same colours in the satchel and in the hand. An item the sheet does not know (a future
 * tier, a pet that has no art yet) gets a plain stand-in and never throws.
 *
 * Layer order, back to front: pet, body and cape, trinket, weapon, Vocation mark. The mark sits on the head
 * (rows 0 to 2) and the weapon and trinket keep clear of those rows, so nothing covers the gear.
 */
import {
  BASE_PALETTE,
  gearSheetEntry,
  HERO_TIER_PALETTES,
  isPetSpriteId,
  paintLayers,
  petSheetEntry,
  shade,
  SPRITE_GRID,
} from './sprites';
import type { HeroPalette, Palette, SpriteArt, SpriteLayer } from './sprites';

/** What the hero wears, as the sprite sheet knows it. Built from a profile by `heroLook` in ./depth. */
export interface HeroLook {
  /** The body's palette: its piece's tier when a body piece is worn, else the level's tier. */
  palette: HeroPalette;
  /** The cape cloth colour (a hex string); no cape is drawn when null. */
  cape: string | null;
  /** Sprite-sheet ids (`gearSpriteId`) of the worn weapon and trinket; null for none. */
  weapon: string | null;
  trinket: string | null;
  /** The pet's id; any id draws something. Null for none. */
  pet: string | null;
  /** A Vocation; one with no mark (or null) draws none. */
  vocation: string | null;
}

/** A look with nothing worn, in a body palette: the hero as the tier ladder and the shopkeeper draw it. */
export function bareLook(palette: HeroPalette): HeroLook {
  return { palette, cape: null, weapon: null, trinket: null, pet: null, vocation: null };
}

// ---------------------------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------------------------

/** Letters: H hair, S skin, E eye, M mouth, A cloth (the body palette), B legs, F boots, C and c the cape. */
const BODY_ROWS: readonly string[] = [
  '....HHHHHH......',
  '...HHHHHHHH.....',
  '...HSSSSSSH.....',
  '...HSESSESH.....',
  '...HSSSSSSH.....',
  '....SSMMSS......',
  '.....SSSS.......',
  '.C.AAAAAAAA.....',
  '.CASAAAAAASAC...',
  '.CASAAAAAASAC...',
  '.CS.AAAAAA.SC...',
  '.C..AAAAAA..C...',
  '.cc.BBBBBB.cc...',
  '....BB..BB......',
  '....BB..BB......',
  '...FFF..FFF.....',
];

/** The sleeping hero: the same body with closed eyes. */
const ASLEEP_ROWS: readonly string[] = BODY_ROWS.map((row) => row.replace('SESSES', 'SMSSMS'));

/** What the hand holds with no weapon worn: a plain staff in the body's tier colour (letter W). */
const STAFF_ROWS: readonly string[] = ['W', 'W', 'W', 'W', 'W'];
const STAFF_AT = { x: 13, y: 7 };

// ---------------------------------------------------------------------------------------------
// Weapons
// ---------------------------------------------------------------------------------------------

/**
 * Weapons are five pixels wide and sit on the right of the body, bottom row at y 12, grip in the third
 * column (x 13) with the hand beside it (S). Letters: L light edge, M blade, D shade, T guard and grip, G gem.
 * The three shapes of the sheet's weapons (dagger, sword, greatsword) are drawn for the hand, and so is
 * the one shape each named unique weapon has of its own.
 */
const HELD_X = 11;
const HELD_BOTTOM = 12;

const HELD_WEAPONS: Readonly<Record<string, readonly string[]>> = {
  dagger: ['..L..', '..LL.', '..LM.', '..LM.', '.TTT.', '..T..', '.ST..', '..T..', '..G..'],
  sword: [
    '..L..',
    '.LMD.',
    '.LMD.',
    '.LMD.',
    '.LMD.',
    '.LMD.',
    '.LMD.',
    'TTTTT',
    '..T..',
    '.ST..',
    '..T..',
    '.TGT.',
  ],
  greatsword: [
    '..L..',
    '.LMD.',
    'LLMDD',
    'LLMDD',
    'LLMDD',
    'LLMDD',
    'TTTTT',
    '..T..',
    '.ST..',
    '..T..',
    '.TGT.',
  ],
  // The unique weapons: a sprig, a pickaxe, a plumb on a pole, a pen, a scalpel and a three-bladed axe.
  twig: ['..G..', '.GLG.', '..M..', '.LM..', '..M..', '..M..', '..T..', '.ST..', '..T..', '..T..'],
  pick: ['LMMML', 'M.T.M', '..T..', '..T..', '..T..', '..T..', '..T..', '.ST..', '..T..', '..T..'],
  plumb: [
    '..G..',
    '.TTT.',
    '.LMD.',
    '.LMD.',
    '..M..',
    '..T..',
    '..T..',
    '..T..',
    '.ST..',
    '..T..',
    '..T..',
  ],
  pen: ['..T..', '.TLT.', '..M..', '.LMD.', '.LMD.', '.LMD.', '.LMD.', '.SMD.', '.LMD.', '..D..'],
  scalpel: [
    '..L..',
    '..L..',
    '..L..',
    '..LL.',
    '..L..',
    '..T..',
    '.LMD.',
    '.SMD.',
    '.LMD.',
    '..D..',
  ],
  axe: ['M.M.M', 'MMLMM', '.MMM.', '..T..', '..T..', '..T..', '..T..', '.ST..', '..T..', '..G..'],
};

/** The shape each named unique weapon is held as; any other weapon is held as its sheet shape. */
const UNIQUE_HELD: Readonly<Record<string, string>> = {
  fernblade: 'twig',
  'cascade-pick': 'pick',
  'plumb-of-quu': 'plumb',
  'the-red-pen': 'pen',
  scalpel: 'scalpel',
  'three-headed-axe': 'axe',
};

/** The grid and colours of a held weapon. An id the sheet lacks is held as a Leather dagger. */
function heldWeapon(id: string): SpriteLayer {
  const entry =
    gearSheetEntry(id) ??
    (gearSheetEntry('weapon-leather') as NonNullable<ReturnType<typeof gearSheetEntry>>);
  const unique = /^unique-(.+)$/.exec(id)?.[1];
  const rows =
    HELD_WEAPONS[(unique && UNIQUE_HELD[unique]) || entry.shape] ??
    (HELD_WEAPONS['dagger'] as readonly string[]);
  return {
    rows,
    palette: { ...BASE_PALETTE, ...entry.palette },
    x: HELD_X,
    y: HELD_BOTTOM + 1 - rows.length,
  };
}

// ---------------------------------------------------------------------------------------------
// Trinkets
// ---------------------------------------------------------------------------------------------

/**
 * A trinket shows in one of three places by the sheet's shape: a charm hangs from the belt, an amulet hangs
 * at the neck and a medallion is pinned to the shoulder. Letters: T trim, G gem. Rows start at y 6.
 */
const TRINKET_SPOTS: Readonly<Record<string, { y: number; rows: readonly string[] }>> = {
  charm: { y: 12, rows: ['...TTTGGTT......', '...G............'] },
  amulet: { y: 6, rows: ['.....TTTT.......', '......GG........', '......GG........'] },
  medallion: { y: 7, rows: ['..TGT...........', '..T.............'] },
};

function trinketLayer(id: string): SpriteLayer {
  const entry =
    gearSheetEntry(id) ??
    (gearSheetEntry('trinket-leather') as NonNullable<ReturnType<typeof gearSheetEntry>>);
  const spot =
    TRINKET_SPOTS[entry.shape] ??
    (TRINKET_SPOTS['charm'] as NonNullable<(typeof TRINKET_SPOTS)[string]>);
  return { rows: spot.rows, palette: { ...BASE_PALETTE, ...entry.palette }, y: spot.y };
}

// ---------------------------------------------------------------------------------------------
// Vocation marks
// ---------------------------------------------------------------------------------------------

/**
 * One small mark per Vocation, on the head (rows 0 to 2) in colours of its own, so it never reads as gear:
 * a cloth band for the Journeyman, a rust cap with brass goggles for the Smith, a steel helm with a red crest
 * for the Warden, a violet cap with a white plume for the Herald and a wide straw hat for the Pilgrim.
 */
const VOCATION_MARKS: Readonly<Record<string, { rows: readonly string[]; palette: Palette }>> = {
  Journeyman: {
    rows: ['................', '...bbbbbbbb.b...', '...........b....'],
    palette: { b: '#e6dcb4' },
  },
  Smith: {
    rows: ['....kkkkkk......', '...kllkkllk.....', '................'],
    palette: { k: '#8a3a26', l: '#ffcf40' },
  },
  Warden: {
    rows: ['....ssrrss......', '...zssssssz.....', '......ss........'],
    palette: { s: '#c3ccd8', z: '#6c7787', r: '#e0463e' },
  },
  Herald: {
    rows: ['....vvvvvv.ff...', '...vvvggvvvff...', '................'],
    palette: { v: '#7a52e0', g: '#f2c14e', f: '#f4f4f4' },
  },
  Pilgrim: {
    rows: ['.....hhhh.......', '..bbbbbbbbbb....', '................'],
    palette: { h: '#e0bf6a', b: '#b88a3e' },
  },
};

// ---------------------------------------------------------------------------------------------
// Pets
// ---------------------------------------------------------------------------------------------

/** Pets stand at the hero's feet, eight pixels wide, the last row on the ground (y 15). */
const PET_WIDTH = 8;

const PET_ROWS: Readonly<Record<string, readonly string[]>> = {
  'linter-cat': [
    '.D....D.',
    '.MD..DM.',
    '.MMMMMM.',
    '.MEMMEM.',
    '.MMNNMM.',
    '..MMMM.D',
    '.MMMMMMD',
    '.LL..LL.',
  ],
  'rubber-duck': [
    '...MM...',
    '..MMMM..',
    '..MEMMTT',
    '..MMMMT.',
    '.MMMMMM.',
    'DMLLMMMD',
    'DMMMMMMD',
    '.DDDDDD.',
  ],
  'flaky-wisp': [
    '...LL...',
    '..LMML..',
    '.LMMMML.',
    '.LEMMEL.',
    '.LMMMML.',
    '..MMMM..',
    '..M..M..',
    '.D....D.',
  ],
  'goblin-runt': [
    'LL....LL',
    '.LMMMML.',
    '..MEEM..',
    '..MMMM..',
    '..MTTM..',
    '.DMMMMD.',
    '..MMMM..',
    '..DD.DD.',
  ],
  'garbage-collectors-mote': [
    '...G....',
    '...L..G.',
    '.G.LL...',
    '..LMML..',
    '.GLMML.G',
    '..LMML..',
    '...LL.G.',
    '...D....',
  ],
  owl: [
    'D.DDDD.D',
    '.DMMMMD.',
    '.EKMMKE.',
    '.MMTTMM.',
    '.MLLLLM.',
    '.MLMMLM.',
    '..MLLM..',
    '..T..T..',
  ],
  'many-armed-goblin': [
    '.L....L.',
    '..LMML..',
    '..MEEM..',
    '..MMMM..',
    'A.MDDM.A',
    'AAMMMMAA',
    'A.MMMM.A',
    '..DD.DD.',
  ],
  'polyglot-parrot': [
    '..RR....',
    '.RRRR...',
    '.RERRYY.',
    '.RRRRY..',
    '.RRRBB..',
    '.RRBBB..',
    '..RBB...',
    '..Y.Y...',
  ],
  'hot-potato': [
    '...O....',
    '....O...',
    '..BBBB..',
    '.BLBBBB.',
    '.BEBBEB.',
    '.BBBBBBB',
    '.BBDBBB.',
    '..DDDD..',
  ],
  'pager-gremlin': [
    'R.....R.',
    '.R.MM.R.',
    '..MMMM..',
    '.MEMMEM.',
    '..MMMM..',
    '.MKKKMM.',
    '.MKGKMM.',
    '..D..D..',
  ],
  'coin-mote': ['.......L', '..LLLL..', '.LMMMML.', '.LMTTML.', '.LMTTML.', '.LMMMML.', '..DDDD..'],
};

/** Colours of the pets with no entry in the sheet's six (the Feat pets), and the stand-in for any other id. */
const EXTRA_PET_PALETTES: Readonly<Record<string, Palette>> = {
  'many-armed-goblin': { M: '#5fae46', L: '#8fd16f', D: '#2f6a24', E: '#ff3b3b', A: '#8fd16f' },
  'polyglot-parrot': { R: '#d9382c', Y: '#ffd23f', B: '#2f7fd8', E: '#111111' },
  'hot-potato': { B: '#b97b3a', L: '#d9a05b', D: '#7a4a1e', O: '#ff9c2b', E: '#111111' },
  'pager-gremlin': {
    M: '#7a8294',
    D: '#3a3f4c',
    E: '#ff3b3b',
    R: '#d13b3b',
    K: '#15110f',
    G: '#5fe08a',
  },
  'coin-mote': { M: '#c0c6d0', L: '#f4f6fa', T: '#8b93a3', D: '#6a7282' },
};

/** A pet the game has no art for (a future one): a small round critter, so it still stands beside the hero. */
const STAND_IN_PET: { rows: readonly string[]; palette: Palette } = {
  rows: ['..MMMM..', '.MMMMMM.', '.MEMMEM.', '.MMMMMM.', '.MMMMMM.', '..DDDD..'],
  palette: { M: '#8a93a6', D: '#3a3f4c', E: '#ffe26a' },
};

function petLayer(id: string): SpriteLayer {
  const rows = PET_ROWS[id];
  const palette = isPetSpriteId(id) ? petSheetEntry(id).palette : EXTRA_PET_PALETTES[id];
  const drawn = rows && palette ? { rows, palette } : STAND_IN_PET;
  return {
    rows: drawn.rows,
    palette: { ...BASE_PALETTE, ...drawn.palette },
    x: 0,
    y: SPRITE_GRID - drawn.rows.length,
  };
}

// ---------------------------------------------------------------------------------------------
// Composing
// ---------------------------------------------------------------------------------------------

/** The layers of a look, back to front, before they are laid onto the canvas. The hero starts at `shift`. */
export function heroLayers(
  look: HeroLook,
  asleep = false,
): {
  shift: number;
  layers: Readonly<Record<'pet' | 'body' | 'trinket' | 'weapon' | 'vocation', SpriteLayer | null>>;
} {
  const shift = look.pet ? PET_WIDTH : 0;
  const tier = HERO_TIER_PALETTES[look.palette] ?? HERO_TIER_PALETTES.rags;
  const body: Palette = {
    ...BASE_PALETTE,
    ...tier,
    // The cape (letters C and c) is drawn only when one is worn.
    ...(look.cape ? { C: look.cape, c: shade(look.cape, 0.35) } : {}),
  };
  const mark = look.vocation ? VOCATION_MARKS[look.vocation] : undefined;
  const placed = (layer: SpriteLayer): SpriteLayer => ({ ...layer, x: (layer.x ?? 0) + shift });
  return {
    shift,
    layers: {
      pet: look.pet ? petLayer(look.pet) : null,
      body: { rows: asleep ? ASLEEP_ROWS : BODY_ROWS, palette: body, x: shift },
      trinket: look.trinket ? placed(trinketLayer(look.trinket)) : null,
      weapon: look.weapon
        ? placed(heldWeapon(look.weapon))
        : { rows: STAFF_ROWS, palette: body, x: STAFF_AT.x + shift, y: STAFF_AT.y },
      vocation: mark
        ? { rows: mark.rows, palette: { ...BASE_PALETTE, ...mark.palette }, x: shift }
        : null,
    },
  };
}

/** Paint order, back to front. */
const ORDER = ['pet', 'body', 'trinket', 'weapon', 'vocation'] as const;

/** Looks already composed, by the fields that make them: a screen draws the same few heroes many times over. */
const ART_CACHE = new Map<string, SpriteArt>();
/** Well above the looks a real player cycles through; the cap only guards against odd input. */
const ART_CACHE_LIMIT = 256;

/**
 * The hero as colour paths on one canvas: 16 pixels wide, or 24 with a pet standing on the left, and 16 high.
 * The result is shared between callers: do not change it.
 */
export function heroArt(look: HeroLook, asleep = false): SpriteArt {
  const key = [
    look.palette,
    look.cape,
    look.weapon,
    look.trinket,
    look.pet,
    look.vocation,
    asleep,
  ].join('|');
  let art = ART_CACHE.get(key);
  if (art === undefined) {
    const { shift, layers } = heroLayers(look, asleep);
    const width = SPRITE_GRID + shift;
    const painted = ORDER.flatMap((name) => layers[name] ?? []);
    art = { width, height: SPRITE_GRID, paths: paintLayers(width, SPRITE_GRID, painted) };
    if (ART_CACHE.size >= ART_CACHE_LIMIT) {
      ART_CACHE.clear();
    }
    ART_CACHE.set(key, art);
  }
  return art;
}
