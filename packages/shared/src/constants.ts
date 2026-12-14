/**
 * Every game constant lives here and only here (tasks.md conventions).
 * Sources: design.md §4.2 (points, caps), §4.3–4.4 (power, zone), §5 (levelling),
 * §6.1 (run), §6.3 (charms), §6.4 (pledges), §6.5 (gold and shop).
 */

// ---------------------------------------------------------------------------
// Levelling (design §5, requirements 5.1–5.4)
// ---------------------------------------------------------------------------

export const MAX_LEVEL = 99;

export const SKILLS = ['smithing', 'vigilance', 'oratory', 'endurance'] as const;

/** Vocation thresholds as a share of total skill XP, checked in this order (R5.3). */
export const VOCATION_RULES = [
  { vocation: 'smith', skill: 'smithing', minShare: 0.55 },
  { vocation: 'warden', skill: 'vigilance', minShare: 0.55 },
  { vocation: 'herald', skill: 'oratory', minShare: 0.35 },
  { vocation: 'pilgrim', skill: 'endurance', minShare: 0.25 },
] as const;
export const DEFAULT_VOCATION = 'journeyman';

/** Gear tier by minimum character level (R5.4). */
export const GEAR_TIERS = [
  { minLevel: 1, tier: 'rags' },
  { minLevel: 10, tier: 'leather' },
  { minLevel: 30, tier: 'iron' },
  { minLevel: 50, tier: 'mithril' },
  { minLevel: 70, tier: 'rune' },
  { minLevel: 90, tier: 'dragon' },
  { minLevel: 99, tier: 'trimmed' },
] as const;

// ---------------------------------------------------------------------------
// Points (design §4.2, requirement 4.2)
// ---------------------------------------------------------------------------

export const POINTS = {
  opened: 10,
  merged: 90,
  partyBonus: 30,
  reviewDecisive: 40,
  reviewComment: 15,
  inlineComment: 5,
  verifiedKill: 25,
  riposte: 15,
  dailyFirstEvent: 20,
  weeklyStreakPerWeek: 50,
} as const;

/** Size points: min(cap, round(scale · log2(1 + (adds + dels) / divisor))). */
export const SIZE_POINTS = {
  scale: 40,
  divisor: 50,
  cap: 120,
} as const;

export const CAPS = {
  /** Opens that earn points per player per UTC day. */
  opensPerDay: 5,
  /** APPROVED / CHANGES_REQUESTED reviews that score, per PR per reviewer. */
  decisiveReviewsPerPrPerReviewer: 2,
  /** COMMENTED reviews that score, per PR per reviewer. */
  commentReviewsPerPrPerReviewer: 1,
  /** Inline review comments that score, per PR per reviewer. */
  inlineCommentsPerPrPerReviewer: 10,
  /** Weekly streak multiplier cap (consecutive weeks). */
  streakWeeks: 10,
} as const;

/** Streak qualification at run end (design §4.2): ≥1 merged or ≥3 reviews. */
export const STREAK_QUALIFY = {
  minMerges: 1,
  minScoringReviews: 3,
} as const;

/** Solo kill (R4.3) and non-default branch (R4.4) both halve. */
export const SOLO_KILL_FACTOR = 0.5;
export const NON_DEFAULT_BRANCH_FACTOR = 0.5;

// ---------------------------------------------------------------------------
// Power and Zone (design §4.3–4.4, requirements 4.5–4.6)
// ---------------------------------------------------------------------------

export const BASE_POWER = 1;
export const POWER_CAP = 8;
export const ZONE_EXPONENT = 1.6;
export const ZONE_EXPONENT_OVERCLOCK = 1.65;

// ---------------------------------------------------------------------------
// Bot detection (requirement 2.7)
// ---------------------------------------------------------------------------

export const BOT_USER_TYPE = 'Bot';
export const BOT_LOGIN_SUFFIX = '[bot]';

// ---------------------------------------------------------------------------
// Weekly run (design §6.1, requirements 6.1–6.8)
// ---------------------------------------------------------------------------

export const ACTS = ['scout', 'raid', 'boss'] as const;

