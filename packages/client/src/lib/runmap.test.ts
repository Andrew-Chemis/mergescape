import { describe, expect, it } from 'vitest';
import { weekKeyStartMs } from '@mergescape/shared';
import { fixtureLogEntries, fixtureWeek } from './fixtures/state';
import { daysLeft, isElite, weekKills, weekNumber } from './runmap';
import type { LogEntry } from './types';

const DAY = 24 * 3_600_000;
const NOW = Date.UTC(2026, 10, 11, 14, 5, 0);

describe('weekKeyStartMs and weekNumber', () => {
  it('finds Monday 00:00 UTC of an ISO week, for both spellings of the key', () => {
    expect(weekKeyStartMs('2026-46')).toBe(Date.UTC(2026, 10, 9));
    expect(weekKeyStartMs('2026-W46')).toBe(Date.UTC(2026, 10, 9));
    // Year edges: week 1 of 2026 starts on Monday 29 December 2025; 2026 has 53 weeks.
    expect(weekKeyStartMs('2026-01')).toBe(Date.UTC(2025, 11, 29));
    expect(weekKeyStartMs('2026-53')).toBe(Date.UTC(2026, 11, 28));
    expect(weekKeyStartMs('2027-01')).toBe(Date.UTC(2027, 0, 4));
  });

  it('agrees with the week key the fixture derives from a date', () => {
    expect(new Date(weekKeyStartMs('2026-46') as number).getUTCDay()).toBe(1);
  });

  it('rejects keys that are not weeks', () => {
    for (const bad of ['', 'nope', '2026-00', '2026-54', '2026', '26-46']) {
      expect(weekKeyStartMs(bad)).toBeNull();
      expect(weekNumber(bad)).toBeNull();
    }
    expect(weekNumber('2026-W07')).toBe(7);
    expect(weekNumber('2026-46')).toBe(46);
  });
});

describe('daysLeft', () => {
  const start = Date.UTC(2026, 10, 9);
  it('counts whole days left, today included', () => {
    expect(daysLeft('2026-46', start)).toBe(7);
    expect(daysLeft('2026-46', start + 3_600_000)).toBe(7);
    expect(daysLeft('2026-46', NOW)).toBe(5);
    expect(daysLeft('2026-46', start + 6 * DAY + 23 * 3_600_000)).toBe(1);
    expect(daysLeft('2026-46', start + 7 * DAY)).toBe(0);
    expect(daysLeft('2026-46', start + 9 * DAY)).toBe(0);
  });

  it('is null for a key that is not a week', () => {
    expect(daysLeft('nope', NOW)).toBeNull();
  });
});

