/**
 * Webhook processing (tasks.md 7): from normalised `GameEvent`s to DynamoDB writes.
 *
 * A delivery is handled in three phases so that unlinked activity costs reads, never writes
 * (Requirement 2.5, research.md section 6):
 *
 *   1. PLAN     reads only. Resolve each actor to a linked, installation-accessible player and decide
 *               whether the event matters to anyone. Count drops.
 *   2. CLAIM    one conditional write on `DELIVERY#<id>` that holds the delivery for a lease; a duplicate
 *               (finished, or held by an attempt that is still alive) stops here (Requirement 1.5). The
 *               signed body is claimed the same way (`DELIVERY#body-<sha256>`), because the delivery id is
 *               not covered by the signature: a captured body replayed under a fresh GUID stops here too.
 *   3. EXECUTE  write the shared `PR#` records, then score and credit each player.
 *   4. FINISH   mark the delivery `done`.
 *
 * Failure handling. Every step of a delivery can be run again, so a failed delivery is simply released (its
 * lease is ended at once, or runs out on its own after `DELIVERY_LEASE_MS` when the Lambda was killed
 * before it could) and GitHub's "Redeliver" completes it:
 *
 *   - the review records and Combat Log rows are keyed by delivery id and so are idempotent; the push and
 *     review round counters are added once per delivery (the delivery id is recorded on the PR item with the
 *     add), and so are a review and an inline comment under their caps (the delivery id joins one of the
 *     lists on the reviewer's record, which keeps its rank);
 *   - a profile credit is not idempotent by itself, so each one is committed together with a marker on the
 *     profile (`credited`, a short hash of each of the last credit ids), in the same version-guarded
 *     write. A credit whose marker is on the profile is never scored again;
 *   - what the steps after the commit need (the week's XP, the Combat Log row) is written to the delivery's
 *     ledger BEFORE the commit. A later attempt that finds the marker finishes those steps from the ledger:
 *     the Combat Log row is put again (same key), the week is credited once (the credit id is recorded on
 *     the week with the XP), and an Act clear pays its payout once (recorded on the profile) before the act
 *     is claimed, so a crash anywhere in between leaves nothing lost and nothing paid twice.
 *
 * Limits: the profile keeps the markers of the last `MAX_CREDITED` credits, so the redelivery of a delivery
 * that died after its commit is scored again if more than that many other credits reached the same player in
 * between (two of the largest bursts, one review with 30 inline comments, or days of ordinary play).
 * An Act clear whose claim fails after its payout is claimed by the next event that reaches the target.
 *
 * Not resumed: the `FEAT#` and `EXPEDITION#` records of the credit (the profile already holds the Feats
 * and the trip, the items are an audit trail), and the Feats a Boss clear unlocks, which a later event
 * re-checks.
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  addSupplies,
  applyScoreResult,
  CAPS,
  clearAct,
  createPlayerState,
  emptySkillXp,
  emptySupplies,
  evaluateFeats,
  grantCharm,
  levelFor,
  lifetimeMerges,
  ONBOARDING,
  onboardingCharm,
  riposteCreditEvents,
  score,
  sendExpedition,
  verifiedKillEvents,
} from '@mergescape/shared';
import type {
  EventActor,
  ExpeditionState,
  FeatUnlock,
  GameEvent,
  InstallationEvent,
  InstallationRepositoriesEvent,
  PlayerState,
  PRState,
  PullRequestEvent,
  ReviewSubmittedEvent,
  RiposteCreditEvent,
  ScoreResult,
  VerifiedKillEvent,
} from '@mergescape/shared';
import { CLAIM_LISTS, prRefreshDue, VersionConflictError } from './db';
import type {
  ClaimList,
  Db,
  DeliveryClaim,
  DeliveryCredit,
  EventRow,
  InstallationItem,
  PRBundle,
  ProfileItem,
  ProfilePatch,
  ScoreWrite,
} from './db';
import type { ZeroReason } from './api-types';
import { applyFeats, settleWorld, writeFeats } from './feat-flow';
import type { Logger } from './log';
import type { MetricName, Metrics } from './metrics';
import {
  RETRY,
  SCORING_BUDGET,
  versionedWrite,
  waitAllowance,
  withVersionRetry,
} from './optimistic';
import type { RetryClock } from './optimistic';
import { buildPRState } from './pr-state';
import { actClearName, depthPatch, scorerStateOf, toPlayerState } from './player';
import { loadCurrent } from './runs';
import type { RunContext } from './runs';
import { randomSeed } from './seed';

/** Markers kept on a profile as proof that a credit was committed: more than one burst can push out. */
const MAX_CREDITED = 64;

/** The marker of one credit: 60 bits of its hash, since every write of the profile pays for the whole list. */
const creditMarker = (creditId: string): string =>
  createHash('sha256').update(creditId).digest('base64url').slice(0, 10);

/**
 * All the deliberate waiting one delivery may do: between optimistic-lock tries, across every player it
 * credits and the loops inside each credit, and for a review's inline comments (`REVIEW_SETTLE_MS`). It
 * leaves 4 s of the ingest Lambda's 10 s for the work itself; the SDK's own waits between retries of a
 * throttled call are not counted in it.
 */
export const MAX_DELIVERY_WAIT_MS = 6_000;

/** How long a review just submitted waits for its inline comments before it is scored (`withSettledInline`). */
export const REVIEW_SETTLE_MS = 2_000;

/** A review submitted further than this from now (a redelivery, or history) is not live and does not wait. */
const LIVE_REVIEW_MS = 60_000;

export interface IngestContext {
  db: Db;
  metrics: Metrics;
  log: Logger;
  /** Epoch milliseconds. */
  now: () => number;
  /** A fresh random uint32 for a run started lazily by a player's first event of a week. */
  newSeed?: () => number;
  /** The seed of the onboarding expedition (a random uint32 in production; tests pin it). */
  rollSeed?: () => number;
  /** How long a live review waits for its inline comments; `REVIEW_SETTLE_MS` unless a test says so. */
  reviewSettleMs?: number;
}

