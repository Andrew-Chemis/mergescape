import {
  BASE_POWER,
  CAPS,
  NON_DEFAULT_BRANCH_FACTOR,
  POINTS,
  POWER_CAP,
  SIZE_POINTS,
  SOLO_KILL_FACTOR,
  ZONE_EXPONENT,
  ZONE_EXPONENT_OVERCLOCK,
} from './constants.js';
import { levelFor } from './d2table.js';
import type {
  BreakdownEntry,
  ExclusionReason,
  GameEvent,
  PlayerCounters,
  PlayerState,
  PRState,
  PrEvent,
  PrMergedEvent,
  ReviewerTally,
  ScoreResult,
  Skill,
  WeeklyStreakEvent,
} from './types.js';

// ---------------------------------------------------------------------------
// Hooks for Charms (task 11), Pledges (task 12) and Moguls (task 13).
// The defaults contribute nothing, so Power is 1 and points are unmodified.
// ---------------------------------------------------------------------------

export interface Term {
  readonly label: string;
  readonly value: number;
}

export interface HookContribution {
  /** Extra points credited to the event's own skill. */
  readonly points?: readonly Term[];
  /** Additive Power terms (Power = 1 + Σ terms, capped at POWER_CAP). */
  readonly power?: readonly Term[];
  /** Multiplier on the event's own points (not the daily-first bonus). */
  readonly pointsMultiplier?: { readonly label: string; readonly factor: number };
}

export interface HookContext {
  readonly event: PrEvent | WeeklyStreakEvent;
  readonly player: PlayerState;
  readonly pr: PRState;
  readonly now: Date;
  readonly level: number;
  readonly skill: Skill;
  /** The event's own points after solo / branch halving, before hooks. */
  readonly points: number;
}

export type ScoreHook = (ctx: HookContext) => HookContribution;

export interface ScoreHooks {
  readonly charms: ScoreHook;
  readonly pledges: ScoreHook;
  readonly mogul: ScoreHook;
}

const none: ScoreHook = () => ({});

export const NO_HOOKS: ScoreHooks = { charms: none, pledges: none, mogul: none };

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** UTC calendar day, YYYY-MM-DD. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Size points on merge: min(120, round(40 · log2(1 + LoC / 50))). */
export function sizePoints(additions: number, deletions: number): number {
  const loc = Math.max(0, additions + deletions);
  return Math.min(
    SIZE_POINTS.cap,
    Math.round(SIZE_POINTS.scale * Math.log2(1 + loc / SIZE_POINTS.divisor)),
  );
}

/** Zone(L) = (L + 1)^e. */
export function zoneFor(level: number, exponent: number = ZONE_EXPONENT): number {
  return Math.pow(level + 1, exponent);
}

/** 1.65 when Overclock was bought at or before `now` (R4.6, R9.6), else 1.6. */
export function zoneExponentFor(player: PlayerState, now: Date): number {
  const overclocked = player.vouchers.some(
    (v) => v.id === 'overclock' && Date.parse(v.boughtAt) <= now.getTime(),
  );
  return overclocked ? ZONE_EXPONENT_OVERCLOCK : ZONE_EXPONENT;
}

/** Counters as they stand on `day`: daily fields reset when the stored day differs. */
export function countersOn(counters: PlayerCounters, day: string): PlayerCounters {
  if (counters.day === day) return counters;
  return { day, opensToday: 0, firstEventClaimed: false, streakWeeks: counters.streakWeeks };
}

export function emptyPRState(repoId: number, number: number): PRState {
  return { repoId, number, reviews: [], reviewerTallies: [], reviewRoundCount: 0 };
}

function tallyFor(pr: PRState, reviewerId: number): ReviewerTally {
  return (
    pr.reviewerTallies.find((t) => t.reviewerId === reviewerId) ?? {
      reviewerId,
      decisiveReviews: 0,
      commentReviews: 0,
      inlineComments: 0,
    }
  );
}

function halve(value: number, factor: number): number {
  return Math.floor(value * factor);
}

const sum = (terms: readonly Term[]): number => terms.reduce((acc, t) => acc + t.value, 0);

