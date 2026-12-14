import { describe, expect, it, vi } from 'vitest';
import { CAPS, POINTS, POWER_CAP } from './constants.js';
import { D2_XP } from './d2table.js';
import {
  NO_HOOKS,
  countersOn,
  emptyPRState,
  score,
  sizePoints,
  utcDay,
  zoneFor,
  type HookContribution,
  type ScoreHooks,
} from './score.js';
import type {
  Actor,
  GameEvent,
  PlayerCounters,
  PlayerState,
  PRState,
  PrMergedEvent,
  PrOpenedEvent,
  PrReadyEvent,
  PrRef,
  ReviewCommentEvent,
  ReviewerTally,
  ReviewRecord,
  ReviewState,
  ReviewSubmittedEvent,
  ScoreResult,
  WeeklyStreakEvent,
} from './types.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const NOW = new Date('2026-11-10T15:00:00Z');
const TODAY = '2026-11-10';

const ALICE: Actor = { id: 1001, login: 'alice-example', isBot: false };
const BOB: Actor = { id: 1002, login: 'bob-example', isBot: false };
const CAROL: Actor = { id: 1003, login: 'carol-example', isBot: false };
const BOT: Actor = { id: 2001, login: 'deps-helper[bot]', isBot: true };

/** Level → cumulative XP at the start of that level. */
const xpAt = (level: number): number => D2_XP[level] ?? 0;

/** Default counters have today's daily-first bonus already claimed, to isolate table rows. */
function counters(overrides: Partial<PlayerCounters> = {}): PlayerCounters {
  return { day: TODAY, opensToday: 0, firstEventClaimed: true, streakWeeks: 0, ...overrides };
}

function player(actor: Actor = ALICE, overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: actor.id,
    login: actor.login,
    xp: 0,
    skillXp: { smithing: 0, vigilance: 0, oratory: 0, endurance: 0 },
    gold: 0,
    renown: 0,
    counters: counters(),
    charms: [],
    deck: [],
    vouchers: [],
    ...overrides,
  };
}

function ref(overrides: Partial<PrRef> = {}): PrRef {
  return {
    installationId: 900001,
    repoId: 100001,
    repoPrivate: true,
    number: 7,
    authorId: ALICE.id,
    authorIsBot: false,
    draft: false,
    baseRefIsDefault: true,
    openedAt: '2026-11-10T09:00:00Z',
    ...overrides,
  };
}

function opened(
  overrides: Partial<PrRef> = {},
  kind: 'pr_opened' | 'pr_ready' = 'pr_opened',
): PrOpenedEvent | PrReadyEvent {
  return {
    kind,
    actor: ALICE,
    occurredAt: '2026-11-10T09:00:00Z',
    pr: ref(overrides),
  };
}

function merged(
  opts: {
    additions?: number;
    deletions?: number;
    by?: Actor;
    actor?: Actor;
    pr?: Partial<PrRef>;
  } = {},
): PrMergedEvent {
  const actor = opts.actor ?? ALICE;
  return {
    kind: 'pr_merged',
    actor,
    occurredAt: '2026-11-10T14:00:00Z',
    mergedAt: '2026-11-10T14:00:00Z',
    mergedBy: opts.by ?? actor,
    pr: {
      ...ref({ authorId: actor.id, ...opts.pr }),
      stats: {
        additions: opts.additions ?? 100,
        deletions: opts.deletions ?? 20,
        changedFiles: 5,
        commits: 4,
      },
    },
  };
}

function review(
  state: ReviewState,
  actor: Actor = BOB,
  prOverrides: Partial<PrRef> = {},
): ReviewSubmittedEvent {
  return {
    kind: 'review_submitted',
    actor,
    occurredAt: '2026-11-10T13:00:00Z',
    submittedAt: '2026-11-10T13:00:00Z',
    state,
    pr: ref(prOverrides),
  };
}

function comment(actor: Actor = BOB, prOverrides: Partial<PrRef> = {}): ReviewCommentEvent {
  return {
    kind: 'review_comment',
    actor,
    occurredAt: '2026-11-10T13:01:00Z',
    pr: ref(prOverrides),
  };
}

function streak(qualified: boolean, actor: Actor = ALICE): WeeklyStreakEvent {
  return {
    kind: 'weekly_streak',
    actor,
    occurredAt: '2026-11-16T00:05:00Z',
    weekKey: '2026-W46',
    qualified,
  };
}

