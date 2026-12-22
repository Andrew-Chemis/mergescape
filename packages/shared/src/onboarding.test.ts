import { describe, expect, it } from 'vitest';
import { DAY_MS } from './calendar';
import { FLAT_TARGET_XP, MIN_HISTORY_WEEKS } from './constants';
import { actTargets } from './run';
import { charmsOfRarity } from './charms';
import { evaluateFeats, recordWorldEvent } from './feats';
import { onboardingCharm } from './onboarding';
import { score, zoneFor } from './score';
import { AUTHOR_ID, mergedEvent, mergedFacts, NOW, prStateFor } from './test-builders';
import { MOGUL_IDS, selectMogul } from './moguls';
import { createPlayerState } from './state';
import { modestWeek, NEW_PLAYER_ID, powerWeek, simulateWeek, WEEK_ONE } from './test-weeks';
import type { WeekOutcome } from './test-weeks';
import type { MogulId } from './types';

/**
 * Onboarding tuning (game-design.md sections 2 and 10, task 24). Fixture weeks run through the real run
 * rules: `startRun`, `score`, `applyScoreResult`, `addWeeklyScore` and `clearAct`. The point is that the
 * numbers in game-design.md are not hopes: a modest first week really does clear all three acts, whichever
 * Mogul a new character can draw. The second week is harder, because the targets then follow the first
 * week's work at the higher Zone; which Mogul still lets the Boss fall is recorded here as it stands.
 *
 * The weeks are deliberately plain: no Charms, no Pledges played, no gear, no expedition. A new player
 * has at least the free Common Charm, so every figure here is a floor.
 */

const WEEK_TWO = WEEK_ONE + 7 * DAY_MS;
const acts = (outcome: WeekOutcome) => outcome.clears.map((clear) => clear.act);

/** Every Mogul a new character can meet first: the Founder is never the first one. */
const FIRST_MOGULS = MOGUL_IDS.filter((id) => id !== 'founder');

/** Week one under `mogul`, then the same week again under each other Mogul (no repeats in a bag). */
function secondWeeks(mogul: MogulId, events: typeof modestWeek) {
  const first = simulateWeek({
    weekStart: WEEK_ONE,
    workHistory: [],
    events: events(WEEK_ONE),
    mogul,
  });
  return MOGUL_IDS.filter((id) => id !== mogul).map((next) => ({
    first,
    next,
    second: simulateWeek({
      player: first.player,
      weekStart: WEEK_TWO,
      workHistory: [first.weeklyWork],
      events: events(WEEK_TWO),
      mogul: next,
    }),
  }));
}

/** The week-2 Moguls whose Boss act is not cleared by the same week of work. */
const survivors = (mogul: MogulId, events: typeof modestWeek) =>
  secondWeeks(mogul, events)
    .filter(({ second }) => !acts(second).includes('boss'))
    .map(({ next }) => next);

describe('the fixture weeks', () => {
  it('a modest first week is 3 merges with approvals and 5 reviews, Monday to Friday', () => {
    const events = modestWeek();
    const merges = events.filter((entry) => entry.event.kind === 'pr_merged');
    const reviews = events.filter((entry) => entry.event.kind === 'review_submitted');
    expect(merges).toHaveLength(3);
    expect(reviews).toHaveLength(5);
    expect(events).toHaveLength(8);
    for (const merge of merges) {
      expect(merge.pr.reviews.some((review) => review.state === 'APPROVED')).toBe(true);
    }
    const days = events.map((entry) => Math.floor((entry.at - WEEK_ONE) / DAY_MS));
    expect(Math.min(...days)).toBe(0);
    expect(Math.max(...days)).toBe(4);
  });

  it('a new player has no history, so the targets are the flat 800 / 1,300 / 1,800', () => {
    const week = simulateWeek({ weekStart: WEEK_ONE, workHistory: [], events: [] });
    expect(FLAT_TARGET_XP).toBe(2000);
    expect(week.run.targets).toEqual({ scout: 800, raid: 1300, boss: 1800 });
    expect(week.clears).toEqual([]);
    expect(week.actAtEnd).toBe('scout');
  });

  it('a new character never draws the Founder first', () => {
    for (let seed = 0; seed < 500; seed += 1) {
      expect(selectMogul([], seed).mogul).not.toBe('founder');
    }
  });
});