export type ProcessOutcome = 'processed' | 'duplicate' | 'dropped';

/** The context of one delivery being executed: the handler's, and the waiting it has left to spend. */
interface Execution extends IngestContext {
  waits: RetryClock;
}

/** Event kinds that can earn points; the others only maintain PR counters. */
const SCORING_KINDS: ReadonlySet<GameEvent['kind']> = new Set<GameEvent['kind']>([
  'pr_opened',
  'pr_merged',
  'review_submitted',
  'review_comment_created',
]);

const EMPTY_BUNDLE: PRBundle = { meta: null, reviews: [], inline: [], childKeys: [] };

/** Used when a review payload carries no usable `submitted_at`; keeps the record key deterministic. */
const UNKNOWN_REVIEW_TIME = '1970-01-01T00:00:00Z';
const REVIEW_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

// ---------------------------------------------------------------------------------------------
// Phase 1: planning (reads only)
// ---------------------------------------------------------------------------------------------

/**
 * A drop for want of access carries the player it was dropped for (`denied`): their installation list does
 * not have the installation, so the event leaves a Combat Log row saying so (Requirement 2.6).
 */
type Resolved = { profile: ProfileItem } | { drop: MetricName; denied?: ProfileItem };

/** Memoised lookups for one delivery. */
class Resolver {
  private readonly profiles = new Map<number, Promise<ProfileItem | null>>();
  private readonly installations = new Map<number, Promise<InstallationItem | null>>();

  constructor(
    private readonly db: Db,
    private readonly now: number,
  ) {}

  private profile(id: number): Promise<ProfileItem | null> {
    let found = this.profiles.get(id);
    if (!found) {
      found = this.db.getProfile(id);
      this.profiles.set(id, found);
    }
    return found;
  }

  /** A profile by id, or null; memoised for the delivery. */
  lookup(id: number): Promise<ProfileItem | null> {
    return this.profile(id);
  }

  private installation(id: number): Promise<InstallationItem | null> {
    let found = this.installations.get(id);
    if (!found) {
      found = this.db.getInstallation(id, this.now);
      this.installations.set(id, found);
    }
    return found;
  }

  /**
   * Requirement 2.5 to 2.7: a bot earns nothing; an actor with no profile is unlinked; a player may only
   * be credited for an installation they can see. The profile's list (from `GET /user/installations`) is
   * authoritative, with one extra rule: an installation on the player's own account is theirs before they
   * next sign in. A deleted or suspended installation is never accessible.
   */
  async resolve(actor: EventActor, installationId: number | null): Promise<Resolved> {
    if (actor.isBot) {
      return { drop: 'dropped_bot' };
    }
    const profile = await this.profile(actor.id);
    if (!profile) {
      return { drop: 'dropped_unlinked' };
    }
    if (installationId === null) {
      return { drop: 'dropped_installation' };
    }
    const installation = await this.installation(installationId);
    if (installation?.deleted || installation?.suspended) {
      return { drop: 'dropped_installation' };
    }
    const listed = profile.installations.includes(installationId);
    const ownAccount = installation?.accountId === profile.id;
    return listed || ownAccount ? { profile } : { drop: 'dropped_installation', denied: profile };
  }
}

interface PullRequestPlan {
  type: 'pull_request';
  event: PullRequestEvent;
  bundle: PRBundle;
  /** The acting player, when linked and accessible. */
  actor: ProfileItem | null;
  /**
   * Players a merge credits besides its author: approvers earn a verified kill, and reviewers who
   * requested changes a Riposte credit (which scores only for Jester's Rebase).
   */
  credits: { profile: ProfileItem; event: VerifiedKillEvent | RiposteCreditEvent }[];
  /** Lifetime merges of the PR's author when a player, for the Mentor Pledge. */
  authorMerges: number | null;
  /** Write the shared `PR#` META item (and counters) for this event. */
  upsertFacts: boolean;
  /** Whether `bundle` is what the partition holds (it is not read for an event that has no use for it). */
  bundleRead: boolean;
  /**
   * Signed-in players whose id this event writes to the PR record, or is already on it, and who have no
   * pointer to it yet: they get one (Requirement 13.2). Empty when the event writes nothing to the record.
   */
  pointers: number[];
  /** The acting player when the event was dropped for want of access and no row says so yet. */
  noAccess: ProfileItem | null;
}

interface InstallationPlan {
  type: 'installation';
  event: InstallationEvent | InstallationRepositoriesEvent;
}

type Plan = (PullRequestPlan | InstallationPlan) & { drops: MetricName[] };

function profileOf(resolved: Resolved): ProfileItem | null {
  return 'profile' in resolved ? resolved.profile : null;
}