// ---------------------------------------------------------------------------
// Base points per event (design §4.2)
// ---------------------------------------------------------------------------

interface Base {
  readonly skill: Skill | null;
  /** The event's own point terms, in display order. */
  readonly terms: readonly Term[];
  readonly excluded: ExclusionReason | null;
  readonly counters: PlayerCounters;
  readonly tally: ReviewerTally | null;
}

function mergeTerms(event: PrMergedEvent, pr: PRState): Term[] {
  const actorId = event.actor.id;
  const others = pr.reviews.filter((r) => r.reviewerId !== actorId);
  const { additions, deletions } = event.pr.stats;
  const merge: Term = { label: `Merged PR #${event.pr.number}`, value: POINTS.merged };
  const size: Term = {
    label: `Size (+${additions} / -${deletions}, log-scaled)`,
    value: sizePoints(additions, deletions),
  };
  const terms: Term[] = [merge, size];
  if (others.some((r) => r.state === 'APPROVED')) {
    terms.push({ label: 'Party bonus (approved by another human)', value: POINTS.partyBonus });
  }
  // R4.3: merged by the author with no reviews by other humans. A review by another
  // human rules out both the party bonus and the riposte, so only merge and size remain.
  if (event.mergedBy.id === actorId && others.length === 0) {
    const affected = sum(terms);
    terms.push({ label: 'Solo kill ×0.5', value: halve(affected, SOLO_KILL_FACTOR) - affected });
  }
  if (others.some((r) => r.state === 'CHANGES_REQUESTED')) {
    terms.push({ label: 'Riposte (addressed requested changes)', value: POINTS.riposte });
  }
  return terms;
}

function baseFor(
  event: PrEvent | WeeklyStreakEvent,
  role: 'actor' | 'approver',
  pr: PRState,
  counters: PlayerCounters,
): Base {
  const unchanged = { counters, tally: null };
  switch (event.kind) {
    case 'weekly_streak': {
      if (!event.qualified) {
        return {
          skill: 'endurance',
          terms: [{ label: 'Weekly streak missed', value: 0 }],
          excluded: 'streak-missed',
          counters: { ...counters, streakWeeks: 0 },
          tally: null,
        };
      }
      const weeks = counters.streakWeeks + 1;
      const counted = Math.min(CAPS.streakWeeks, weeks);
      return {
        skill: 'endurance',
        terms: [
          {
            label: `Weekly streak (${counted} week${counted === 1 ? '' : 's'})`,
            value: POINTS.weeklyStreakPerWeek * counted,
          },
        ],
        excluded: null,
        counters: { ...counters, streakWeeks: weeks },
        tally: null,
      };
    }
    case 'pr_opened':
    case 'pr_ready': {
      const label = event.kind === 'pr_opened' ? 'Opened PR' : 'Ready for review';
      if (event.kind === 'pr_opened' && event.pr.draft) {
        return { skill: 'smithing', terms: [], excluded: 'draft', ...unchanged };
      }
      const next = { ...counters, opensToday: counters.opensToday + 1 };
      if (counters.opensToday >= CAPS.opensPerDay) {
        return {
          skill: 'smithing',
          terms: [{ label: `${label} (daily cap of ${CAPS.opensPerDay} reached)`, value: 0 }],
          excluded: 'cap-reached',
          counters: next,
          tally: null,
        };
      }
      return {
        skill: 'smithing',
        terms: [{ label: `${label} #${event.pr.number}`, value: POINTS.opened }],
        excluded: null,
        counters: next,
        tally: null,
      };
    }
    case 'pr_merged': {
      if (role === 'approver') {
        return {
          skill: 'vigilance',
          terms: [
            { label: 'Verified kill (a PR you approved merged)', value: POINTS.verifiedKill },
          ],
          excluded: null,
          ...unchanged,
        };
      }
      return { skill: 'smithing', terms: mergeTerms(event, pr), excluded: null, ...unchanged };
    }
    case 'review_submitted': {
      if (event.actor.id === event.pr.authorId) {
        return { skill: 'vigilance', terms: [], excluded: 'own-pr', ...unchanged };
      }
      if (event.state === 'DISMISSED') {
        return { skill: 'vigilance', terms: [], excluded: 'not-scored', ...unchanged };
      }
      const tally = tallyFor(pr, event.actor.id);
      if (event.state === 'COMMENTED') {
        const capped = tally.commentReviews >= CAPS.commentReviewsPerPrPerReviewer;
        return {
          skill: 'vigilance',
          terms: [
            capped
              ? { label: 'Review: comment (cap of 1 per PR reached)', value: 0 }
              : { label: 'Review: comment', value: POINTS.reviewComment },
          ],
          excluded: capped ? 'cap-reached' : null,
          counters,
          tally: { ...tally, commentReviews: tally.commentReviews + 1 },
        };
      }
      const capped = tally.decisiveReviews >= CAPS.decisiveReviewsPerPrPerReviewer;
      const what = event.state === 'APPROVED' ? 'approved' : 'changes requested';
      return {
        skill: 'vigilance',
        terms: [
          capped
            ? { label: `Review: ${what} (cap of 2 per PR reached)`, value: 0 }
            : { label: `Review: ${what}`, value: POINTS.reviewDecisive },
        ],
        excluded: capped ? 'cap-reached' : null,
        counters,
        tally: { ...tally, decisiveReviews: tally.decisiveReviews + 1 },
      };
    }
    case 'review_comment': {
      if (event.actor.id === event.pr.authorId) {
        return { skill: 'oratory', terms: [], excluded: 'own-pr', ...unchanged };
      }
      const tally = tallyFor(pr, event.actor.id);
      const capped = tally.inlineComments >= CAPS.inlineCommentsPerPrPerReviewer;
      return {
        skill: 'oratory',
        terms: [
          capped
            ? { label: 'Inline comment (cap of 10 per PR reached)', value: 0 }
            : { label: 'Inline comment', value: POINTS.inlineComment },
        ],
        excluded: capped ? 'cap-reached' : null,
        counters,
        tally: { ...tally, inlineComments: tally.inlineComments + 1 },
      };
    }
    case 'pr_synchronized':
    case 'pr_closed':
      return { skill: null, terms: [], excluded: 'not-scored', ...unchanged };
  }
}