describe('weekKills', () => {
  const entries = fixtureLogEntries(NOW);
  const targets = fixtureWeek(NOW).targets;

  it('groups this week by act and monster, oldest first, with elites alone', () => {
    const { nodes, mogulKills, total } = weekKills(entries, '2026-46', 'rocket-man', targets, 0);
    expect(nodes.scout.map((n) => [n.monster, n.count, n.elite])).toEqual([
      ['scope-creep', 1, true],
      ['merge-goblin', 3, false],
      ['rebase-hydra', 1, true],
      ['legacy-golem', 1, false],
      // The merge that clears the Scout target still belongs to the Scout act.
      ['flaky-test-wraith', 1, false],
    ]);
    expect(nodes.raid.map((n) => [n.monster, n.count])).toEqual([
      ['nitpick-imp', 2],
      ['merge-goblin', 1],
    ]);
    expect(nodes.boss).toEqual([]);
    expect(mogulKills).toBe(0);
    // Ten scored kills this week; the weekly streak row and last week's rows are not counted.
    expect(total).toBe(10);
  });

  it('puts two elites of one kind on two nodes, and gives every node a unique key', () => {
    const hydra = entries.find((e) => e.monster === 'rebase-hydra') as LogEntry;
    const twin: LogEntry = { ...hydra, id: `${hydra.at}#twin` };
    const { nodes } = weekKills([...entries, twin], '2026-46', null, targets, 0);
    expect(nodes.scout.filter((n) => n.monster === 'rebase-hydra')).toHaveLength(2);
    const keys = Object.values(nodes)
      .flat()
      .map((n) => n.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("counts kills on this week's Mogul instead of drawing them", () => {
    const goblin = entries[0] as LogEntry;
    const at = new Date(Date.UTC(2026, 10, 14, 10, 0)).toISOString();
    const onMogul: LogEntry = { ...goblin, id: `${at}#m`, at, monster: 'rocket-man' };
    const onOther: LogEntry = { ...goblin, id: `${at}#o`, at, monster: 'hoodie' };
    const result = weekKills([onMogul, onMogul, onOther], '2026-46', 'rocket-man', targets, 0);
    expect(result.mogulKills).toBe(2);
    expect(result.nodes.boss).toEqual([]);
    expect(result.total).toBe(3);
  });

  it('ignores rows outside the week, rows with no monster, and a bad week key', () => {
    expect(weekKills(entries, '2026-47', null, targets, 0).total).toBe(0);
    expect(weekKills(entries, 'nope', null, targets, 0)).toEqual({
      nodes: { scout: [], raid: [], boss: [] },
      mogulKills: 0,
      total: 0,
    });
  });
});

describe('weekKills: lanes follow the acts, not the calendar', () => {
  const targets = { scout: 100, raid: 250, boss: 400 };
  const template = fixtureLogEntries(NOW)[0] as LogEntry;
  /** A row `minutes` after Monday 00:00 of week 46. */
  const row = (
    minutes: number,
    xp: number,
    monster: LogEntry['monster'],
    kind: LogEntry['kind'] = 'pr_merged',
  ): LogEntry => {
    const at = new Date(Date.UTC(2026, 10, 9) + minutes * 60_000).toISOString();
    return { ...template, id: `${at}#${minutes}`, at, xp, monster, kind };
  };
  const lanes = (rows: LogEntry[], weeklyXp = 0) => {
    const { nodes } = weekKills(rows, '2026-46', null, targets, weeklyXp);
    return {
      scout: nodes.scout.map((n) => n.monster),
      raid: nodes.raid.map((n) => n.monster),
      boss: nodes.boss.map((n) => n.monster),
    };
  };

  it('puts each kill in the act that was current when it was scored', () => {
    // All on Monday: the act comes from the running total.
    expect(
      lanes([
        row(1, 99, 'merge-goblin'),
        row(2, 1, 'nitpick-imp'),
        row(3, 150, 'legacy-golem'),
        row(4, 500, 'flaky-test-wraith'),
        row(5, 10, 'scope-creep'),
      ]),
    ).toEqual({
      scout: ['merge-goblin', 'nitpick-imp'],
      raid: ['legacy-golem'],
      // Past the Boss target too, rows stay in the Boss lane.
      boss: ['flaky-test-wraith', 'scope-creep'],
    });
  });

  it('advances by at most one act per row, and reads rows oldest first', () => {
    expect(
      lanes([row(3, 1, 'legacy-golem'), row(2, 1, 'nitpick-imp'), row(1, 1_000, 'merge-goblin')]),
    ).toEqual({ scout: ['merge-goblin'], raid: ['nitpick-imp'], boss: ['legacy-golem'] });
  });

  it('keeps a quiet week in the Scout lane, whatever the day', () => {
    // Saturday: no calendar window sends this to the Boss.
    expect(lanes([row(5 * 24 * 60, 10, 'merge-goblin')])).toEqual({
      scout: ['merge-goblin'],
      raid: [],
      boss: [],
    });
  });

  it('starts from the XP earned before the oldest loaded row', () => {
    const newest = [row(10, 40, 'merge-goblin'), row(11, 30, 'nitpick-imp')];
    // 230 XP came before these rows: the Raid is current, and the first of them clears it.
    expect(lanes(newest, 300)).toEqual({
      scout: [],
      raid: ['merge-goblin'],
      boss: ['nitpick-imp'],
    });
    // The Boss was already beaten before them.
    expect(lanes(newest, 1_000)).toEqual({
      scout: [],
      raid: [],
      boss: ['merge-goblin', 'nitpick-imp'],
    });
    // Every row loaded, or a log fresher than the week's total: the walk starts at the Scout.
    for (const weeklyXp of [70, 40]) {
      expect(lanes(newest, weeklyXp).scout).toEqual(['merge-goblin', 'nitpick-imp']);
    }
  });

  it("does not count the weekly streak's XP towards a target", () => {
    expect(lanes([row(1, 1_000, null, 'weekly_streak'), row(2, 10, 'merge-goblin')])).toEqual({
      scout: ['merge-goblin'],
      raid: [],
      boss: [],
    });
  });
});

describe('elites', () => {
  it('names the four elites', () => {
    expect(
      (['rebase-hydra', 'scope-creep', 'release-dragon', 'silent-monolith'] as const).every(
        isElite,
      ),
    ).toBe(true);
    expect(isElite('merge-goblin')).toBe(false);
    expect(isElite('rocket-man')).toBe(false);
  });
});