async function planPullRequest(
  resolver: Resolver,
  db: Db,
  event: PullRequestEvent,
): Promise<(PullRequestPlan & { drops: MetricName[] }) | null> {
  const { pr } = event;
  const installationId = pr.installationId;
  const actorResolved = await resolver.resolve(event.actor, installationId);
  // An inline comment only ever matters for its own author; a merge is the only event with a merger.
  const authorResolved =
    pr.author.id === event.actor.id
      ? actorResolved
      : event.kind === 'review_comment_created'
        ? null
        : await resolver.resolve(pr.author, installationId);
  const mergerResolved =
    event.kind !== 'pr_merged' || pr.mergedBy === null
      ? null
      : pr.mergedBy.id === event.actor.id
        ? actorResolved
        : await resolver.resolve(pr.mergedBy, installationId);

  const actor = profileOf(actorResolved);
  const authorLinked = authorResolved !== null && profileOf(authorResolved) !== null;
  const mergerLinked = mergerResolved !== null && profileOf(mergerResolved) !== null;

  // An opened PR that nobody has written yet has no history to read, but one a linked author opens (or
  // reopens) is read: its `ttl` is only ever set on a new record, and renewed with the rest of it. An inline
  // comment from someone who is not a player needs no read.
  const needsBundle =
    event.kind === 'pr_opened'
      ? authorLinked
      : event.kind === 'review_comment_created'
        ? actor !== null
        : true;
  const bundle = needsBundle ? await db.getPR(pr.repoId, pr.number) : EMPTY_BUNDLE;
  const known = bundle.meta !== null;

  // Requirement 2.5: the shared PR record is written when the author, the merger or the acting
  // reviewer is a linked player (or when the record already exists, because a linked reviewer made it).
  let upsertFacts: boolean;
  switch (event.kind) {
    case 'pr_opened':
      upsertFacts = authorLinked;
      break;
    case 'review_comment_created':
      upsertFacts = actor !== null && !known;
      break;
    case 'review_submitted':
      // A bot review is never recorded, so it never needs the PR written.
      upsertFacts = !event.actor.isBot && (authorLinked || actor !== null || known);
      break;
    default:
      upsertFacts = authorLinked || mergerLinked || known;
  }

  // Signed-in players whose id this event writes onto the PR record and who have no pointer to it yet.
  const written = new Set<number>();
  if (upsertFacts) {
    written.add(pr.author.id);
    if (event.kind === 'pr_merged' && pr.merged && pr.mergedBy !== null) {
      written.add(pr.mergedBy.id);
    }
  }
  if (
    ((event.kind === 'review_submitted' && !event.actor.isBot) ||
      event.kind === 'review_comment_created') &&
    event.actor.id !== pr.author.id
  ) {
    written.add(event.actor.id);
  }
  // An event dropped for want of access leaves one row per PR saying so; a read says whether it has.
  const denied =
    SCORING_KINDS.has(event.kind) && 'denied' in actorResolved
      ? (actorResolved.denied ?? null)
      : null;
  const noAccess =
    denied !== null && !(await db.hasNotedZero(denied.id, pr.repoId, pr.number, 'no_access'))
      ? denied
      : null;

  const authorProfile =
    event.kind === 'review_submitted' && actor !== null
      ? await resolver.lookup(pr.author.id)
      : null;
  const authorMerges = authorProfile ? lifetimeMerges(toPlayerState(authorProfile)) : null;
  const prState = buildPRState(bundle, pr, authorMerges);
  const credits: PullRequestPlan['credits'] = [];
  if (event.kind === 'pr_merged' && pr.merged) {
    for (const credited of [
      ...verifiedKillEvents(event, prState),
      ...riposteCreditEvents(event, prState),
    ]) {
      const target = profileOf(await resolver.resolve(credited.actor, installationId));
      if (target) {
        credits.push({ profile: target, event: credited });
      }
    }
  }

  // A plan that is relevant only because the player was denied access writes nothing to the record, so it
  // gives nobody a pointer. Otherwise the signed-in players already on the record without a pointer (a
  // record from before pointers, or a reviewer who signed in since) get one now.
  const pointers: number[] = [];
  if (upsertFacts || actor !== null || credits.length > 0) {
    for (const review of bundle.reviews) {
      written.add(review.reviewerId);
    }
    for (const item of bundle.inline) {
      written.add(item.reviewerId);
    }
    for (const id of written) {
      if (!bundle.meta?.refIds.includes(id) && (await resolver.lookup(id)) !== null) {
        pointers.push(id);
      }
    }
  }

  const drops: MetricName[] = [];
  if (SCORING_KINDS.has(event.kind) && 'drop' in actorResolved) {
    drops.push(actorResolved.drop);
  }
  return {
    type: 'pull_request',
    event,
    bundle,
    bundleRead: needsBundle,
    actor,
    credits,
    authorMerges,
    upsertFacts,
    pointers,
    noAccess,
    drops,
  };
}

async function planEvent(resolver: Resolver, db: Db, event: GameEvent): Promise<Plan | null> {
  switch (event.kind) {
    case 'installation':
    case 'installation_repositories':
      return { type: 'installation', event, drops: [] };
    case 'verified_kill':
    case 'weekly_streak':
      // Synthetic kinds built by the ingest itself and the rollover; the normaliser never emits them.
      return null;
    default:
      return planPullRequest(resolver, db, event);
  }
}

/**
 * A plan that is relevant only because the acting player was denied access (Requirement 2.6): the event is
 * dropped, and all it does is leave the one row that says so and set the flag. It writes nothing to the PR
 * record, not a review, a counted place or a pointer.
 */
function explainsOnly(plan: Plan | PullRequestPlan): boolean {
  return (
    plan.type === 'pull_request' &&
    !plan.upsertFacts &&
    plan.actor === null &&
    plan.credits.length === 0
  );
}

function isRelevant(plan: Plan): boolean {
  if (plan.type === 'installation') {
    return true;
  }
  return (
    plan.upsertFacts ||
    plan.noAccess !== null ||
    (SCORING_KINDS.has(plan.event.kind) && plan.actor !== null) ||
    plan.credits.length > 0
  );
}

// ---------------------------------------------------------------------------------------------
// Phase 3: execution
// ---------------------------------------------------------------------------------------------

/** What the attempts at a delivery have decided to credit, by credit id, and a way to write it down. */
interface Ledger {
  /** What has been saved, and nothing else. */
  credits: Record<string, DeliveryCredit>;
  /** Write the decision for one credit; it joins `credits` once the write has succeeded. */
  save(creditId: string, decided: DeliveryCredit): Promise<void>;
}

