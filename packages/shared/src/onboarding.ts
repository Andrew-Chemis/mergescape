import { charmsOfRarity, makeCharm } from './charms';
import { ONBOARDING } from './constants';
import { featCountersOf } from './feats';
import { deriveSeed, mulberry32 } from './rng';
import type { Charm, PlayerState, PullRequestEvent, ScoreResult } from './types';

/**
 * The free Charm a character's first scored event grants (design.md 8.3), or null for every other event.
 * `player` is the state BEFORE the event, so the Charm never adds Power to the event that brings it.
 *
 * "First" is read from the Feat counters: every live scored event raises `activeWeeks` (or, for a verified
 * kill, `verifiedKills`), and nothing else does: not a backfilled or skipped event, the weekly streak or an
 * expedition sent or collected by hand. A Riposte credit raises neither, so it never grants (it takes a
 * Legendary Charm to score one, which no new character holds).
 *
 * The pick is uniform over the Commons and fixed by the player's id.
 */
export function onboardingCharm(
  player: PlayerState,
  event: PullRequestEvent,
  result: ScoreResult,
): Charm | null {
  const { activeWeeks, verifiedKills } = featCountersOf(player);
  if (
    result.skip !== null ||
    event.backfill === true ||
    event.kind === 'riposte_credit' ||
    activeWeeks > 0 ||
    verifiedKills > 0
  ) {
    return null;
  }
  const commons = charmsOfRarity(ONBOARDING.charmRarity);
  const random = mulberry32(deriveSeed(player.id, 'onboarding-charm'));
  return makeCharm(commons[Math.floor(random() * commons.length)] as (typeof commons)[number]);
}
