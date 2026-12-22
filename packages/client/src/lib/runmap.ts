/**
 * What the Run Map draws that is not just the `WeekSummary`: where a week starts, how many days are
 * left, and the kills of this week grouped into map nodes. Pure functions over the Combat Log rows the
 * session already holds.
 *
 * A kill belongs to the act the run was on when it was scored. Rows do not store the act, so it is worked
 * out again from the rows themselves and the run's targets, by the same rule that clears an act.
 */
import { ACT_IDS, actAfter, DAY_MS, isMogulId, WEEK_MS, weekKeyStartMs } from '@mergescape/shared';
import type { ActId, MogulId, MonsterId } from '@mergescape/shared';
import { isScored } from './format';
import type { LogEntry } from './types';

/** The four elites of the Bestiary (design.md 7.1); the Moguls are bosses. */
export const ELITES: ReadonlySet<MonsterId> = new Set<MonsterId>([
  'rebase-hydra',
  'scope-creep',
  'release-dragon',
  'silent-monolith',
]);

export function isElite(id: MonsterId): boolean {
  return ELITES.has(id);
}

/** The ISO week number, for "Week 46". */
export function weekNumber(weekKey: string): number | null {
  // A key `weekKeyStartMs` accepts always ends in its two-digit week.
  return weekKeyStartMs(weekKey) === null ? null : Number(weekKey.slice(-2));
}

/** Whole days left in the week, counting today: 7 on Monday morning, 1 on Sunday, 0 once it has ended. */
export function daysLeft(weekKey: string, now: number): number | null {
  const start = weekKeyStartMs(weekKey);
  if (start === null) {
    return null;
  }
  const remaining = start + WEEK_MS - now;
  return remaining <= 0 ? 0 : Math.min(7, Math.ceil(remaining / DAY_MS));
}

/** One stop on the map: a monster met in an act, with how many times (elites stand alone). */
export interface MapNode {
  key: string;
  act: ActId;
  monster: MonsterId;
  count: number;
  elite: boolean;
}

export interface WeekKills {
  nodes: Record<ActId, MapNode[]>;
  /** Kills this week of the week's Mogul (merges in the Boss act send the Mogul as the monster). */
  mogulKills: number;
  /** Scored kills this week that the map counted. */
  total: number;
}

/**
 * Group this week's Combat Log rows into map nodes: oldest first, one node per monster per act, and one
 * per elite. Rows with no monster (the weekly streak) and rows outside the week are left out; the Mogul's
 * own kills are counted, not drawn, because the Boss node stands for them.
 *
 * The act is the one current when the row was scored: walking the week oldest first, a row belongs to the
 * current act, then its XP is added and `actAfter` says whether the act cleared. The weekly streak's XP does
 * not count towards a week. Rows after the Boss is beaten stay in the Boss act.
 *
 * `entries` may lack the oldest rows of the week (the log loads a page at a time). What `weeklyXp` holds
 * beyond the loaded rows was earned before them, so the walk starts from there.
 */
export function weekKills(
  entries: readonly LogEntry[],
  weekKey: string,
  mogul: MogulId | null,
  targets: Readonly<Record<ActId, number>>,
  weeklyXp: number,
): WeekKills {
  const nodes: Record<ActId, MapNode[]> = { scout: [], raid: [], boss: [] };
  const start = weekKeyStartMs(weekKey);
  let mogulKills = 0;
  let total = 0;
  if (start === null) {
    return { nodes, mogulKills, total };
  }
  const end = start + WEEK_MS;
  const inWeek = entries
    .filter((entry) => {
      const at = Date.parse(entry.at);
      // A zero-XP row only explains a silence: it is no kill and no part of the week's work.
      return entry.kind !== 'weekly_streak' && isScored(entry) && at >= start && at < end;
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const loadedXp = inWeek.reduce((sum, entry) => sum + entry.xp, 0);
  let runningXp = Math.max(0, weeklyXp - loadedXp);
  let current: ActId | null = 'scout';
  for (let i = 0; i < ACT_IDS.length; i += 1) {
    current = actAfter(current, runningXp, targets);
  }
  for (const entry of inWeek) {
    const act: ActId = current ?? 'boss';
    runningXp += entry.xp;
    current = actAfter(current, runningXp, targets);
    const monster = entry.monster;
    if (monster === null) {
      continue;
    }
    total += 1;
    if (isMogulId(monster)) {
      if (monster === mogul) {
        mogulKills += 1;
      }
      continue;
    }
    const elite = isElite(monster);
    const key = elite ? `${act}:${monster}:${entry.id}` : `${act}:${monster}`;
    const existing = elite ? undefined : nodes[act].find((node) => node.key === key);
    if (existing) {
      existing.count += 1;
    } else {
      nodes[act].push({ key, act, monster, count: 1, elite });
    }
  }
  return { nodes, mogulKills, total };
}