function creditSuffix(event: PullRequestEvent, deliveryId: string): string {
  if (event.kind === 'verified_kill') {
    return `${deliveryId}-vk`;
  }
  return event.kind === 'riposte_credit' ? `${deliveryId}-rc` : deliveryId;
}

function eventRow(
  userId: number,
  event: PullRequestEvent,
  prState: PRState,
  bundle: PRBundle,
  result: ScoreResult,
  deliveryId: string,
  now: number,
): EventRow | null {
  if (result.skill === null || result.skip !== null) {
    return null;
  }
  const { pr } = event;
  const row: EventRow = {
    userId,
    ts: new Date(now).toISOString(),
    // A person can both merge a bot's PR and have approved it; the suffix keeps the rows apart.
    deliveryId: creditSuffix(event, deliveryId),
    kind: event.kind,
    repoId: pr.repoId,
    repoPrivate: pr.repoPrivate,
    prNumber: pr.number,
    points: result.points,
    power: result.power,
    zone: result.zone,
    level: result.level,
    xp: result.xp,
    skill: result.skill,
    skillXp: result.skillXp,
    supplies: result.supplies,
    monster: result.monster,
    breakdown: result.breakdown,
  };
  if (event.kind === 'review_submitted') {
    row.reviewState = event.state;
  }
  if (
    event.kind === 'pr_opened' ||
    event.kind === 'pr_merged' ||
    event.kind === 'verified_kill' ||
    event.kind === 'riposte_credit'
  ) {
    const additions = pr.stats?.additions ?? bundle.meta?.additions ?? null;
    const deletions = pr.stats?.deletions ?? bundle.meta?.deletions ?? null;
    if (additions !== null && deletions !== null) {
      row.additions = additions;
      row.deletions = deletions;
    }
  }
  if (event.kind === 'review_submitted' || event.kind === 'review_comment_created') {
    row.inlineComments =
      result.counterUpdates.pr.reviewerCounters?.counters.inline ??
      prState.reviewerCounters[String(userId)]?.inline ??
      0;
  }
  return row;
}

/** True when the result changes anything stored on the profile besides XP. */
function changesProfile(result: ScoreResult): boolean {
  const updates = result.counterUpdates;
  return (
    Object.keys(updates.player).length > 0 ||
    updates.pledges !== undefined ||
    updates.mogulChain !== undefined ||
    updates.loadedDiceUsed !== undefined ||
    updates.repoMerges !== undefined
  );
}

/** Everything one scored event writes to the profile, as one guarded update. */
function scoreWrite(
  profile: ProfileItem,
  weekKey: string,
  before: PlayerState,
  after: PlayerState,
  result: ScoreResult,
  now: number,
  depth: ProfilePatch,
): ScoreWrite {
  const updates = result.counterUpdates;
  // Supplies, Feat counters, Feats, the onboarding Charm and expedition ride in the same guarded write.
  const patch: NonNullable<ScoreWrite['patch']> = { ...depth };
  if (after.charms !== before.charms) {
    patch.charms = after.charms; // the onboarding Charm
  }
  if (updates.repoMerges !== undefined) {
    patch.repoMerges = after.repoMerges;
  }
  if (
    updates.pledges !== undefined ||
    updates.mogulChain !== undefined ||
    updates.loadedDiceUsed !== undefined
  ) {
    patch.weekState = scorerStateOf(weekKey, after);
  }
  if (result.skip === null && result.monster !== null) {
    // Bestiary (Requirement 10.1): every scored event is a kill, remembered with when it first happened.
    patch.kills = { ...profile.kills, [result.monster]: (profile.kills[result.monster] ?? 0) + 1 };
    if (profile.firstSeen[result.monster] === undefined) {
      patch.firstSeen = { ...profile.firstSeen, [result.monster]: new Date(now).toISOString() };
    }
  }
  return {
    xp: result.xp,
    skillXp: result.skillXp,
    gold: after.gold - before.gold,
    level: levelFor(profile.xp + result.xp),
    counters: updates.player,
    patch,
  };
}

/**
 * Add a scored event's XP and work to the week, and clear the act if the target is now met (Requirement 6.5). The
 * add is made once per credit (its id is recorded with it) and returns the week's new total, so concurrent
 * events agree on whose XP crossed the line.
 *
 * An Act clear pays first and claims after. The payout is credited once per Act (the clear's name,
 * `<week>:<act>`, is recorded on the profile in the same write), so of the events that cross the line
 * exactly one pays; the claim, a write conditional on the act still being current, moves the week on and
 * is made by whoever gets there. If the claim does not happen (the Lambda dies after the payout) the next
 * event that reaches the target finds the payout paid, and claims.
 */
async function creditWeek(
  ctx: Execution,
  userId: number,
  creditId: string,
  credit: DeliveryCredit,
  after: PlayerState,
  now: number,
): Promise<void> {
  const weekKey = credit.week;
  const week = await ctx.db.addWeekCredit(userId, weekKey, {
    xp: credit.xp,
    work: credit.work,
    merge: credit.merge,
    review: credit.review,
    id: creditId,
  });
  const act = week?.run.act ?? null;
  if (!week || act === null) {
    return;
  }
  const cleared = clearAct(week.run, after);
  if (!cleared) {
    return;
  }
  const paid = await ctx.db.addPayout(
    userId,
    {
      gold: cleared.player.gold - after.gold,
      renown: cleared.clear.renown - after.renown,
    },
    actClearName(weekKey, act),
  );
  if (paid === 'gone') {
    return;
  }
  const claimed = await ctx.db.saveWeek(
    userId,
    weekKey,
    { act },
    {
      act: cleared.run.act,
      clearedActs: cleared.run.clearedActs,
      shop: cleared.run.shop,
      ...(cleared.clear.freePack !== null ? { freePack: cleared.clear.freePack } : {}),
      ...(cleared.clear.legendary !== null ? { legendary: cleared.clear.legendary } : {}),
    },
  );
  if (claimed && cleared.clear.act === 'boss') {
    // The Boss is down: the Mogul and the unbroken run of Boss weeks feed the World and Endurance Feats,
    // and the Renown it just paid can reach one (read after the payout, which is why it is a second write).
    try {
      await settleWorld(
        ctx.db,
        userId,
        { kind: 'boss_cleared', mogul: week.run.mogul },
        now,
        `boss-${weekKey}`,
        ctx.waits,
      );
    } catch (error) {
      ctx.log.error('ingest.feat_failed', { userId }, error);
    }
  }
}

