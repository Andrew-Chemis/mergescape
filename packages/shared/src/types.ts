import type {
  ACTS,
  BIOMES,
  CHARM_IDS,
  GEAR_TIERS,
  MOGUL_IDS,
  PACK_KINDS,
  PLEDGE_IDS,
  RARITIES,
  SKILLS,
  VOCATION_RULES,
  DEFAULT_VOCATION,
  VOUCHER_IDS,
} from './constants.js';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

export type Skill = (typeof SKILLS)[number];
export type Rarity = (typeof RARITIES)[number];
export type CharmId = (typeof CHARM_IDS)[number];
export type PledgeId = (typeof PLEDGE_IDS)[number];
export type VoucherId = (typeof VOUCHER_IDS)[number];
export type MogulId = (typeof MOGUL_IDS)[number];
export type Act = (typeof ACTS)[number];
export type Biome = (typeof BIOMES)[number];
export type PackKind = (typeof PACK_KINDS)[number];
export type GearTier = (typeof GEAR_TIERS)[number]['tier'];
export type Vocation = (typeof VOCATION_RULES)[number]['vocation'] | typeof DEFAULT_VOCATION;

/** ISO-8601 timestamp string, e.g. "2026-11-06T09:30:00Z". */
export type IsoTimestamp = string;

// ---------------------------------------------------------------------------
// GameEvent: the normalised webhook (task 4). Only fields from requirement 3.1–3.2
// and research.md §5 may appear here; see ALLOWED_GAME_EVENT_KEYS in normalize.ts.
// ---------------------------------------------------------------------------

export interface Actor {
  /** Numeric GitHub user id. */
  readonly id: number;
  readonly login: string;
  /** True when `type === 'Bot'` or the login ends with `[bot]` (R2.7). */
  readonly isBot: boolean;
}

export interface PrStats {
  readonly additions: number;
  readonly deletions: number;
  readonly changedFiles: number;
  readonly commits: number;
}

/** PR metadata carried by every PR-scoped event. */
export interface PrRef {
  readonly installationId: number;
  readonly repoId: number;
  readonly repoPrivate: boolean;
  readonly number: number;
  readonly authorId: number;
  readonly authorIsBot: boolean;
  readonly draft: boolean;
  readonly baseRefIsDefault: boolean;
  readonly openedAt: IsoTimestamp;
  /** Present on `pull_request` events; absent on review events (research §5). */
  readonly stats?: PrStats;
}

interface PrEventBase {
  /** Credited actor: the account whose character this event may score for. */
  readonly actor: Actor;
  readonly occurredAt: IsoTimestamp;
  readonly pr: PrRef;
}

export interface PrOpenedEvent extends PrEventBase {
  readonly kind: 'pr_opened';
}
export interface PrReadyEvent extends PrEventBase {
  readonly kind: 'pr_ready';
}
export interface PrSynchronizedEvent extends PrEventBase {
  readonly kind: 'pr_synchronized';
}
export interface PrClosedEvent extends PrEventBase {
  readonly kind: 'pr_closed';
  readonly closedAt: IsoTimestamp;
}
export interface PrMergedEvent extends PrEventBase {
  readonly kind: 'pr_merged';
  readonly mergedAt: IsoTimestamp;
  readonly mergedBy: Actor;
  /** `pull_request.closed` always carries the size fields. */
  readonly pr: PrRef & { readonly stats: PrStats };
}

export type ReviewState = 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED';

export interface ReviewSubmittedEvent extends PrEventBase {
  readonly kind: 'review_submitted';
  readonly state: ReviewState;
  readonly submittedAt: IsoTimestamp;
}

export interface ReviewCommentEvent extends PrEventBase {
  readonly kind: 'review_comment';
}

export type InstallationAction =
  'created' | 'deleted' | 'suspend' | 'unsuspend' | 'new_permissions_accepted';

export interface InstallationEvent {
  readonly kind: 'installation';
  readonly action: InstallationAction;
  readonly installationId: number;
  readonly accountId: number;
  /** Repository ids listed in the payload (only on `created`); names are never kept. */
  readonly repoIds: readonly number[];
}

export interface InstallationRepositoriesEvent {
  readonly kind: 'installation_repositories';
  readonly action: 'added' | 'removed';
  readonly installationId: number;
  readonly accountId: number;
  readonly repoIdsAdded: readonly number[];
  readonly repoIdsRemoved: readonly number[];
}

/**
 * Synthetic event produced by the weekly rollover (not by a webhook): scores the
 * weekly streak (design §4.2). `qualified` means ≥1 merge or ≥3 scoring reviews.
 */
export interface WeeklyStreakEvent {
  readonly kind: 'weekly_streak';
  readonly actor: Actor;
  readonly occurredAt: IsoTimestamp;
  readonly weekKey: string;
  readonly qualified: boolean;
}

export type PrEvent =
  | PrOpenedEvent
  | PrReadyEvent
  | PrSynchronizedEvent
  | PrClosedEvent
  | PrMergedEvent
  | ReviewSubmittedEvent
  | ReviewCommentEvent;

export type GameEvent =
  PrEvent | InstallationEvent | InstallationRepositoriesEvent | WeeklyStreakEvent;

export type GameEventKind = GameEvent['kind'];

// ---------------------------------------------------------------------------
// State passed to the scorer. Both describe the world *before* the event.
// ---------------------------------------------------------------------------