/** Act targets as a fraction of the 8-week median weekly XP. */
export const ACT_TARGET_FRACTION = { scout: 0.6, raid: 1.0, boss: 1.5 } as const;
export const TARGET_MEDIAN_WEEKS = 8;
export const NEW_PLAYER_MIN_HISTORY_WEEKS = 3;
export const NEW_PLAYER_FLAT_WEEKLY_XP = 2000;
/** Targets never exceed this multiple of the previous week's actual XP. */
export const TARGET_MAX_PREVIOUS_WEEK_MULTIPLE = 2;

/** Legendary Charm offer on every Nth Renown. */
export const RENOWN_LEGENDARY_EVERY = 4;
/** New biome every N Renown. */
export const RENOWN_PER_BIOME = 8;
export const BIOMES = [
  'town',
  'sewers-of-legacy',
  'flaky-marsh',
  'dependency-mines',
  'release-peaks',
  'the-rebase-abyss',
] as const;

/** Rollover fires Monday 00:05 UTC (EventBridge); the run itself starts Monday 00:00 UTC. */
export const ROLLOVER_CRON = 'cron(5 0 ? * MON *)';

// ---------------------------------------------------------------------------
// Gold (design §6.5, requirement 8.1)
// ---------------------------------------------------------------------------

export const GOLD = {
  /** 1 gold per this many points scored. */
  pointsPerGold: 10,
  actClear: { scout: 20, raid: 40, boss: 100 },
  /** Interest: 1 gold per this many held, at each act clear. */
  interestPer: 25,
  interestCap: 10,
  interestCapDeepPockets: 20,
  eliteDrop: 25,
} as const;

// ---------------------------------------------------------------------------
// Shop (design §6.5, requirements 8.3–8.4, 9.5)
// ---------------------------------------------------------------------------

export const RARITIES = ['common', 'uncommon', 'rare', 'legendary'] as const;

export const RARITY_WEIGHTS = { common: 70, uncommon: 22, rare: 7, legendary: 1 } as const;
export const RARITY_POWER = { common: 0.25, uncommon: 0.5, rare: 1.0, legendary: 2.0 } as const;

export const SHOP_PRICES = {
  charm: { common: 40, uncommon: 70, rare: 120, legendary: 250 },
  pack: { pledge: 60, charm: 100, mogul: 50 },
  voucherBase: 150,
  voucherStepPerOwned: 50,
  rerollBase: 20,
  rerollBaseCheaper: 10,
  rerollStep: 10,
  shrineRemoval: 50,
  /** Charms sell back at this fraction of their price. */
  sellBackFraction: 0.5,
} as const;

export const SHOP_LAYOUT = {
  charms: 2,
  packs: 2,
  vouchers: 1,
  packOptions: 3,
  packKeep: 1,
} as const;

export const PACK_KINDS = ['pledge', 'charm', 'mogul'] as const;

// ---------------------------------------------------------------------------
// Charms, Pledges, Vouchers, Moguls (design §6.2–6.5)
// ---------------------------------------------------------------------------

export const CHARM_SLOTS = 5;
export const CHARM_SLOTS_WITH_BELT = 6;
/** A duplicate stacks once; the next copy is auto-sold. */
export const CHARM_MAX_STACK = 2;

export const CHARM_IDS = [
  'rubber-duck',
  'night-owl',
  'small-hands',
  'second-pair-of-eyes',
  'hot-potato',
  'grey-beard',
  'jesters-rebase',
  'loaded-dice',
  'oracle',
] as const;

export const PLEDGE_IDS = [
  'strike',
  'defend',
  'big-game-hunter',
  'mentor',
  'clean-sweep',
  'pair-up',
] as const;
export const STARTING_DECK = [
  'strike',
  'defend',
  'big-game-hunter',
  'mentor',
  'clean-sweep',
] as const;
export const DECK_CAP = 20;
export const PLEDGE_HAND_SIZE = 5;
export const PLEDGE_MAX_PLAYED = 3;
/** Unplayed hands auto-play the top 3 after Tuesday 23:59 UTC (R9.3). */
export const PLEDGE_AUTOPLAY_DEADLINE_UTC = { isoWeekday: 2, hour: 23, minute: 59 } as const;

export const VOUCHER_IDS = [
  'charm-belt',
  'cheaper-rerolls',
  'scouts-eye',
  'deep-pockets',
  'shrine-pass',
  'overclock',
] as const;

export const MOGUL_IDS = [
  'rocket-man',
  'leather-jacket',
  'turtleneck',
  'hoodie',
  'founder',
  'two-pizza-boss',
] as const;