/**
 * The steps after a credit's profile write, from what the credit decided (so they can be run again by a
 * later attempt): its Combat Log row, then its XP for the week with the act clear it may bring. Both are
 * idempotent. A failure is not caught: the delivery fails and is released, and its redelivery finishes them.
 */
async function finishCredit(
  ctx: Execution,
  userId: number,
  creditId: string,
  credit: DeliveryCredit,
  after: PlayerState,
  now: number,
): Promise<void> {
  if (credit.row) {
    await ctx.db.putEvent(credit.row);
  }
  if (credit.xp > 0) {
    await creditWeek(ctx, userId, creditId, credit, after, now);
  }
  // Counted once the credit is whole, so an attempt that is finished by another is counted by that one.
  if (credit.row) {
    ctx.metrics.count('events_scored');
  }
}

/**
 * Score one event for one player and persist it. The player is loaded with this week's run (started on
 * the spot if the rollover has not reached them), scored, and written with a version condition on the
 * profile; a concurrent write (webhooks for one player at once) waits, re-reads and re-scores, so Zone, the
 * opens-per-day cap and everything else read from the player's profile and week are the latest state. The
 * week gets the XP afterwards, and an act clear pays out.
 *
 * `prState` is NOT re-read between tries. The per-reviewer caps are exact all the same, because the rank of a
 * review or an inline comment was claimed before this (`Db#claimPlace`) and `prState` carries it.
 *
 * What the credit decided is written to the delivery's ledger first and the profile write carries the
 * credit's marker, so an attempt that finds the marker (or a credit that never touched the profile) only
 * finishes the steps after it, from the ledger, and never scores twice.
 */
async function credit(
  ctx: Execution,
  ledger: Ledger,
  userId: number,
  event: PullRequestEvent,
  prState: PRState,
  bundle: PRBundle,
  deliveryId: string,
  now: number,
): Promise<void> {
  const runContext: RunContext = {
    db: ctx.db,
    now,
    newSeed: ctx.newSeed ?? randomSeed,
    waits: ctx.waits,
  };
  const creditId = creditSuffix(event, deliveryId);
  const marker = creditMarker(creditId);
  // Optimistic-lock retries per credited event, with a budget sized for a burst; when they run out the
  // delivery fails.
  const credited = await withVersionRetry<void>(
    async () => {
      const current = await loadCurrent(runContext, userId);
      if (!current) {
        return;
      }
      const { profile, player, run } = current;
      const committed = profile.creditedDeliveries.includes(marker);
      const earlier = ledger.credits[creditId];
      if (earlier && (committed || !earlier.commits)) {
        // An earlier attempt got this far: finish what it decided on, from the ledger.
        await finishCredit(ctx, userId, creditId, earlier, player, now);
        return;
      }
      if (committed) {
        return; // committed, and there was nothing after the commit to finish
      }
      const result = score(event, player, prState, now);
      if (
        result.skip !== null &&
        EXPLAINED_SKIPS.has(result.skip) &&
        SCORING_KINDS.has(event.kind) &&
        !isBackfill(event)
      ) {
        await tryExplainZero(ctx, profile, event, result.skip as ZeroReason, deliveryId, now);
      }
      // What the event does to the character beyond its XP (tasks.md 22): bank its supplies, count it toward
      // the Feats and unlock the ones it reaches, and after the first one grant the onboarding Charm and
      // send the onboarding expedition.
      const scored = applyScoreResult(player, prState, result).player;
      const banked = addSupplies(scored, result.supplies);
      const evaluation = evaluateFeats(player, event, prState, result, now);
      const featured = applyFeats(banked, evaluation, now);
      let after = featured.player;
      const gift = onboardingCharm(player, event, result);
      if (gift) {
        const granted = grantCharm(after, gift);
        if (granted.ok) {
          after = granted.player;
        }
      }
      let onboarding: ExpeditionState | null = null;
      if (result.skip === null && !isBackfill(event) && (player.expedition ?? null) === null) {
        const sent = sendExpedition(
          after,
          ONBOARDING.expedition.region,
          ONBOARDING.expedition.choice,
          now,
          (ctx.rollSeed ?? randomSeed)(),
        );
        if (sent.ok) {
          after = sent.player;
          onboarding = sent.expedition;
        }
      }
      const depth = depthPatch(player, after);
      const commits = result.xp > 0 || changesProfile(result) || Object.keys(depth).length > 0;
      const row = eventRow(userId, event, prState, bundle, result, deliveryId, now);
      const decided: DeliveryCredit = {
        week: run.weekKey,
        xp: result.xp,
        work: result.work,
        merge: event.kind === 'pr_merged',
        review: event.kind === 'review_submitted',
        row,
        commits,
      };
      const finishes = decided.xp > 0 || row !== null;
      // A retry that decides what the ledger already holds has nothing to write.
      if (finishes && !isDeepStrictEqual(ledger.credits[creditId], decided)) {
        await ledger.save(creditId, decided);
      }
      if (commits) {
        const write = scoreWrite(profile, run.weekKey, player, after, result, now, depth);
        write.patch = {
          ...write.patch,
          creditedDeliveries: [...profile.creditedDeliveries, marker].slice(-MAX_CREDITED),
        };
        if (!(await versionedWrite(() => ctx.db.applyScore(userId, profile.version, write)))) {
          return RETRY;
        }
        await recordDepth(ctx, userId, featured.unlocked, onboarding, creditId, now);
      }
      if (finishes) {
        await finishCredit(ctx, userId, creditId, decided, after, now);
      }
    },
    SCORING_BUDGET,
    ctx.waits,
  );
  if (credited === RETRY) {
    throw new VersionConflictError();
  }
}