describe('a modest first week (3 approved merges, 5 reviews)', () => {
  it.each(FIRST_MOGULS)(
    'clears all three acts and earns the first Renown, with %s as the Mogul',
    (mogul) => {
      const week = simulateWeek({
        weekStart: WEEK_ONE,
        workHistory: [],
        events: modestWeek(),
        mogul,
      });
      expect(acts(week)).toEqual(['scout', 'raid', 'boss']);
      // Monday is 0: the Scout falls on Tuesday, the Raid on Wednesday and the Boss on Thursday.
      expect(week.clears.map((clear) => clear.day)).toEqual([1, 2, 3]);
      expect(week.player.renown).toBe(1);
      expect(week.actAtEnd).toBeNull();
    },
  );

  it('would not beat the Founder, who halves points all week: the reason he never comes first', () => {
    const week = simulateWeek({
      weekStart: WEEK_ONE,
      workHistory: [],
      events: modestWeek(),
      mogul: 'founder',
    });
    expect(acts(week)).toEqual(['scout', 'raid']);
    expect(week.actAtEnd).toBe('boss');
    expect(week.weeklyXp).toBeLessThan(week.run.targets.boss);
    expect(week.player.renown).toBe(0);
  });

  it('sets week-two targets from week one: its work at the new Zone, never under the flat 2,000', () => {
    const first = simulateWeek({
      weekStart: WEEK_ONE,
      workHistory: [],
      events: modestWeek(),
      mogul: 'turtleneck',
    });
    const zone = zoneFor(first.level, first.player.zoneExponent);
    const second = simulateWeek({
      player: first.player,
      weekStart: WEEK_TWO,
      workHistory: [first.weeklyWork],
      events: [],
    });
    expect(second.run.targets).toEqual(actTargets([first.weeklyWork], zone));
    expect(second.run.targets.boss).toBe(Math.round(0.9 * first.weeklyWork * zone));
    expect(second.run.targets.boss).toBeGreaterThan(1800);
  });

  it('always clears the Scout in week two', () => {
    for (const mogul of FIRST_MOGULS) {
      for (const { next, second } of secondWeeks(mogul, modestWeek)) {
        expect(acts(second)[0], `${mogul} then ${next}`).toBe('scout');
      }
    }
  });

  it('does not always clear the Boss in week two: these Moguls survive the same week of work', () => {
    expect(Object.fromEntries(FIRST_MOGULS.map((id) => [id, survivors(id, modestWeek)]))).toEqual({
      'rocket-man': ['founder'],
      'leather-jacket': ['founder'],
      turtleneck: ['founder'],
      hoodie: ['rocket-man', 'turtleneck', 'founder', 'two-pizza-boss'],
      'two-pizza-boss': ['founder'],
    });
  });

  it('is never held back by the 2x-last-week cap, even after the lightest week', () => {
    const quiet = simulateWeek({
      weekStart: WEEK_ONE,
      workHistory: [],
      events: modestWeek().slice(0, 2),
      mogul: 'founder',
    });
    expect(quiet.actAtEnd).not.toBeNull();
    const second = simulateWeek({
      player: quiet.player,
      weekStart: WEEK_TWO,
      workHistory: [quiet.weeklyWork],
      events: modestWeek(WEEK_TWO),
      mogul: 'turtleneck',
    });
    // The cap makes the targets easier (never harder than twice what the player actually did).
    expect(second.run.targets.boss).toBeLessThanOrEqual(1800);
    expect(acts(second)).toContain('boss');
  });
});