function rec(reviewerId: number, state: ReviewState): ReviewRecord {
  return { reviewerId, state, submittedAt: '2026-11-10T12:00:00Z', inlineCommentCount: 0 };
}

function prState(reviews: ReviewRecord[] = [], tallies: ReviewerTally[] = []): PRState {
  return { ...emptyPRState(100001, 7), reviews, reviewerTallies: tallies };
}

function tally(reviewerId: number, overrides: Partial<ReviewerTally> = {}): ReviewerTally {
  return { reviewerId, decisiveReviews: 0, commentReviews: 0, inlineComments: 0, ...overrides };
}

function hooks(partial: Partial<Record<keyof ScoreHooks, HookContribution>>): ScoreHooks {
  return {
    charms: () => partial.charms ?? {},
    pledges: () => partial.pledges ?? {},
    mogul: () => partial.mogul ?? {},
  };
}

const ZONE_L1 = zoneFor(1); // 2^1.6

/** Points entries sum to points, power entries to power, and XP comes last. */
function expectConsistent(r: ScoreResult): void {
  const pointsSum = r.breakdown.filter((b) => b.kind === 'points').reduce((a, b) => a + b.value, 0);
  expect(pointsSum).toBe(r.points);
  const skillSum = Object.values(r.skillXp).reduce((a, b) => a + b, 0);
  expect(skillSum).toBe(r.xp);
  if (r.excluded === null) {
    const powerSum = r.breakdown.filter((b) => b.kind === 'power').reduce((a, b) => a + b.value, 0);
    expect(powerSum).toBeCloseTo(r.power, 10);
    expect(r.breakdown.at(-1)).toEqual({ label: 'XP', value: r.xp, kind: 'xp' });
    expect(r.breakdown.find((b) => b.kind === 'zone')?.value).toBe(r.zone);
    expect(r.xp).toBe(Math.floor(r.points * r.power * r.zone));
  } else {
    expect(r.xp).toBe(0);
  }
}