/** The scorer's skip reasons a player is told about; the rest (`not_scoring`, `bot`) are not their event to explain. */
const EXPLAINED_SKIPS: ReadonlySet<string> = new Set(['draft', 'cap', 'own_pr']);

/**
 * Leave the one Combat Log row that says why an event of a player earned nothing (Requirement 2.6): zero XP,
 * a reason, never a breakdown, and it counts toward nothing. At most one per reason per PR per player: the
 * claim (`Db#noteZero`) is read first, so a burst of capped comments costs reads, not writes. The claim is
 * given back when the row could not be written, so the delivery's retry writes it.
 */
async function explainZero(
  ctx: Execution,
  profile: Pick<ProfileItem, 'id' | 'level' | 'accessStale'>,
  event: PullRequestEvent,
  reason: ZeroReason,
  deliveryId: string,
  now: number,
): Promise<void> {
  const { pr } = event;
  if (!(await ctx.db.noteZero(profile.id, pr.repoId, pr.number, reason, now))) {
    return;
  }
  try {
    if (reason === 'no_access' && !profile.accessStale) {
      await ctx.db.flagAccessStale(profile.id);
    }
    await ctx.db.putEvent({
      userId: profile.id,
      ts: new Date(now).toISOString(),
      deliveryId: `${deliveryId}-${reason}`,
      kind: event.kind,
      repoId: pr.repoId,
      repoPrivate: pr.repoPrivate,
      prNumber: pr.number,
      points: 0,
      power: 1,
      zone: 1,
      level: profile.level,
      xp: 0,
      skill: 'smithing',
      skillXp: emptySkillXp(),
      supplies: emptySupplies(),
      monster: null,
      breakdown: [],
      skip: reason,
    });
  } catch (error) {
    await ctx.db.unnoteZero(profile.id, pr.repoId, pr.number, reason).catch(() => undefined);
    throw error;
  }
}

/**
 * `explainZero`, except that a failure is logged and goes no further: the row only explains, and a delivery
 * that has scored (or is about to) must not fail, or wait for its retry, because of it.
 */
async function tryExplainZero(
  ctx: Execution,
  profile: Pick<ProfileItem, 'id' | 'level' | 'accessStale'>,
  event: PullRequestEvent,
  reason: ZeroReason,
  deliveryId: string,
  now: number,
): Promise<void> {
  try {
    await explainZero(ctx, profile, event, reason, deliveryId, now);
  } catch (error) {
    ctx.log.error(
      'ingest.zero_row_failed',
      { userId: profile.id, repoId: event.pr.repoId, prNumber: event.pr.number },
      error,
    );
  }
}

/** An event replayed from history never counts toward a Feat or starts an expedition (Requirement 17.6). */
function isBackfill(event: PullRequestEvent): boolean {
  return event.backfill === true;
}

/**
 * The records that follow a committed profile write: a `FEAT#` item for each Feat the event unlocked, and
 * the `EXPEDITION#` item of the onboarding expedition. The profile already holds both, so a failure here
 * is logged and leaves nothing to redo: the item types are an audit trail, never read for the game.
 */
async function recordDepth(
  ctx: IngestContext,
  userId: number,
  unlocked: readonly FeatUnlock[],
  onboarding: ExpeditionState | null,
  source: string,
  now: number,
): Promise<void> {
  try {
    await Promise.all([
      writeFeats(ctx.db, userId, unlocked, now, source),
      onboarding !== null ? ctx.db.putExpedition(userId, onboarding) : null,
    ]);
  } catch (error) {
    ctx.log.error('ingest.depth_records_failed', { userId }, error);
  }
}

/**
 * The rank of a delivery among its reviewer's counted ones on the PR in one of the capped lists, claiming it
 * if need be; null when the cap is full. The plan's read answers when it can, without a write: a list is only
 * ever appended to and is capped, so an id it holds keeps that place, and a list it shows full stays full.
 */
async function placeRank(
  db: Db,
  bundle: PRBundle,
  repoId: number,
  number: number,
  list: ClaimList,
  reviewerId: number,
  deliveryId: string,
  nowMs: number,
): Promise<number | null> {
  const { field, cap } = CLAIM_LISTS[list];
  const held = bundle.inline.find((item) => item.reviewerId === reviewerId)?.[field] ?? [];
  const at = held.indexOf(deliveryId);
  if (at !== -1) {
    return at + 1;
  }
  if (held.length >= cap) {
    return null;
  }
  return db.claimPlace(repoId, number, list, {
    reviewerId,
    reviewerIsBot: false,
    deliveryId,
    nowMs,
  });
}

/**
 * The PR as a delivery found it once it has its rank: `rank - 1` of its reviewer's kind before it, or a full
 * cap when it got no rank, whatever the plan phase read. The scorer's points and counters follow from that.
 */
function withRank(
  prState: PRState,
  reviewerId: number,
  list: ClaimList,
  rank: number | null,
): PRState {
  const key = String(reviewerId);
  const counters = prState.reviewerCounters[key] ?? { decisions: 0, comments: 0, inline: 0 };
  const before = rank === null ? CLAIM_LISTS[list].cap : rank - 1;
  return {
    ...prState,
    reviewerCounters: { ...prState.reviewerCounters, [key]: { ...counters, [list]: before } },
  };
}