// ---------------------------------------------------------------------------
// score()
// ---------------------------------------------------------------------------

function result(
  event: GameEvent,
  player: PlayerState,
  now: Date,
  fields: Partial<Omit<ScoreResult, 'kind' | 'playerId' | 'level' | 'zone' | 'zoneExponent'>> &
    Pick<ScoreResult, 'next'>,
): ScoreResult {
  const level = levelFor(player.xp);
  const zoneExponent = zoneExponentFor(player, now);
  return {
    kind: event.kind,
    playerId: player.id,
    points: 0,
    power: BASE_POWER,
    zone: zoneFor(level, zoneExponent),
    zoneExponent,
    level,
    xp: 0,
    skillXp: {},
    skill: null,
    excluded: null,
    breakdown: [],
    ...fields,
  };
}

/**
 * Score one event for one player (requirement 4). Pure: no I/O, no clock.
 *
 * `player` and `pr` describe the state *before* the event; `next` carries the
 * counters to persist afterwards. For `pr_merged` the credited actor (author, or
 * the human merger of a bot-authored PR) scores the merge and each human approver
 * scores a verified kill: call once per player.
 */
export function score(
  event: GameEvent,
  player: PlayerState,
  pr: PRState,
  now: Date,
  hooks: ScoreHooks = NO_HOOKS,
): ScoreResult {
  const counters = countersOn(player.counters, utcDay(now));
  const unchanged = { next: { counters, reviewerTally: null } };

  if (event.kind === 'installation' || event.kind === 'installation_repositories') {
    return result(event, player, now, { excluded: 'not-scored', ...unchanged });
  }

  let role: 'actor' | 'approver';
  if (event.actor.id === player.id) {
    role = 'actor';
  } else if (
    event.kind === 'pr_merged' &&
    pr.reviews.some((r) => r.reviewerId === player.id && r.state === 'APPROVED')
  ) {
    role = 'approver';
  } else {
    return result(event, player, now, { excluded: 'not-a-participant', ...unchanged });
  }

  // R2.7: a bot actor earns nothing; human approvers of the same PR still score.
  if (role === 'actor' && event.actor.isBot) {
    return result(event, player, now, {
      excluded: 'bot',
      breakdown: [{ label: 'Bot account: no points', value: 0, kind: 'points' }],
      ...unchanged,
    });
  }

  const base = baseFor(event, role, pr, counters);
  const next = { counters: base.counters, reviewerTally: base.tally };
  const ownTerms: Term[] = [...base.terms];

  // R4.4: a PR to a non-default branch has all its points halved.
  if (event.kind !== 'weekly_streak' && !event.pr.baseRefIsDefault && sum(ownTerms) > 0) {
    const subtotal = sum(ownTerms);
    ownTerms.push({
      label: 'Non-default branch ×0.5',
      value: halve(subtotal, NON_DEFAULT_BRANCH_FACTOR) - subtotal,
    });
  }

  const skill = base.skill;
  if (skill === null || base.excluded !== null) {
    return result(event, player, now, {
      skill,
      excluded: base.excluded,
      breakdown: ownTerms.map((t) => ({ ...t, kind: 'points' })),
      next,
    });
  }

  // Daily first event (+20 Endurance), once per UTC day, on the first scoring event.
  const bonusTerms: Term[] = [];
  if (event.kind !== 'weekly_streak' && !counters.firstEventClaimed) {
    bonusTerms.push({ label: 'Daily first event', value: POINTS.dailyFirstEvent });
    next.counters = { ...next.counters, firstEventClaimed: true };
  }

  const level = levelFor(player.xp);
  const ctx: HookContext = { event, player, pr, now, level, skill, points: sum(ownTerms) };
  const contributions = [hooks.charms(ctx), hooks.pledges(ctx), hooks.mogul(ctx)];

  for (const c of contributions) ownTerms.push(...(c.points ?? []));
  for (const c of contributions) {
    if (c.pointsMultiplier) {
      const subtotal = sum(ownTerms);
      ownTerms.push({
        label: c.pointsMultiplier.label,
        value: Math.floor(subtotal * c.pointsMultiplier.factor) - subtotal,
      });
    }
  }

  const powerTerms: Term[] = [{ label: 'Base power', value: BASE_POWER }];
  for (const c of contributions) powerTerms.push(...(c.power ?? []));
  const rawPower = sum(powerTerms);
  if (rawPower > POWER_CAP) {
    powerTerms.push({ label: `Power cap ${POWER_CAP}`, value: POWER_CAP - rawPower });
  }
  const power = Math.min(POWER_CAP, rawPower);

  const ownPoints = sum(ownTerms);
  const bonusPoints = sum(bonusTerms);
  const points = ownPoints + bonusPoints;
  const zoneExponent = zoneExponentFor(player, now);
  const zone = zoneFor(level, zoneExponent);

  // R4.7: XP = floor(Points × Power × Zone). Endurance gets the daily-first share,
  // the event's skill gets the rest, so the split always sums to the total.
  const xp = Math.max(0, Math.floor(points * power * zone));
  const bonusXp = Math.min(xp, Math.floor(bonusPoints * power * zone));
  const skillXp: Partial<Record<Skill, number>> = {};
  // The daily-first bonus never applies to weekly_streak, so `skill` is not endurance here.
  skillXp[skill] = xp - bonusXp;
  if (bonusXp > 0) skillXp.endurance = bonusXp;

  const breakdown: BreakdownEntry[] = [
    ...ownTerms.map((t) => ({ ...t, kind: 'points' as const })),
    ...bonusTerms.map((t) => ({ ...t, kind: 'points' as const })),
    ...powerTerms.map((t) => ({ ...t, kind: 'power' as const })),
    {
      label: `Zone (Level ${level}, exponent ${zoneExponent})`,
      value: zone,
      kind: 'zone' as const,
    },
    { label: 'XP', value: xp, kind: 'xp' as const },
  ];

  return {
    kind: event.kind,
    playerId: player.id,
    points,
    power,
    zone,
    zoneExponent,
    level,
    xp,
    skillXp,
    skill,
    excluded: null,
    breakdown,
    next,
  };
}