describe("a power user's first two weeks", () => {
  const first = (mogul: MogulId) =>
    simulateWeek({ weekStart: WEEK_ONE, workHistory: [], events: powerWeek(), mogul });

  it('clears all three acts in week one, under any Mogul', () => {
    for (const mogul of MOGUL_IDS) {
      expect(acts(first(mogul)), mogul).toEqual(['scout', 'raid', 'boss']);
      expect(first(mogul).player.renown, mogul).toBe(1);
    }
  });

  it('can be held off the Boss in week two by the Mogul drawn then', () => {
    expect(Object.fromEntries(FIRST_MOGULS.map((id) => [id, survivors(id, powerWeek)]))).toEqual({
      'rocket-man': ['founder'],
      'leather-jacket': ['rocket-man', 'turtleneck', 'founder'],
      turtleneck: ['founder'],
      hoodie: ['rocket-man', 'turtleneck', 'founder', 'two-pizza-boss'],
      'two-pizza-boss': ['founder'],
    });
  });

  it('gets week-two targets that follow its own work, far above the flat ones', () => {
    expect(MIN_HISTORY_WEEKS).toBe(3);
    const week1 = first('hoodie');
    const week2 = simulateWeek({
      player: week1.player,
      weekStart: WEEK_TWO,
      workHistory: [week1.weeklyWork],
      events: powerWeek(WEEK_TWO),
    });
    expect(week2.run.targets).toEqual(
      actTargets([week1.weeklyWork], zoneFor(week1.level, week1.player.zoneExponent)),
    );
    expect(week2.run.targets.boss).toBeGreaterThan(10 * 1800);
    expect(week2.level).toBeGreaterThan(week1.level);
  });

  it('starts from a level-1 character: the fixture really is a new player', () => {
    expect(createPlayerState(NEW_PLAYER_ID).xp).toBe(0);
    expect(first('rocket-man').level).toBeGreaterThan(1);
  });
});

describe('the onboarding Charm', () => {
  const event = mergedEvent(mergedFacts());
  const pr = prStateFor(mergedFacts());
  const fresh = createPlayerState(AUTHOR_ID);
  const result = score(event, fresh, pr, NOW);

  it('is a Common, fixed by the player id, and every Common can be drawn', () => {
    const gift = onboardingCharm(fresh, event, result);
    expect(gift?.rarity).toBe('common');
    expect(onboardingCharm(fresh, event, result)).toEqual(gift);
    const drawn = new Set(
      Array.from(
        { length: 60 },
        (_, id) => onboardingCharm(createPlayerState(id), event, result)?.id,
      ),
    );
    expect([...drawn].sort()).toEqual(
      charmsOfRarity('common')
        .map((charm) => charm.id)
        .sort(),
    );
  });

  it('is not granted again once a live event has counted', () => {
    const { counters } = evaluateFeats(fresh, event, pr, result, NOW);
    expect(onboardingCharm({ ...fresh, featCounters: counters }, event, result)).toBeNull();
    const killed = { ...fresh, featCounters: { ...counters, activeWeeks: 0, verifiedKills: 1 } };
    expect(onboardingCharm(killed, event, result)).toBeNull();
  });

  it('is not spent by an expedition, a backfilled, skipped or Riposte event', () => {
    const { counters } = recordWorldEvent(
      fresh,
      { kind: 'expedition_collected', region: 'koko-woods', loot: [] },
      NOW,
    );
    expect(onboardingCharm({ ...fresh, featCounters: counters }, event, result)).not.toBeNull();
    expect(onboardingCharm(fresh, { ...event, backfill: true }, result)).toBeNull();
    expect(onboardingCharm(fresh, event, { ...result, skip: 'own_pr' })).toBeNull();
    expect(
      onboardingCharm(fresh, { ...event, kind: 'riposte_credit' } as never, result),
    ).toBeNull();
  });
});