/**
 * The PR as a submitted review should see it: with the inline comments that came with it. GitHub sends one
 * `pull_request_review` webhook and one `pull_request_review_comment` webhook per inline comment, handled by
 * Lambdas in parallel, so the plan's read can miss comments of the very review being scored, and with them
 * the Charms, Pledges, Moguls and Feats that count them. A live review therefore waits a moment, then reads
 * the PR once more and takes the inline counts (only those) from that read. A redelivered or old review has
 * nothing to wait for and only reads. GitHub does not guarantee the order of its deliveries, and a comment
 * that is processed later than the settle time is still missed by its review (it scores its own points all
 * the same).
 */
async function withSettledInline(
  ctx: Execution,
  bundle: PRBundle,
  event: ReviewSubmittedEvent,
  prState: PRState,
  now: number,
): Promise<PRState> {
  const { repoId, number } = event.pr;
  const counted = bundle.inline.find((item) => item.reviewerId === event.actor.id)?.counted ?? [];
  // A full list cannot grow, and history has no comments on the way.
  if (counted.length >= CAPS.inlineCommentsPerPrPerReviewer || isBackfill(event)) {
    return prState;
  }
  const settle = ctx.reviewSettleMs ?? REVIEW_SETTLE_MS;
  const live =
    event.submittedAt !== null && Math.abs(now - Date.parse(event.submittedAt)) <= LIVE_REVIEW_MS;
  if (live && settle > 0) {
    await ctx.waits.sleep(settle);
  }
  const fresh = await ctx.db.getPR(repoId, number);
  const reviewerCounters = { ...prState.reviewerCounters };
  for (const [key, { inline }] of Object.entries(buildPRState(fresh, event.pr).reviewerCounters)) {
    const counters = reviewerCounters[key] ?? { decisions: 0, comments: 0, inline: 0 };
    reviewerCounters[key] = { ...counters, inline };
  }
  return { ...prState, reviewerCounters };
}

function reviewTime(submittedAt: string | null): string {
  return submittedAt !== null && REVIEW_TIME.test(submittedAt) ? submittedAt : UNKNOWN_REVIEW_TIME;
}

/** The capped list an event takes a place in; null for the events that have no per-reviewer cap. */
function claimListOf(event: PullRequestEvent): ClaimList | null {
  switch (event.kind) {
    case 'review_comment_created':
      return 'inline';
    case 'review_submitted':
      return event.state === 'COMMENTED' ? 'comments' : 'decisions';
    default:
      return null;
  }
}

async function executePullRequest(
  ctx: Execution,
  ledger: Ledger,
  plan: PullRequestPlan,
  deliveryId: string,
  now: number,
): Promise<void> {
  const { event, bundle } = plan;
  const { pr } = event;
  // A redelivery finds the review record its earlier attempt wrote; a review must not count itself.
  const others = bundle.reviews.filter((review) => review.deliveryId !== deliveryId);
  const prState = buildPRState({ ...bundle, reviews: others }, pr, plan.authorMerges);

  // The scorer is the single authority on what the event does to the PR (review rounds, pushes, the
  // review record, the inline tally). Score once for the PR side, with the real player when there is one.
  const subject = plan.actor ? toPlayerState(plan.actor) : createPlayerState(event.actor.id);
  const forPr = score(event, subject, prState, now).counterUpdates.pr;

  // An event dropped for want of access only leaves its explanation (below); the record is not touched.
  const records = !explainsOnly(plan);
  // The players' pointers go first, so a record never names a player whose pointer is missing. The record's
  // own `ttl` is set when this write makes it; an existing one is renewed after the credits (Requirement 3.8).
  if (records) {
    for (const id of plan.pointers) {
      await ctx.db.putPRRef(id, pr.repoId, pr.number, now);
    }
    if (plan.upsertFacts) {
      await ctx.db.upsertPR(
        pr,
        {
          syncCount: (forPr.syncCount ?? prState.syncCount) - prState.syncCount,
          reviewRoundCount:
            (forPr.reviewRoundCount ?? prState.reviewRoundCount) - prState.reviewRoundCount,
        },
        deliveryId,
        { nowMs: now, create: plan.bundleRead && bundle.meta === null, players: plan.pointers },
      );
    } else {
      await ctx.db.stampPR(pr.repoId, pr.number, plan.pointers);
    }
  }
  if (records && event.kind === 'review_submitted' && forPr.review && !event.actor.isBot) {
    await ctx.db.putReview(pr.repoId, pr.number, {
      reviewerId: forPr.review.reviewerId,
      reviewerIsBot: false,
      state: forPr.review.state,
      submittedAt: reviewTime(event.submittedAt),
      deliveryId,
      nowMs: now,
    });
  }
  // A player's review or comment on someone else's PR takes its place under the cap before it is scored (one
  // on their own PR never counts).
  let actorState = prState;
  const list = claimListOf(event);
  if (list !== null && plan.actor && !event.actor.isBot && event.actor.id !== pr.author.id) {
    const rank = await placeRank(
      ctx.db,
      bundle,
      pr.repoId,
      pr.number,
      list,
      event.actor.id,
      deliveryId,
      now,
    );
    actorState = withRank(prState, event.actor.id, list, rank);
    // A review over its cap scores nothing, so it has no comments to wait for.
    if (event.kind === 'review_submitted' && rank !== null) {
      actorState = await withSettledInline(ctx, bundle, event, actorState, now);
    }
  }

  if (plan.actor && SCORING_KINDS.has(event.kind)) {
    await credit(ctx, ledger, plan.actor.id, event, actorState, bundle, deliveryId, now);
  }
  for (const other of plan.credits) {
    await credit(ctx, ledger, other.profile.id, other.event, prState, bundle, deliveryId, now);
  }

  // Bookkeeping comes after the scoring and never fails the delivery: a failure is logged and the next
  // event on the PR (or the weekly rollover, for a record that gets none) does it again.
  if (records && plan.bundleRead && bundle.meta !== null && prRefreshDue(bundle.meta.ttl, now)) {
    try {
      await ctx.db.refreshPR(pr.repoId, pr.number, bundle, now);
    } catch (error) {
      ctx.log.error('ingest.refresh_failed', { repoId: pr.repoId, prNumber: pr.number }, error);
    }
  }
  if (plan.noAccess) {
    await tryExplainZero(ctx, plan.noAccess, event, 'no_access', deliveryId, now);
  }
}