/** Per-day and per-week counters carried on the player profile. */
export interface PlayerCounters {
  /** UTC day (YYYY-MM-DD) the daily counters belong to; other days read as zero. */
  readonly day: string;
  readonly opensToday: number;
  readonly firstEventClaimed: boolean;
  /** Consecutive qualifying weeks before the current one. */
  readonly streakWeeks: number;
}

export interface OwnedCharm {
  readonly id: CharmId;
  readonly copies: number;
  readonly acquiredAt: IsoTimestamp;
}

export interface Charm {
  readonly id: CharmId;
  readonly name: string;
  readonly rarity: Rarity;
  readonly power: number;
}

export interface Pledge {
  readonly id: PledgeId;
  readonly upgraded: boolean;
}

export interface PledgeInPlay extends Pledge {
  readonly progress: number;
  readonly completedAt: IsoTimestamp | null;
}

export interface Voucher {
  readonly id: VoucherId;
  readonly boughtAt: IsoTimestamp;
}

export interface Mogul {
  readonly id: MogulId;
  readonly name: string;
  readonly modifier: string;
  /** True for modifiers whose text says "this week" (R7.4): apply from Monday. */
  readonly appliesAllWeek: boolean;
}

export interface PlayerState {
  readonly id: number;
  readonly login: string;
  /** Cumulative character XP. */
  readonly xp: number;
  readonly skillXp: Readonly<Record<Skill, number>>;
  readonly gold: number;
  readonly renown: number;
  readonly counters: PlayerCounters;
  readonly charms: readonly OwnedCharm[];
  readonly deck: readonly Pledge[];
  readonly vouchers: readonly Voucher[];
}

/** A human review as persisted (R3.2). Bot reviews are never stored. */
export interface ReviewRecord {
  readonly reviewerId: number;
  readonly state: ReviewState;
  readonly submittedAt: IsoTimestamp;
  readonly inlineCommentCount: number;
}

/** Per-PR, per-reviewer cap counters. */
export interface ReviewerTally {
  readonly reviewerId: number;
  readonly decisiveReviews: number;
  readonly commentReviews: number;
  readonly inlineComments: number;
}

export interface PRState {
  readonly repoId: number;
  readonly number: number;
  /** Human reviews received so far, oldest first. */
  readonly reviews: readonly ReviewRecord[];
  readonly reviewerTallies: readonly ReviewerTally[];
  readonly reviewRoundCount: number;
}

// ---------------------------------------------------------------------------
// ScoreResult
// ---------------------------------------------------------------------------

export type BreakdownKind = 'points' | 'power' | 'zone' | 'xp';

export interface BreakdownEntry {
  readonly label: string;
  readonly value: number;
  readonly kind: BreakdownKind;
}

export type ExclusionReason =
  'bot' | 'not-a-participant' | 'not-scored' | 'draft' | 'own-pr' | 'cap-reached' | 'streak-missed';

export interface ScoreResult {
  readonly kind: GameEventKind;
  readonly playerId: number;
  /** Base points after solo / branch / hook modifiers (integer). */
  readonly points: number;
  readonly power: number;
  readonly zone: number;
  readonly zoneExponent: number;
  /** Character level at scoring time. */
  readonly level: number;
  /** floor(points × power × zone). */
  readonly xp: number;
  /** How `xp` splits across skills; the values sum to `xp`. */
  readonly skillXp: Readonly<Partial<Record<Skill, number>>>;
  /** The skill credited for the event itself (daily-first XP goes to Endurance). */
  readonly skill: Skill | null;
  /** Set when the event awards nothing to this player, with the reason. */
  readonly excluded: ExclusionReason | null;
  readonly breakdown: readonly BreakdownEntry[];
  /** Counters to persist after this event. */
  readonly next: {
    readonly counters: PlayerCounters;
    readonly reviewerTally: ReviewerTally | null;
  };
}

// ---------------------------------------------------------------------------
// Run and shop (shapes for v1 tasks 12–16)
// ---------------------------------------------------------------------------

export interface ActTargets {
  readonly scout: number;
  readonly raid: number;
  readonly boss: number;
}

export interface RunState {
  /** ISO week key, UTC, e.g. "2026-W46". */
  readonly weekKey: string;
  readonly currentAct: Act | 'complete';
  readonly weeklyXp: number;
  readonly targets: ActTargets;
  readonly clearedActs: readonly Act[];
  readonly mogul: MogulId;
  readonly hand: readonly Pledge[];
  readonly inPlay: readonly PledgeInPlay[];
  readonly shopSeed: string;
  readonly shopOpen: boolean;
}

export interface ShopCharmSlot {
  readonly charmId: CharmId;
  readonly rarity: Rarity;
  readonly price: number;
  readonly sold: boolean;
}

export interface ShopPackSlot {
  readonly kind: PackKind;
  readonly price: number;
  readonly sold: boolean;
}

export interface ShopVoucherSlot {
  readonly voucherId: VoucherId;
  readonly price: number;
  readonly sold: boolean;
}

export interface ShopStock {
  readonly charms: readonly ShopCharmSlot[];
  readonly packs: readonly ShopPackSlot[];
  readonly voucher: ShopVoucherSlot | null;
  readonly rerollsThisVisit: number;
  readonly nextRerollPrice: number;
}