function run(event: GameEvent, p: PlayerState = player(), pr: PRState = prState(), h = NO_HOOKS) {
  const r = score(event, p, pr, NOW, h);
  expectConsistent(r);
  return r;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

describe('helpers', () => {
  it.each([
    [0, 0],
    [1, 1],
    [50, 40],
    [120, 71],
    [300, 112],
    [100, 63],
    // The formula reaches the 120 cap at 347 LoC (design prose says "1000+ → 120").
    [346, 119],
    [347, 120],
    [1000, 120],
    [4000, 120],
  ])('sizePoints(%i LoC) = %i', (loc, points) => {
    expect(sizePoints(loc, 0)).toBe(points);
  });

  it('sizePoints adds additions and deletions and ignores negatives', () => {
    expect(sizePoints(250, 50)).toBe(112);
    expect(sizePoints(-10, 0)).toBe(0);
  });

  it('zoneFor is (L+1)^1.6 by default', () => {
    expect(zoneFor(1)).toBeCloseTo(3.0314, 4);
    expect(zoneFor(23)).toBeCloseTo(161.5615, 4);
    expect(zoneFor(60)).toBeCloseTo(718.667, 3);
    expect(zoneFor(1, 1.65)).toBeCloseTo(Math.pow(2, 1.65), 10);
  });

  it('utcDay uses the UTC calendar day', () => {
    expect(utcDay(new Date('2026-11-10T23:59:59-08:00'))).toBe('2026-11-11');
  });

  it('countersOn resets daily fields on a new day but keeps the streak', () => {
    const c = counters({
      day: '2026-11-09',
      opensToday: 5,
      firstEventClaimed: true,
      streakWeeks: 3,
    });
    expect(countersOn(c, TODAY)).toEqual({
      day: TODAY,
      opensToday: 0,
      firstEventClaimed: false,
      streakWeeks: 3,
    });
    expect(countersOn(c, '2026-11-09')).toBe(c);
  });
});

// ---------------------------------------------------------------------------
// One test per row of design.md §4.2
// ---------------------------------------------------------------------------

describe('points table (design §4.2)', () => {
  it('PR opened (non-draft, default branch): 10 Smithing', () => {
    const r = run(opened());
    expect(r.points).toBe(POINTS.opened);
    expect(r.skill).toBe('smithing');
    expect(r.power).toBe(1);
    expect(r.level).toBe(1);
    expect(r.xp).toBe(Math.floor(10 * ZONE_L1));
    expect(r.skillXp).toEqual({ smithing: 30 });
    expect(r.next.counters.opensToday).toBe(1);
    expect(r.breakdown[0]).toEqual({ label: 'Opened PR #7', value: 10, kind: 'points' });
  });

  it('draft PR opened: no points (drafts earn on ready_for_review)', () => {
    const r = run(opened({ draft: true }));
    expect(r.excluded).toBe('draft');
    expect(r.points).toBe(0);
    expect(r.skill).toBe('smithing');
    expect(r.next.counters.opensToday).toBe(0);
  });

  it('PR ready for review: 10 Smithing, counts toward the daily open cap', () => {
    const r = run(opened({ draft: false }, 'pr_ready'));
    expect(r.points).toBe(10);
    expect(r.breakdown[0]?.label).toBe('Ready for review #7');
    expect(r.next.counters.opensToday).toBe(1);
  });

  it('PR merged (yours), with another human approval: 90 + size + party 30, Smithing', () => {
    const r = run(merged({ by: BOB }), player(), prState([rec(BOB.id, 'APPROVED')]));
    // 120 LoC → size 71
    expect(r.points).toBe(90 + 71 + 30);
    expect(r.skill).toBe('smithing');
    expect(r.breakdown.slice(0, 3)).toEqual([
      { label: 'Merged PR #7', value: 90, kind: 'points' },
      { label: 'Size (+100 / -20, log-scaled)', value: 71, kind: 'points' },
      { label: 'Party bonus (approved by another human)', value: 30, kind: 'points' },
    ]);
  });

  it('size points on merge: log-scaled and capped at 120', () => {
    const r = run(merged({ additions: 3000, deletions: 1000, by: BOB }));
    expect(r.points).toBe(90 + 120);
  });

  it('party bonus needs an APPROVED review from a different human', () => {
    const commentedOnly = run(merged(), player(), prState([rec(BOB.id, 'COMMENTED')]));
    expect(commentedOnly.points).toBe(90 + 71);
    expect(commentedOnly.breakdown.some((b) => b.label.startsWith('Party'))).toBe(false);
  });

  it('review APPROVED: 40 Vigilance', () => {
    const r = run(review('APPROVED'), player(BOB));
    expect(r.points).toBe(40);
    expect(r.skill).toBe('vigilance');
    expect(r.breakdown[0]?.label).toBe('Review: approved');
    expect(r.next.reviewerTally).toEqual(tally(BOB.id, { decisiveReviews: 1 }));
  });

  it('review CHANGES_REQUESTED: 40 Vigilance', () => {
    const r = run(review('CHANGES_REQUESTED'), player(BOB));
    expect(r.points).toBe(40);
    expect(r.breakdown[0]?.label).toBe('Review: changes requested');
  });

  it('review COMMENTED: 15 Vigilance', () => {
    const r = run(review('COMMENTED'), player(BOB));
    expect(r.points).toBe(15);
    expect(r.skill).toBe('vigilance');
    expect(r.next.reviewerTally).toEqual(tally(BOB.id, { commentReviews: 1 }));
  });

  it('review DISMISSED: nothing', () => {
    const r = run(review('DISMISSED'), player(BOB));
    expect(r.excluded).toBe('not-scored');
    expect(r.next.reviewerTally).toBeNull();
  });

  it('inline review comment: 5 Oratory', () => {
    const r = run(comment(), player(BOB));
    expect(r.points).toBe(5);
    expect(r.skill).toBe('oratory');
    expect(r.next.reviewerTally).toEqual(tally(BOB.id, { inlineComments: 1 }));
  });

  it('verified kill: +25 Vigilance to an approver when the PR merges', () => {
    const r = run(merged(), player(BOB), prState([rec(BOB.id, 'APPROVED')]));
    expect(r.points).toBe(25);
    expect(r.skill).toBe('vigilance');
    expect(r.breakdown[0]?.label).toBe('Verified kill (a PR you approved merged)');
  });

  it('riposte: +15 Smithing when your PR received CHANGES_REQUESTED and then merged', () => {
    const r = run(merged(), player(), prState([rec(BOB.id, 'CHANGES_REQUESTED')]));
    expect(r.points).toBe(90 + 71 + 15);
    expect(r.breakdown.map((b) => b.label)).toContain('Riposte (addressed requested changes)');
  });

  it('PR closed unmerged: 0, no penalty', () => {
    const event: GameEvent = {
      kind: 'pr_closed',
      actor: ALICE,
      occurredAt: '2026-11-10T14:00:00Z',
      closedAt: '2026-11-10T14:00:00Z',
      pr: ref(),
    };
    const r = run(
      event,
      player({ ...ALICE }, { counters: counters({ firstEventClaimed: false }) }),
    );
    expect(r.excluded).toBe('not-scored');
    expect(r.skill).toBeNull();
    expect(r.points).toBe(0);
    // An unscored event does not claim the daily-first bonus.
    expect(r.next.counters.firstEventClaimed).toBe(false);
  });

  it('synchronize: counted elsewhere, never scored', () => {
    const r = run({ ...opened(), kind: 'pr_synchronized' });
    expect(r.excluded).toBe('not-scored');
  });

  it('daily first event: +20 Endurance once per UTC day', () => {
    const p = player(BOB, { counters: counters({ firstEventClaimed: false }) });
    const r = run(review('APPROVED'), p);
    expect(r.points).toBe(40 + 20);
    expect(r.breakdown[1]).toEqual({ label: 'Daily first event', value: 20, kind: 'points' });
    expect(r.skillXp).toEqual({
      endurance: Math.floor(20 * ZONE_L1),
      vigilance: Math.floor(60 * ZONE_L1) - Math.floor(20 * ZONE_L1),
    });
    expect(r.next.counters.firstEventClaimed).toBe(true);

    const second = run(review('APPROVED'), player(BOB, { counters: r.next.counters }));
    expect(second.points).toBe(40);
  });

  it('daily first event resets on a new UTC day', () => {
    const p = player(BOB, { counters: counters({ day: '2026-11-09', firstEventClaimed: true }) });
    expect(run(review('APPROVED'), p).points).toBe(60);
  });

  it('weekly streak: 50 × consecutive weeks, Endurance', () => {
    const r = run(streak(true), player(ALICE, { counters: counters({ streakWeeks: 0 }) }));
    expect(r.points).toBe(50);
    expect(r.skill).toBe('endurance');
    expect(r.skillXp).toEqual({ endurance: r.xp });
    expect(r.breakdown[0]?.label).toBe('Weekly streak (1 week)');
    expect(r.next.counters.streakWeeks).toBe(1);

    const third = run(streak(true), player(ALICE, { counters: counters({ streakWeeks: 2 }) }));
    expect(third.points).toBe(150);
    expect(third.breakdown[0]?.label).toBe('Weekly streak (3 weeks)');
  });

  it('weekly streak never earns the daily-first bonus', () => {
    const p = player(ALICE, { counters: counters({ firstEventClaimed: false }) });
    const r = run(streak(true), p);
    expect(r.points).toBe(50);
    expect(r.next.counters.firstEventClaimed).toBe(false);
  });

  it('weekly streak missed: nothing, and the streak resets', () => {
    const r = run(streak(false), player(ALICE, { counters: counters({ streakWeeks: 4 }) }));
    expect(r.excluded).toBe('streak-missed');
    expect(r.points).toBe(0);
    expect(r.next.counters.streakWeeks).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Cap boundaries
// ---------------------------------------------------------------------------

describe('caps', () => {
  it(`opens: the ${CAPS.opensPerDay}th open of the day scores`, () => {
    const r = run(opened(), player(ALICE, { counters: counters({ opensToday: 4 }) }));
    expect(r.points).toBe(10);
    expect(r.next.counters.opensToday).toBe(5);
  });

  it('opens: the 6th open of the day scores nothing', () => {
    const r = run(opened(), player(ALICE, { counters: counters({ opensToday: 5 }) }));
    expect(r.excluded).toBe('cap-reached');
    expect(r.breakdown[0]).toEqual({
      label: 'Opened PR (daily cap of 5 reached)',
      value: 0,
      kind: 'points',
    });
    expect(r.next.counters.opensToday).toBe(6);
  });

  it('opens: the cap resets on a new UTC day', () => {
    const p = player(ALICE, { counters: counters({ day: '2026-11-09', opensToday: 5 }) });
    expect(run(opened(), p).points).toBe(10 + 20);
  });

  it('decisive reviews: the 2nd per PR per reviewer scores', () => {
    const pr = prState(
      [],
      [tally(CAROL.id, { decisiveReviews: 2 }), tally(BOB.id, { decisiveReviews: 1 })],
    );
    const r = run(review('APPROVED'), player(BOB), pr);
    expect(r.points).toBe(40);
    expect(r.next.reviewerTally).toEqual(tally(BOB.id, { decisiveReviews: 2 }));
  });

  it('decisive reviews: the 3rd per PR per reviewer scores nothing', () => {
    const pr = prState([], [tally(BOB.id, { decisiveReviews: 2 })]);
    const r = run(review('CHANGES_REQUESTED'), player(BOB), pr);
    expect(r.excluded).toBe('cap-reached');
    expect(r.breakdown[0]?.label).toBe('Review: changes requested (cap of 2 per PR reached)');
    expect(r.next.reviewerTally?.decisiveReviews).toBe(3);
  });

  it('comment-only reviews: the 1st per PR per reviewer scores, the 2nd does not', () => {
    expect(run(review('COMMENTED'), player(BOB), prState([], [tally(BOB.id)])).points).toBe(15);
    const capped = run(
      review('COMMENTED'),
      player(BOB),
      prState([], [tally(BOB.id, { commentReviews: 1 })]),
    );
    expect(capped.excluded).toBe('cap-reached');
    expect(capped.breakdown[0]?.label).toBe('Review: comment (cap of 1 per PR reached)');
  });

  it('inline comments: the 10th per PR per reviewer scores, the 11th does not', () => {
    const tenth = run(comment(), player(BOB), prState([], [tally(BOB.id, { inlineComments: 9 })]));
    expect(tenth.points).toBe(5);
    const eleventh = run(
      comment(),
      player(BOB),
      prState([], [tally(BOB.id, { inlineComments: 10 })]),
    );
    expect(eleventh.excluded).toBe('cap-reached');
    expect(eleventh.breakdown[0]?.label).toBe('Inline comment (cap of 10 per PR reached)');
    expect(eleventh.next.reviewerTally?.inlineComments).toBe(11);
  });

  it('a capped event does not claim the daily-first bonus', () => {
    const p = player(BOB, { counters: counters({ firstEventClaimed: false }) });
    const r = run(comment(), p, prState([], [tally(BOB.id, { inlineComments: 10 })]));
    expect(r.points).toBe(0);
    expect(r.next.counters.firstEventClaimed).toBe(false);
  });

  it('weekly streak: 10 consecutive weeks pays 500', () => {
    const r = run(streak(true), player(ALICE, { counters: counters({ streakWeeks: 9 }) }));
    expect(r.points).toBe(500);
    expect(r.next.counters.streakWeeks).toBe(10);
  });

  it('weekly streak: an 11th consecutive week is still capped at 10 × 50', () => {
    const r = run(streak(true), player(ALICE, { counters: counters({ streakWeeks: 10 }) }));
    expect(r.points).toBe(POINTS.weeklyStreakPerWeek * CAPS.streakWeeks);
    expect(r.breakdown[0]?.label).toBe('Weekly streak (10 weeks)');
    expect(r.next.counters.streakWeeks).toBe(11);
  });

  it(`power: exactly ${POWER_CAP} is not reduced`, () => {
    const r = run(
      opened(),
      player(),
      prState(),
      hooks({ charms: { power: [{ label: 'x', value: 7 }] } }),
    );
    expect(r.power).toBe(8);
    expect(r.breakdown.some((b) => b.label.startsWith('Power cap'))).toBe(false);
  });

  it(`power: above ${POWER_CAP} is capped, with a breakdown entry`, () => {
    const h = hooks({
      charms: { power: [{ label: 'Loaded Dice', value: 9 }] },
      pledges: { power: [{ label: 'Defend', value: 1 }] },
    });
    const r = run(opened(), player(), prState(), h);
    expect(r.power).toBe(8);
    expect(r.breakdown.filter((b) => b.kind === 'power')).toEqual([
      { label: 'Base power', value: 1, kind: 'power' },
      { label: 'Loaded Dice', value: 9, kind: 'power' },
      { label: 'Defend', value: 1, kind: 'power' },
      { label: 'Power cap 8', value: -3, kind: 'power' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Solo kill, non-default branch, bots, participation
// ---------------------------------------------------------------------------

describe('solo kill (R4.3)', () => {
  it('halves merge and size when merged by the author with no other human reviews', () => {
    const r = run(merged());
    expect(r.breakdown.slice(0, 3)).toEqual([
      { label: 'Merged PR #7', value: 90, kind: 'points' },
      { label: 'Size (+100 / -20, log-scaled)', value: 71, kind: 'points' },
      { label: 'Solo kill ×0.5', value: -81, kind: 'points' },
    ]);
    expect(r.points).toBe(80);
  });

  it('ignores the author’s own reviews on their PR', () => {
    expect(run(merged(), player(), prState([rec(ALICE.id, 'COMMENTED')])).points).toBe(80);
  });

  it('does not apply when someone else merged', () => {
    expect(run(merged({ by: BOB })).points).toBe(161);
  });

  it('does not apply when another human reviewed, even without approval', () => {
    expect(run(merged(), player(), prState([rec(BOB.id, 'COMMENTED')])).points).toBe(161);
  });
});

describe('non-default base branch (R4.4)', () => {
  it('halves an open', () => {
    const r = run(opened({ baseRefIsDefault: false }));
    expect(r.points).toBe(5);
    expect(r.breakdown[1]).toEqual({ label: 'Non-default branch ×0.5', value: -5, kind: 'points' });
  });

  it('halves all merge points after the solo halving', () => {
    const r = run(merged({ pr: { baseRefIsDefault: false } }));
    expect(r.points).toBe(40); // (90 + 71) → 80 solo → 40
  });

  it('halves reviews, inline comments and verified kills', () => {
    expect(run(review('APPROVED', BOB, { baseRefIsDefault: false }), player(BOB)).points).toBe(20);
    expect(run(comment(BOB, { baseRefIsDefault: false }), player(BOB)).points).toBe(2);
    const kill = run(
      merged({ pr: { baseRefIsDefault: false } }),
      player(BOB),
      prState([rec(BOB.id, 'APPROVED')]),
    );
    expect(kill.points).toBe(12);
  });

  it('does not halve the daily-first bonus', () => {
    const p = player(ALICE, { counters: counters({ firstEventClaimed: false }) });
    expect(run(opened({ baseRefIsDefault: false }), p).points).toBe(5 + 20);
  });

  it('adds no halving entry to an event that scored nothing', () => {
    const pr = prState([], [tally(BOB.id, { inlineComments: 10 })]);
    const r = run(comment(BOB, { baseRefIsDefault: false }), player(BOB), pr);
    expect(r.breakdown.map((b) => b.label)).toEqual(['Inline comment (cap of 10 per PR reached)']);
  });
});

describe('bots (R2.7)', () => {
  it('a bot actor earns nothing', () => {
    const r = run({ ...opened(), actor: BOT }, player(BOT));
    expect(r.excluded).toBe('bot');
    expect(r.breakdown).toEqual([{ label: 'Bot account: no points', value: 0, kind: 'points' }]);
    expect(r.next.reviewerTally).toBeNull();
  });

  it('a human approver still scores a verified kill when a bot merged the PR', () => {
    const r = run(merged({ actor: BOT }), player(BOB), prState([rec(BOB.id, 'APPROVED')]));
    expect(r.points).toBe(25);
  });

  it('the human merger of a bot-authored PR is credited with the merge', () => {
    // normalize() credits Bob (the merger) as the actor of a bot-authored merge.
    const event: PrMergedEvent = {
      ...merged({ actor: BOB, by: BOB }),
      pr: { ...merged().pr, authorId: BOT.id, authorIsBot: true },
    };
    const r = run(event, player(BOB), prState([rec(CAROL.id, 'APPROVED')]));
    expect(r.points).toBe(90 + 71 + 30);
  });
});

describe('participation', () => {
  it('a player who is neither actor nor approver scores nothing', () => {
    const r = run(merged(), player(CAROL), prState([rec(CAROL.id, 'COMMENTED')]));
    expect(r.excluded).toBe('not-a-participant');
  });

  it('only merges pay verified kills', () => {
    const r = run(comment(), player(CAROL), prState([rec(CAROL.id, 'APPROVED')]));
    expect(r.excluded).toBe('not-a-participant');
  });

  it('reviews and inline comments on your own PR score nothing', () => {
    expect(run(review('COMMENTED', ALICE), player(ALICE)).excluded).toBe('own-pr');
    expect(run(comment(ALICE), player(ALICE)).excluded).toBe('own-pr');
  });

  it('installation events are not scored', () => {
    const inst: GameEvent = {
      kind: 'installation',
      action: 'created',
      installationId: 900001,
      accountId: 5000001,
      repoIds: [100001],
    };
    expect(run(inst).excluded).toBe('not-scored');
    const repos: GameEvent = {
      kind: 'installation_repositories',
      action: 'added',
      installationId: 900001,
      accountId: 5000001,
      repoIdsAdded: [100003],
      repoIdsRemoved: [],
    };
    expect(run(repos).excluded).toBe('not-scored');
  });
});

// ---------------------------------------------------------------------------
// Zone and Overclock (R4.6, R9.6)
// ---------------------------------------------------------------------------

describe('zone', () => {
  it('uses the character level at scoring time', () => {
    const r = run(opened(), player(ALICE, { xp: xpAt(23) + 1 }));
    expect(r.level).toBe(23);
    expect(r.zone).toBe(Math.pow(24, 1.6));
    expect(r.breakdown.find((b) => b.kind === 'zone')?.label).toBe('Zone (Level 23, exponent 1.6)');
  });

  it('uses exponent 1.65 once Overclock is owned', () => {
    const p = player(ALICE, { vouchers: [{ id: 'overclock', boughtAt: '2026-11-10T14:59:59Z' }] });
    const r = run(opened(), p);
    expect(r.zoneExponent).toBe(1.65);
    expect(r.zone).toBe(Math.pow(2, 1.65));
  });

  it('keeps 1.6 for events scored before Overclock was bought', () => {
    const p = player(ALICE, {
      vouchers: [
        { id: 'charm-belt', boughtAt: '2026-11-01T00:00:00Z' },
        { id: 'overclock', boughtAt: '2026-11-10T15:00:01Z' },
      ],
    });
    expect(run(opened(), p).zoneExponent).toBe(1.6);
  });
});

// ---------------------------------------------------------------------------
// Hooks (Charms / Pledges / Moguls)
// ---------------------------------------------------------------------------

describe('hooks', () => {
  it('default hooks leave Power at 1', () => {
    expect(NO_HOOKS.charms({} as never)).toEqual({});
    const r = run(opened());
    expect(r.power).toBe(1);
    expect(r.breakdown.filter((b) => b.kind === 'power')).toEqual([
      { label: 'Base power', value: 1, kind: 'power' },
    ]);
  });

  it('adds hook points to the event’s skill and applies a points multiplier', () => {
    const h = hooks({
      pledges: { points: [{ label: 'Strike: 3rd merge', value: 300 }] },
      mogul: { pointsMultiplier: { label: 'The Turtleneck ×3', factor: 3 } },
    });
    const p = player(ALICE, { counters: counters({ firstEventClaimed: false }) });
    const r = run(opened(), p, prState(), h);
    // (10 + 300) × 3 = 930, then +20 daily first (not multiplied)
    expect(r.points).toBe(950);
    expect(r.breakdown.slice(0, 4)).toEqual([
      { label: 'Opened PR #7', value: 10, kind: 'points' },
      { label: 'Strike: 3rd merge', value: 300, kind: 'points' },
      { label: 'The Turtleneck ×3', value: 620, kind: 'points' },
      { label: 'Daily first event', value: 20, kind: 'points' },
    ]);
    expect(r.skillXp.endurance).toBe(Math.floor(20 * ZONE_L1));
  });

  it('a zeroing multiplier leaves only the daily-first share', () => {
    const h = hooks({ mogul: { pointsMultiplier: { label: 'Metaverse', factor: 0 } } });
    const p = player(ALICE, { counters: counters({ firstEventClaimed: false }) });
    const r = run(merged(), p, prState(), h);
    expect(r.points).toBe(20);
    expect(r.skillXp.smithing).toBe(0);
  });

  it('passes the scoring context to every hook', () => {
    const seen = vi.fn((): HookContribution => ({}));
    const h: ScoreHooks = { charms: seen, pledges: seen, mogul: seen };
    const p = player(BOB, { xp: xpAt(5) });
    run(review('APPROVED'), p, prState(), h);
    expect(seen).toHaveBeenCalledTimes(3);
    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({ level: 5, skill: 'vigilance', points: 40, now: NOW, player: p }),
    );
  });

  it('hooks are not consulted for excluded events', () => {
    const seen = vi.fn((): HookContribution => ({}));
    run(opened({ draft: true }), player(), prState(), { charms: seen, pledges: seen, mogul: seen });
    expect(seen).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// design.md §4.5 worked examples
// ---------------------------------------------------------------------------

describe('design §4.5 worked examples', () => {
  it('first merged PR, 120 LoC, solo, level 1 → 242 XP (48% to level 2)', () => {
    // The table omits the daily-first bonus, i.e. it assumes the day's first event
    // (here: opening this PR) already claimed it. As the day's first event it would be
    // floor((80 + 20) × 3.03) = 303.
    const r = run(merged({ additions: 120, deletions: 0 }));
    expect(r.points).toBe(80);
    expect(r.power).toBe(1);
    expect(r.level).toBe(1);
    expect(r.xp).toBe(242);
    expect(r.xp / 500).toBeCloseTo(0.484, 3);

    const firstOfDay = run(
      merged({ additions: 120, deletions: 0 }),
      player(ALICE, { counters: counters({ firstEventClaimed: false }) }),
    );
    expect(firstOfDay.xp).toBe(303);
  });

  const power35 = hooks({
    charms: {
      power: [
        { label: 'Rubber Duck', value: 1.5 },
        { label: 'Night Owl', value: 1.0 },
      ],
    },
  });

  it('merged 300 LoC PR approved by a teammate, level 23, Power 3.5', () => {
    // DISCREPANCY: design.md §4.5 uses Zone 162.6 and shows "132,000". The rule
    // (L+1)^1.6 gives 24^1.6 = 161.56, so XP = floor(232 × 3.5 × 161.5615) = 131,187.
    // The design figure is an approximation (within 0.7%); the rule wins.
    const r = run(
      merged({ additions: 250, deletions: 50 }),
      player(ALICE, { xp: xpAt(23) }),
      prState([rec(BOB.id, 'APPROVED')]),
      power35,
    );
    expect(r.points).toBe(232);
    expect(r.power).toBe(3.5);
    expect(r.level).toBe(23);
    expect(r.xp).toBe(131_187);
    expect(Math.abs(r.xp - 132_000) / 132_000).toBeLessThan(0.01);
  });

  it('approve a PR, level 23, Power 3.5', () => {
    // DISCREPANCY: design shows 22,760 (= 40 × 3.5 × 162.57). The rule gives
    // floor(40 × 3.5 × 161.5615) = 22,618 (0.6% lower).
    const r = run(review('APPROVED'), player(BOB, { xp: xpAt(23) }), prState(), power35);
    expect(r.points).toBe(40);
    expect(r.xp).toBe(22_618);
    expect(Math.abs(r.xp - 22_760) / 22_760).toBeLessThan(0.01);
  });

  it('approve + 6 inline comments, level 60, Power 5', () => {
    // DISCREPANCY: design shows 70 × 5 × 721 = 252,000. Zone(60) = 61^1.6 = 718.667.
    // Approval and comments are separate webhook events, each floored on its own:
    // 143,733 + 6 × 17,966 = 251,529 (vs 251,533 if the 70 points were one event).
    const power5 = hooks({ charms: { power: [{ label: 'Charms', value: 4 }] } });
    const p = player(BOB, { xp: xpAt(60) });
    const approval = run(review('APPROVED'), p, prState(), power5);
    let total = approval.xp;
    let tallyNow = approval.next.reviewerTally;
    for (let i = 0; i < 6; i++) {
      const c = run(comment(), p, prState([], tallyNow ? [tallyNow] : []), power5);
      expect(c.points).toBe(5);
      total += c.xp;
      tallyNow = c.next.reviewerTally;
    }
    expect(approval.xp).toBe(143_733);
    expect(total).toBe(251_529);
    expect(Math.floor(70 * 5 * zoneFor(60))).toBe(251_533);
    expect(Math.abs(total - 252_000) / 252_000).toBeLessThan(0.01);
    // "next level needs 11M"
    expect(xpAt(61) - xpAt(60)).toBe(11_009_646);
  });
});