async function executeInstallation(
  ctx: IngestContext,
  event: InstallationEvent | InstallationRepositoriesEvent,
  now: number,
): Promise<void> {
  if (event.kind === 'installation_repositories') {
    await ctx.db.changeInstallationRepos({
      id: event.installationId,
      accountId: event.accountId,
      added: event.added,
      removed: event.removed,
    });
    return;
  }
  switch (event.action) {
    case 'created':
      await ctx.db.upsertInstallation({
        id: event.installationId,
        accountId: event.accountId,
        repoIds: event.repositoryIds,
        suspended: false,
      });
      // The person who installed the App can see the installation, signed in again or not.
      if (!event.sender.isBot) {
        await ctx.db.addProfileInstallation(event.sender.id, event.installationId);
      }
      return;
    case 'deleted':
      await ctx.db.removeInstallation(event.installationId, now);
      return;
    case 'suspend':
    case 'unsuspend':
      await ctx.db.setInstallationSuspended({
        id: event.installationId,
        accountId: event.accountId,
        suspended: event.action === 'suspend',
      });
      return;
  }
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

/** The ledger key of a signed body: the dedupe record that does not depend on the delivery id. */
const bodyKey = (digest: string): string => `body-${digest}`;

/**
 * Claim the delivery and, when its body digest is known, the signed body. The body goes first: a replay of a
 * captured body under a fresh GUID is refused before it writes anything under that GUID. Returns what earlier
 * attempts left, or null when either is finished or held by an attempt that is still alive.
 */
async function claimDelivery(
  ctx: IngestContext,
  deliveryId: string,
  digest: string | undefined,
  now: number,
): Promise<DeliveryClaim | null> {
  if (digest !== undefined && (await ctx.db.claimDelivery(bodyKey(digest), now)) === null) {
    return null;
  }
  let claim: DeliveryClaim | null = null;
  try {
    claim = await ctx.db.claimDelivery(deliveryId, now);
  } finally {
    if (claim === null && digest !== undefined) {
      await releaseDelivery(ctx, bodyKey(digest));
    }
  }
  return claim;
}

/** End a claim at once so the next attempt does not wait for the lease; a failure is only logged. */
async function releaseDelivery(ctx: IngestContext, key: string): Promise<void> {
  try {
    await ctx.db.releaseDelivery(key);
  } catch (releaseError) {
    ctx.log.error('ingest.release_failed', {}, releaseError);
  }
}

/**
 * Process the events of one verified, parsed delivery.
 * @param digest SHA-256 (hex) of the signed body, to refuse the same body under another delivery id
 * @returns `dropped` when nothing in it matters to a linked player (no write was made, not even the
 *          dedupe claim), `duplicate` when the delivery was already processed (or is being processed),
 *          else `processed`.
 */
export async function processDelivery(
  ctx: IngestContext,
  deliveryId: string,
  events: readonly GameEvent[],
  digest?: string,
): Promise<ProcessOutcome> {
  const now = ctx.now();
  const resolver = new Resolver(ctx.db, now);

  const plans: Plan[] = [];
  for (const event of events) {
    const plan = await planEvent(resolver, ctx.db, event);
    if (plan) {
      plans.push(plan);
    }
  }
  const work = plans.filter(isRelevant);
  const report = (): void => {
    for (const plan of plans) {
      for (const drop of plan.drops) {
        ctx.metrics.count(drop);
      }
    }
  };
  if (work.length === 0) {
    report();
    return 'dropped';
  }

  const claim = await claimDelivery(ctx, deliveryId, digest, now);
  if (claim === null) {
    ctx.metrics.count('duplicates');
    return 'duplicate';
  }
  report();

  const ledger: Ledger = {
    credits: claim.credits,
    save: async (creditId, decided) => {
      const credits = { ...ledger.credits, [creditId]: decided };
      await ctx.db.saveDeliveryCredits(deliveryId, credits);
      ledger.credits = credits;
    },
  };
  const execution: Execution = { ...ctx, waits: waitAllowance(MAX_DELIVERY_WAIT_MS) };
  try {
    for (const plan of work) {
      if (plan.type === 'installation') {
        await executeInstallation(execution, plan.event, now);
      } else {
        await executePullRequest(execution, ledger, plan, deliveryId, now);
      }
    }
    if (work.every(explainsOnly)) {
      // All it did was say that the player was denied access. It is not done: when GitHub sends it again
      // (by hand, or as a missed delivery) after the player has regained access, it must still be scored,
      // so the claim ends instead of completing. Sent again meanwhile, it finds its row written and is dropped.
      await releaseDelivery(ctx, deliveryId);
      if (digest !== undefined) {
        await releaseDelivery(ctx, bodyKey(digest));
      }
      return 'processed';
    }
    // The delivery first, then its body: a body that is done while its delivery is not would refuse the
    // redelivery that has to finish it.
    await ctx.db.completeDelivery(deliveryId);
    if (digest !== undefined) {
      await ctx.db.completeDelivery(bodyKey(digest));
    }
  } catch (error) {
    await releaseDelivery(ctx, deliveryId);
    if (digest !== undefined) {
      await releaseDelivery(ctx, bodyKey(digest));
    }
    throw error;
  }
  return 'processed';
}
