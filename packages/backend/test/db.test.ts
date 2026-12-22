import { Readable } from 'node:stream';
import { GetItemCommand } from '@aws-sdk/client-dynamodb';
import { charmDefinition, emptySkillXp, makeCharm, starterDeck } from '@mergescape/shared';
import type { PullRequestFacts, RunState } from '@mergescape/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DELIVERY_TTL_SECONDS,
  EVENT_TTL_SECONDS,
  DELIVERY_LEASE_MS,
  OAUTH_STATE_TTL_SECONDS,
  VersionConflictError,
} from '../src/db';
import type { Db, EventRow } from '../src/db';
import { deliveryKey, prMetaKey, profileKey } from '../src/keys';
import { createDynamoClient, DYNAMODB_MAX_ATTEMPTS } from '../src/runtime';
import { ALLOWED_ATTRIBUTES, assertItemAllowed, SchemaViolationError } from '../src/schema';
import { auditSchema, makeDb } from './support';

const rubberDuck = makeCharm(
  charmDefinition('rubber-duck') as NonNullable<ReturnType<typeof charmDefinition>>,
);

const NOW = Date.UTC(2026, 10, 9, 12, 0, 0);
const NOW_S = NOW / 1000;
const USER = 1001001;

function pr(overrides: Partial<PullRequestFacts> = {}): PullRequestFacts {
  return {
    installationId: 777001,
    repoId: 424242,
    repoPrivate: false,
    number: 17,
    author: { id: USER, isBot: false },
    draft: false,
    baseRefIsDefault: true,
    stats: { additions: 250, deletions: 50, changedFiles: 4, commits: 2 },
    openedAt: '2026-11-09T09:00:00Z',
    mergedAt: null,
    closedAt: null,
    merged: false,
    mergedBy: null,
    ...overrides,
  };
}

function eventRow(overrides: Partial<EventRow> = {}): EventRow {
  return {
    userId: USER,
    ts: '2026-11-09T12:00:00.000Z',
    deliveryId: 'delivery-1',
    kind: 'pr_merged',
    repoId: 424242,
    repoPrivate: false,
    prNumber: 17,
    points: 100,
    power: 1,
    zone: 3.03,
    level: 1,
    xp: 303,
    skill: 'smithing',
    skillXp: { ...emptySkillXp(), smithing: 303 },
    supplies: { ore: 2, timber: 1, lore: 0, ink: 0, provisions: 1, flux: 0 },
    monster: 'merge-goblin',
    breakdown: [{ label: 'PR merged', value: 90, kind: 'points' }],
    ...overrides,
  };
}

describe('profile', () => {
  it('creates a level 1 profile on first sign-in and keeps game state on later ones', async () => {
    const { fake, db } = makeDb();
    expect(await db.getProfile(USER)).toBeNull();

    const created = await db.upsertProfileOnLogin({
      id: USER,
      login: 'Octo-Cat',
      installations: [777001, 5],
      nowMs: NOW,
    });
    expect(created).toMatchObject({
      id: USER,
      login: 'Octo-Cat',
      created: new Date(NOW).toISOString(),
      installations: [5, 777001],
      xp: 0,
      level: 1,
      gold: 0,
      streakWeeks: 0,
      version: 0,
      opensDay: null,
      dailyFirstDay: null,
    });
    expect(created.skillXp).toEqual(emptySkillXp());
    expect(fake.peek('USER#1001001', 'PROFILE')).toMatchObject({
      GSI1PK: 'LOGIN#octo-cat',
      GSI1SK: 'USER#1001001',
    });

    await db.applyScore(USER, 0, {
      xp: 500,
      skillXp: { ...emptySkillXp(), smithing: 500 },
      gold: 7,
      level: 2,
      counters: {},
    });
    const again = await db.upsertProfileOnLogin({
      id: USER,
      login: 'octo-cat2',
      installations: [],
      nowMs: NOW + 1000,
    });
    expect(again).toMatchObject({
      login: 'octo-cat2',
      created: new Date(NOW).toISOString(),
      xp: 500,
      level: 2,
      gold: 7,
      version: 1,
      installations: [],
    });
    expect(fake.peek('USER#1001001', 'PROFILE')).not.toHaveProperty('installations');
    auditSchema(fake);
  });

  it('rejects a login that is not a GitHub login', async () => {
    const { fake, db } = makeDb();
    await expect(
      db.upsertProfileOnLogin({ id: USER, login: 'a b', installations: [], nowMs: NOW }),
    ).rejects.toThrow(RangeError);
    expect(fake.size).toBe(0);
  });

  it('adds an installation to an existing profile only', async () => {
    const { fake, db } = makeDb();
    expect(await db.addProfileInstallation(USER, 9)).toBe(false);
    expect(fake.size).toBe(0);
    await db.upsertProfileOnLogin({ id: USER, login: 'octo', installations: [1], nowMs: NOW });
    expect(await db.addProfileInstallation(USER, 9)).toBe(true);
    expect(await db.addProfileInstallation(USER, 9)).toBe(true);
    expect((await db.getProfile(USER))?.installations).toEqual([1, 9]);
  });

  it('applies a score atomically: ADDs XP, skill XP and gold, SETs level and counters, bumps version', async () => {
    const { fake, db } = makeDb();
    await db.upsertProfileOnLogin({ id: USER, login: 'octo', installations: [], nowMs: NOW });
    await db.applyScore(USER, 0, {
      xp: 242,
      skillXp: { smithing: 200, vigilance: 0, oratory: 0, endurance: 42 },
      gold: 8,
      level: 1,
      counters: {
        opens: { day: '2026-11-09', count: 1 },
        dailyFirstDay: '2026-11-09',
        streakWeeks: 2,
      },
    });
    await db.applyScore(USER, 1, {
      xp: 300,
      skillXp: { smithing: 0, vigilance: 300, oratory: 0, endurance: 0 },
      gold: 3,
      level: 2,
      counters: {},
    });
    expect(await db.getProfile(USER, true)).toMatchObject({
      xp: 542,
      level: 2,
      gold: 11,
      skillXp: { smithing: 200, vigilance: 300, oratory: 0, endurance: 42 },
      opensDay: '2026-11-09',
      opensCount: 1,
      dailyFirstDay: '2026-11-09',
      streakWeeks: 2,
      version: 2,
    });
    auditSchema(fake);
  });

  it('refuses a stale write and leaves the profile untouched', async () => {
    const { db } = makeDb();
    await db.upsertProfileOnLogin({ id: USER, login: 'octo', installations: [], nowMs: NOW });
    const write = { xp: 10, skillXp: emptySkillXp(), gold: 1, level: 1, counters: {} };
    await db.applyScore(USER, 0, write);
    await expect(db.applyScore(USER, 0, write)).rejects.toThrow(VersionConflictError);
    expect((await db.getProfile(USER, true))?.xp).toBe(10);
  });

  it('does not create a profile for a score write to an unknown player', async () => {
    const { fake, db } = makeDb();
    await expect(
      db.applyScore(USER, 0, { xp: 1, skillXp: emptySkillXp(), gold: 0, level: 1, counters: {} }),
    ).rejects.toThrow(VersionConflictError);
    expect(fake.size).toBe(0);
  });
});

describe('Combat Log events', () => {
  it('writes only allow-listed attributes, with a 90 day ttl, and rewrites idempotently', async () => {
    const { fake, db } = makeDb();
    await db.putEvent(eventRow());
    await db.putEvent(eventRow());
    expect(fake.size).toBe(1);
    const stored = fake.snapshot()[0];
    expect(stored).toMatchObject({
      PK: 'USER#1001001',
      SK: 'EVT#2026-11-09T12:00:00.000Z#delivery-1',
      kind: 'pr_merged',
      repo_id: 424242,
      pr_number: 17,
      monster: 'merge-goblin',
      ttl: NOW_S + EVENT_TTL_SECONDS,
    });
    auditSchema(fake);
  });

  it('lists newest first and pages with a cursor', async () => {
    const { db } = makeDb();
    for (let minute = 0; minute < 5; minute += 1) {
      await db.putEvent(
        eventRow({ ts: `2026-11-09T12:0${minute}:00.000Z`, deliveryId: `d-${minute}`, xp: minute }),
      );
    }
    await db.putEvent(eventRow({ userId: 42, deliveryId: 'someone-else' }));

    const first = await db.listEvents(USER, { limit: 2 });
    expect(first.rows.map((row) => row.deliveryId)).toEqual(['d-4', 'd-3']);
    expect(first.nextSk).toBe('EVT#2026-11-09T12:03:00.000Z#d-3');
    const second = await db.listEvents(USER, { limit: 2, beforeSk: first.nextSk ?? '' });
    expect(second.rows.map((row) => row.deliveryId)).toEqual(['d-2', 'd-1']);
    const third = await db.listEvents(USER, { limit: 2, beforeSk: second.nextSk ?? '' });
    expect(third.rows.map((row) => row.deliveryId)).toEqual(['d-0']);
    expect(third.nextSk).toBeNull();
    expect(first.rows[0]).toMatchObject({
      userId: USER,
      kind: 'pr_merged',
      monster: 'merge-goblin',
    });
  });

  it('round-trips the optional log-row fields and the supplies drop', async () => {
    const { fake, db } = makeDb();
    await db.putEvent(
      eventRow({
        kind: 'review_submitted',
        reviewState: 'APPROVED',
        additions: 3,
        deletions: 4,
        inlineComments: 6,
      }),
    );
    const { rows } = await db.listEvents(USER, { limit: 5 });
    expect(rows[0]).toMatchObject({
      id: '2026-11-09T12:00:00.000Z#delivery-1',
      reviewState: 'APPROVED',
      additions: 3,
      deletions: 4,
      inlineComments: 6,
      supplies: { ore: 2, timber: 1, lore: 0, ink: 0, provisions: 1, flux: 0 },
    });
    auditSchema(fake);
  });

  it('omits a null monster', async () => {
    const { fake, db } = makeDb();
    await db.putEvent(eventRow({ monster: null }));
    expect(fake.snapshot()[0]).not.toHaveProperty('monster');
    expect((await db.listEvents(USER, { limit: 5 })).rows[0]?.monster).toBeNull();
  });
});

describe('PR facts and reviews', () => {
  it('stores exactly the Requirement 3.1 facts', async () => {
    const { fake, db } = makeDb();
    expect(await db.upsertPR(pr())).toBe('written');
    const { meta } = await db.getPR(424242, 17);
    expect(meta).toEqual({
      installationId: 777001,
      repoId: 424242,
      repoPrivate: false,
      number: 17,
      authorId: USER,
      openedAt: '2026-11-09T09:00:00Z',
      mergedAt: null,
      closedAt: null,
      merged: false,
      mergedById: null,
      additions: 250,
      deletions: 50,
      changedFiles: 4,
      commits: 2,
      reviewRoundCount: 0,
      syncCount: 0,
      draft: false,
      baseRefIsDefault: true,
    });
    auditSchema(fake);
  });

  it('keeps stored sizes when a review payload carries none, and ignores malformed timestamps', async () => {
    const { db } = makeDb();
    await db.upsertPR(pr());
    await db.upsertPR(pr({ stats: null, openedAt: 'not a date; DROP' }));
    const { meta } = await db.getPR(424242, 17);
    expect(meta).toMatchObject({ additions: 250, deletions: 50, openedAt: '2026-11-09T09:00:00Z' });
  });

  it('adds sync and review-round deltas atomically', async () => {
    const { db } = makeDb();
    await db.upsertPR(pr(), { syncCount: 1 });
    await db.upsertPR(pr(), { syncCount: 1, reviewRoundCount: 1 });
    expect((await db.getPR(424242, 17)).meta).toMatchObject({ syncCount: 2, reviewRoundCount: 1 });
  });

  it('does not regress merged, but still counts', async () => {
    const { db } = makeDb();
    const merged = pr({
      merged: true,
      mergedBy: { id: 3003003, isBot: false },
      mergedAt: '2026-11-09T11:00:00Z',
      closedAt: '2026-11-09T11:00:00Z',
    });
    expect(await db.upsertPR(merged)).toBe('written');
    // An older "open" event arrives late.
    expect(await db.upsertPR(pr({ draft: true }), { syncCount: 1 })).toBe('kept');
    const { meta } = await db.getPR(424242, 17);
    expect(meta).toMatchObject({ merged: true, mergedById: 3003003, draft: false, syncCount: 1 });
    // A replay of the merge itself is a plain overwrite.
    expect(await db.upsertPR(merged)).toBe('written');
  });

  it('upgrades a not-yet-merged record to merged', async () => {
    const { db } = makeDb();
    await db.upsertPR(pr());
    await db.upsertPR(pr({ merged: true, mergedBy: { id: USER, isBot: false } }));
    expect((await db.getPR(424242, 17)).meta).toMatchObject({ merged: true, mergedById: USER });
  });

  it('records reviews and inline comments under the PR partition, idempotently', async () => {
    const { fake, db } = makeDb();
    await db.upsertPR(pr());
    const review = {
      reviewerId: 2002002,
      reviewerIsBot: false,
      state: 'APPROVED' as const,
      submittedAt: '2026-11-09T10:00:00Z',
      deliveryId: 'd-review',
    };
    await db.putReview(424242, 17, review);
    await db.putReview(424242, 17, review);
    await db.putReview(424242, 17, {
      ...review,
      reviewerId: 7,
      state: 'COMMENTED',
      submittedAt: '2026-11-09T09:30:00Z',
      deliveryId: 'd-review-2',
    });
    const comment = { reviewerId: 2002002, reviewerIsBot: false };
    expect(await db.claimPlace(424242, 17, 'inline', { ...comment, deliveryId: 'd-c1' })).toBe(1);
    expect(await db.claimPlace(424242, 17, 'inline', { ...comment, deliveryId: 'd-c2' })).toBe(2);
    expect(await db.claimPlace(424242, 17, 'inline', { ...comment, deliveryId: 'd-c1' })).toBe(1);

    const bundle = await db.getPR(424242, 17);
    expect(bundle.reviews.map((r) => [r.reviewerId, r.state, r.deliveryId])).toEqual([
      [7, 'COMMENTED', 'd-review-2'],
      [2002002, 'APPROVED', 'd-review'],
    ]);
    expect(bundle.inline).toEqual([
      {
        reviewerId: 2002002,
        count: 2,
        counted: ['d-c1', 'd-c2'],
        countedDecisions: [],
        countedComments: [],
      },
    ]);
    expect(fake.snapshot().find((item) => String(item.SK).startsWith('REVIEW#'))).toMatchObject({
      pr_key: 'PR#424242#17',
      reviewer_is_bot: false,
    });
    auditSchema(fake);
  });

  it('gives a reviewer ten ranks per PR, and a counted delivery its own rank again', async () => {
    const { fake, db } = makeDb();
    const claim = (deliveryId: string, reviewerId = 7, number = 17) =>
      db.claimPlace(424242, number, 'inline', { reviewerId, reviewerIsBot: false, deliveryId });
    for (let rank = 1; rank <= 10; rank += 1) {
      expect(await claim(`d-${rank}`)).toBe(rank);
    }
    expect(await claim('d-11')).toBeNull();
    expect(await claim('d-11')).toBeNull();
    expect(await claim('d-3')).toBe(3);
    expect(await claim('d-10')).toBe(10);
    // Another reviewer, and another PR, have their own ten.
    expect(await claim('d-12', 8)).toBe(1);
    expect(await claim('d-13', 7, 18)).toBe(1);
    expect(fake.peek('PR#424242#17', 'INLINE#7')).toEqual({
      PK: 'PR#424242#17',
      SK: 'INLINE#7',
      pr_key: 'PR#424242#17',
      reviewer_id: 7,
      reviewer_is_bot: false,
      inline_comment_count: 10,
      counted: Array.from({ length: 10 }, (_, i) => `d-${i + 1}`),
    });
    auditSchema(fake);
  });

  it('caps decisions and comment reviews apart, on the record the inline comments use', async () => {
    const { fake, db } = makeDb();
    const claim = (list: 'inline' | 'decisions' | 'comments', deliveryId: string) =>
      db.claimPlace(424242, 17, list, { reviewerId: 7, reviewerIsBot: false, deliveryId });
    expect(await claim('decisions', 'd-r1')).toBe(1);
    expect(await claim('decisions', 'd-r2')).toBe(2);
    expect(await claim('decisions', 'd-r3')).toBeNull();
    expect(await claim('decisions', 'd-r1')).toBe(1);
    expect(await claim('comments', 'd-n1')).toBe(1);
    expect(await claim('comments', 'd-n2')).toBeNull();
    // A record that only reviews have written to has no inline comments yet.
    expect((await db.getPR(424242, 17)).inline).toEqual([
      {
        reviewerId: 7,
        count: 0,
        counted: [],
        countedDecisions: ['d-r1', 'd-r2'],
        countedComments: ['d-n1'],
      },
    ]);
    expect(await claim('inline', 'd-c1')).toBe(1);
    expect(fake.peek('PR#424242#17', 'INLINE#7')).toEqual({
      PK: 'PR#424242#17',
      SK: 'INLINE#7',
      pr_key: 'PR#424242#17',
      reviewer_id: 7,
      reviewer_is_bot: false,
      inline_comment_count: 1,
      counted: ['d-c1'],
      counted_decisions: ['d-r1', 'd-r2'],
      counted_comments: ['d-n1'],
    });
    auditSchema(fake);
  });

  it('returns an empty bundle for an unknown PR', async () => {
    const { db } = makeDb();
    expect(await db.getPR(1, 1)).toEqual({ meta: null, reviews: [], inline: [] });
  });
});

describe('installations', () => {
  it('upserts, edits repositories, suspends and tombstones', async () => {
    const { fake, db } = makeDb();
    expect(await db.getInstallation(777001, NOW)).toBeNull();

    await db.upsertInstallation({
      id: 777001,
      accountId: 5005005,
      repoIds: [3, 1, 2],
      suspended: false,
    });
    expect(await db.getInstallation(777001, NOW)).toEqual({
      id: 777001,
      accountId: 5005005,
      repoIds: [1, 2, 3],
      suspended: false,
      deleted: false,
    });

    await db.changeInstallationRepos({
      id: 777001,
      accountId: 5005005,
      added: [4, 5],
      removed: [1],
    });
    expect((await db.getInstallation(777001, NOW))?.repoIds).toEqual([2, 3, 4, 5]);
    await db.changeInstallationRepos({ id: 777001, accountId: 5005005, added: [], removed: [] });
    await db.changeInstallationRepos({
      id: 777001,
      accountId: 5005005,
      added: [],
      removed: [2, 3, 4, 5],
    });
    expect((await db.getInstallation(777001, NOW))?.repoIds).toEqual([]);

    await db.setInstallationSuspended({ id: 777001, accountId: 5005005, suspended: true });
    expect((await db.getInstallation(777001, NOW))?.suspended).toBe(true);

    await db.removeInstallation(777001, NOW);
    expect(await db.getInstallation(777001, NOW)).toMatchObject({
      deleted: true,
      suspended: true,
      repoIds: [],
    });
    expect(fake.size).toBe(1);
    auditSchema(fake);

    // Reinstalling clears the tombstone.
    await db.upsertInstallation({ id: 777001, accountId: 5005005, repoIds: [], suspended: false });
    expect(await db.getInstallation(777001, NOW)).toMatchObject({
      suspended: false,
      deleted: false,
      repoIds: [],
    });
  });

  it('is physically removed by the TTL sweep after deletion, using only Put/Get/Update/Query', async () => {
    const { fake, db } = makeDb({
      allowedOperations: ['PutItem', 'GetItem', 'UpdateItem', 'Query'],
    });
    await db.upsertInstallation({ id: 9, accountId: 1, repoIds: [1], suspended: false });
    await db.removeInstallation(9, NOW);
    expect(fake.expireTtl(NOW_S + 1)).toBe(1);
    expect(fake.size).toBe(0);
  });
});

describe('counters added once per delivery', () => {
  it('adds the push and review round of a delivery once, however often it is written', async () => {
    const { fake, db } = makeDb();
    await db.upsertPR(pr(), { syncCount: 1 }, 'delivery-1');
    await db.upsertPR(pr(), { syncCount: 1 }, 'delivery-1');
    await db.upsertPR(pr(), { syncCount: 1, reviewRoundCount: 1 }, 'delivery-2');
    await db.upsertPR(pr(), { syncCount: 1, reviewRoundCount: 1 }, 'delivery-2');
    expect((await db.getPR(424242, 17)).meta).toMatchObject({ syncCount: 2, reviewRoundCount: 1 });
    expect(fake.peek('PR#424242#17', 'META')?.counted).toEqual(
      new Set(['delivery-1', 'delivery-2']),
    );
    auditSchema(fake);
  });

  it('adds it once on a merged PR too, where a stale "not merged" event only adds counters', async () => {
    const { db } = makeDb();
    const merged = pr({ merged: true, mergedBy: { id: USER, isBot: false } });
    await db.upsertPR(merged, { syncCount: 1 }, 'delivery-1');
    await db.upsertPR(merged, { syncCount: 1 }, 'delivery-1');
    expect(await db.upsertPR(pr({ draft: true }), { syncCount: 1 }, 'delivery-2')).toBe('kept');
    expect(await db.upsertPR(pr({ draft: true }), { syncCount: 1 }, 'delivery-2')).toBe('kept');
    expect((await db.getPR(424242, 17)).meta).toMatchObject({ syncCount: 2, merged: true });
  });

  it('does not guard a write that adds no counters', async () => {
    const { fake, db } = makeDb();
    await db.upsertPR(pr(), {}, 'delivery-1');
    await db.upsertPR(pr(), { syncCount: 0 }, 'delivery-1');
    expect(fake.peek('PR#424242#17', 'META')?.counted).toBeUndefined();
  });

  it('credits the week once per credit id, and says what the week is when it was already credited', async () => {
    const { fake, db } = makeDb();
    await db.createWeek(USER, {
      weekKey: '2026-46',
      act: 'scout',
      clearedActs: [],
      weeklyXp: 0,
      targets: { scout: 1200, raid: 2000, boss: 3000 },
      mogul: 'two-pizza-boss',
      hand: [],
      played: [],
      shopSeed: 1,
      shop: null,
    });
    const credit = { xp: 90, merge: true, review: false, id: 'delivery-1' };
    expect((await db.addWeekCredit(USER, '2026-46', credit))?.run.weeklyXp).toBe(90);
    // The repeat adds nothing and still answers with the week.
    const again = await db.addWeekCredit(USER, '2026-46', credit);
    expect(again?.run.weeklyXp).toBe(90);
    expect(again?.merges).toBe(1);
    expect(
      (await db.addWeekCredit(USER, '2026-46', { ...credit, id: 'delivery-2' }))?.run.weeklyXp,
    ).toBe(180);
    expect(await db.addWeekCredit(USER, '2026-47', credit)).toBeNull();
    auditSchema(fake);
  });
});

describe('delivery dedupe', () => {
  it('claims once; the second claim finds the lease held; ttl is 7 days', async () => {
    const { fake, db } = makeDb();
    expect(await db.claimDelivery('delivery-1', NOW)).toEqual({ credits: {} });
    expect(await db.claimDelivery('delivery-1', NOW + 5000)).toBeNull();
    expect(fake.peek('DELIVERY#delivery-1', 'META')).toEqual({
      PK: 'DELIVERY#delivery-1',
      SK: 'META',
      ttl: NOW_S + DELIVERY_TTL_SECONDS,
      status: 'processing',
      lease_until: NOW + DELIVERY_LEASE_MS,
    });
    // The raw conditional put, as the spec words it, really is rejected by the table.
    await expect(
      db.put(
        'DELIVERY',
        deliveryKey('delivery-1'),
        { ttl: 1 },
        {
          expression: 'attribute_not_exists(#c0)',
          names: { '#c0': 'PK' },
        },
      ),
    ).rejects.toMatchObject({ name: 'ConditionalCheckFailedException' });
    auditSchema(fake);
  });

  it('lets a released delivery be claimed again, once', async () => {
    const { db } = makeDb();
    await db.claimDelivery('delivery-1', NOW);
    await db.releaseDelivery('delivery-1');
    expect(await db.claimDelivery('delivery-1', NOW + 1000)).not.toBeNull();
    expect(await db.claimDelivery('delivery-1', NOW + 2000)).toBeNull();
  });

  it('lets an expired lease be taken over, once, and not a moment before', async () => {
    const { db } = makeDb();
    await db.claimDelivery('delivery-1', NOW);
    // The Lambda that held the claim was killed: nothing released it.
    expect(await db.claimDelivery('delivery-1', NOW + DELIVERY_LEASE_MS - 1)).toBeNull();
    expect(await db.claimDelivery('delivery-1', NOW + DELIVERY_LEASE_MS + 1)).not.toBeNull();
    expect(await db.claimDelivery('delivery-1', NOW + DELIVERY_LEASE_MS + 2)).toBeNull();
  });

  it('outlasts the Lambda timeout, so a live attempt is never taken over', () => {
    // The ingest Lambda is killed at 10 s (packages/infra/lib/mergescape-stack.ts).
    expect(DELIVERY_LEASE_MS).toBeGreaterThan(10_000);
  });

  it('never claims a finished delivery again, expired lease or not', async () => {
    const { db } = makeDb();
    await db.claimDelivery('delivery-1', NOW);
    await db.completeDelivery('delivery-1');
    expect(await db.claimDelivery('delivery-1', NOW + DELIVERY_LEASE_MS * 100)).toBeNull();
    // A late release does not reopen it either.
    await db.releaseDelivery('delivery-1');
    expect(await db.claimDelivery('delivery-1', NOW + DELIVERY_LEASE_MS * 100)).toBeNull();
  });

  it('hands the next attempt what the earlier ones decided to credit', async () => {
    const { fake, db } = makeDb();
    await db.claimDelivery('delivery-1', NOW);
    const credit = {
      week: '2026-46',
      xp: 90,
      merge: false,
      review: true,
      commits: true,
      row: null,
    };
    await db.saveDeliveryCredits('delivery-1', { 'delivery-1': credit });
    await db.releaseDelivery('delivery-1');
    expect(await db.claimDelivery('delivery-1', NOW + 1000)).toEqual({
      credits: { 'delivery-1': credit },
    });
    // Damaged entries are ignored rather than trusted.
    await db.update('DELIVERY', deliveryKey('delivery-1'), {
      set: { credits: { odd: 'x', 'delivery-1': { week: 4 } } },
    });
    await db.releaseDelivery('delivery-1');
    expect(await db.claimDelivery('delivery-1', NOW + 2000)).toEqual({ credits: {} });
    auditSchema(fake);
  });

  it('refuses a delivery id that is not a plain token', async () => {
    const { fake, db } = makeDb();
    await expect(db.claimDelivery('x#y', NOW)).rejects.toThrow(RangeError);
    expect(fake.writeCalls).toBe(0);
  });

  it('claims again after the TTL sweep removed the old record', async () => {
    const { fake, db } = makeDb();
    await db.claimDelivery('delivery-1', NOW);
    await db.completeDelivery('delivery-1');
    fake.expireTtl(NOW_S + DELIVERY_TTL_SECONDS);
    expect(await db.claimDelivery('delivery-1', NOW + DELIVERY_TTL_SECONDS * 1000)).not.toBeNull();
  });
});

describe('OAuth state', () => {
  it('is recorded as used once, and the record outlives the state by a minute', async () => {
    const { fake, db } = makeDb();
    const expiresAt = NOW + OAUTH_STATE_TTL_SECONDS * 1000;
    expect(await db.consumeOAuthState('nonce-1', expiresAt)).toBe(true);
    expect(fake.peek('STATE#nonce-1', 'META')).toEqual({
      PK: 'STATE#nonce-1',
      SK: 'META',
      ttl: NOW_S + OAUTH_STATE_TTL_SECONDS + 60,
    });
    expect(await db.consumeOAuthState('nonce-1', expiresAt)).toBe(false);
    expect(await db.consumeOAuthState('nonce-2', expiresAt)).toBe(true);
    auditSchema(fake);
  });

  it('needs only PutItem, which the api role has', async () => {
    const { db } = makeDb({ allowedOperations: ['PutItem'] });
    expect(await db.consumeOAuthState('nonce-1', NOW)).toBe(true);
  });
});

describe('weekly run', () => {
  function run(overrides: Partial<RunState> = {}): RunState {
    return {
      weekKey: '2026-46',
      act: 'scout',
      clearedActs: [],
      weeklyXp: 0,
      targets: { scout: 1200, raid: 2000, boss: 3000 },
      mogul: 'rocket-man',
      hand: [{ id: 'strike', name: 'Strike', upgraded: false }],
      played: [],
      shopSeed: 123456,
      shop: null,
      ...overrides,
    };
  }

  const getRun = async (db: Db): Promise<RunState | null> =>
    (await db.getWeekItem(USER, '2026-46'))?.run ?? null;

  it('creates once, reads back, and sets or removes fields', async () => {
    const { fake, db } = makeDb();
    expect(await getRun(db)).toBeNull();
    expect(await db.createWeek(USER, run())).toBe(true);
    expect(await db.createWeek(USER, run({ weeklyXp: 99 }))).toBe(false);
    expect(await getRun(db)).toEqual(run());

    expect(await db.saveWeek(USER, '2026-46', {}, { act: 'raid', clearedActs: ['scout'] })).toBe(
      true,
    );
    expect(await getRun(db)).toMatchObject({ act: 'raid', clearedActs: ['scout'] });

    expect(await db.saveWeek(USER, '2026-46', {}, { act: null })).toBe(true);
    expect((await getRun(db))?.act).toBeNull();
    expect(fake.snapshot()[0]).not.toHaveProperty('act');
    auditSchema(fake);
  });

  it('does not create a week by updating it', async () => {
    const { fake, db } = makeDb();
    expect(await db.saveWeek(USER, '2026-46', {}, { act: 'raid' })).toBe(false);
    expect(fake.size).toBe(0);
  });

  it('stores the shop stock verbatim', async () => {
    const { db } = makeDb();
    const shop: RunState['shop'] = {
      charms: [
        {
          item: { id: 'duck', name: 'Rubber Duck', rarity: 'common', power: 0.25 },
          price: 40,
          sold: false,
        },
      ],
      packs: [{ item: 'charm', price: 100, sold: true }],
      voucher: null,
      rerolls: 1,
    };
    await db.createWeek(USER, run({ shop }));
    expect((await getRun(db))?.shop).toEqual(shop);
  });
});

describe('run-layer profile fields', () => {
  async function profile() {
    const made = makeDb();
    await made.db.upsertProfileOnLogin({
      id: USER,
      login: 'Octo-Cat',
      installations: [],
      nowMs: NOW,
    });
    return made;
  }

  it('starts a new profile with no Renown, the starter deck and nothing else', async () => {
    const { db } = await profile();
    expect(await db.getProfile(USER)).toMatchObject({
      renown: 0,
      vocation: 'Journeyman',
      vouchers: [],
      deck: starterDeck(),
      cosmetics: [],
      charms: [],
      repoMerges: {},
      mogulBag: [],
      mogulBenched: null,
      mogulBoardWeek: null,
      runWeek: null,
      history: [],
      kills: {},
      firstSeen: {},
      weekState: null,
      version: 0,
    });
  });

  it('saves absolute values under the version it read, and bumps it', async () => {
    const { fake, db } = await profile();
    await db.saveProfile(USER, 0, {
      gold: 120,
      renown: 2,
      vocation: 'Warden',
      vouchers: ['overclock'],
      charms: [rubberDuck],
      cosmetics: ['cosmetic-tiny-rocket'],
      repoMerges: { '424242': 3 },
      mogulBag: ['founder', 'hoodie'],
      mogulBenched: { charm: rubberDuck, weekKey: '2026-46' },
      mogulBoardWeek: '2026-46',
      runWeek: '2026-46',
      history: [10, 20],
      kills: { 'merge-goblin': 4 },
      firstSeen: { 'merge-goblin': '2026-11-09T12:00:00.000Z' },
      weekState: {
        week: '2026-46',
        pledgeProgress: { strike: 2 },
        pledgesCompleted: ['tidy'],
        mogulChain: 3,
        loadedDiceUsed: true,
      },
    });
    expect(await db.getProfile(USER, true)).toMatchObject({
      gold: 120,
      renown: 2,
      vocation: 'Warden',
      vouchers: ['overclock'],
      charms: [rubberDuck],
      cosmetics: ['cosmetic-tiny-rocket'],
      repoMerges: { '424242': 3 },
      mogulBag: ['founder', 'hoodie'],
      mogulBenched: { charm: rubberDuck, weekKey: '2026-46' },
      mogulBoardWeek: '2026-46',
      runWeek: '2026-46',
      history: [10, 20],
      kills: { 'merge-goblin': 4 },
      firstSeen: { 'merge-goblin': '2026-11-09T12:00:00.000Z' },
      weekState: {
        week: '2026-46',
        pledgeProgress: { strike: 2 },
        pledgesCompleted: ['tidy'],
        mogulChain: 3,
        loadedDiceUsed: true,
      },
      version: 1,
    });

    // A stale version is a conflict and writes nothing; so is a failing extra condition.
    await expect(db.saveProfile(USER, 0, { gold: 1 })).rejects.toThrow(VersionConflictError);
    await expect(
      db.saveProfile(
        USER,
        1,
        { gold: 1 },
        { expression: '#r <> :r', names: { '#r': 'run_week' }, values: { ':r': '2026-46' } },
      ),
    ).rejects.toThrow(VersionConflictError);
    expect((await db.getProfile(USER, true))?.gold).toBe(120);

    // Null removes the optional attributes.
    await db.saveProfile(USER, 1, { mogulBenched: null, mogulBoardWeek: null });
    expect(fake.peek('USER#1001001', 'PROFILE')).not.toHaveProperty('mogul_benched');
    expect(fake.peek('USER#1001001', 'PROFILE')).not.toHaveProperty('mogul_board_week');
    auditSchema(fake);
  });

  it('applies a score with extra absolute fields in the same guarded write', async () => {
    const { db } = await profile();
    await db.applyScore(USER, 0, {
      xp: 100,
      skillXp: { ...emptySkillXp(), smithing: 100 },
      gold: 7,
      level: 1,
      counters: { streakWeeks: 2 },
      patch: { repoMerges: { '5': 1 }, kills: { 'merge-goblin': 1 } },
    });
    expect(await db.getProfile(USER, true)).toMatchObject({
      xp: 100,
      gold: 7,
      streakWeeks: 2,
      repoMerges: { '5': 1 },
      kills: { 'merge-goblin': 1 },
      version: 1,
    });
    await expect(
      db.applyScore(USER, 0, {
        xp: 1,
        skillXp: emptySkillXp(),
        gold: 0,
        level: 1,
        counters: {},
        patch: { repoMerges: { '5': 2 } },
      }),
    ).rejects.toThrow(VersionConflictError);
    expect((await db.getProfile(USER, true))?.repoMerges).toEqual({ '5': 1 });
  });

  it('adds a payout without a guard and bumps the version', async () => {
    const { db } = await profile();
    await db.applyScore(USER, 0, {
      xp: 0,
      skillXp: emptySkillXp(),
      gold: 10,
      level: 1,
      counters: {},
    });
    await db.addPayout(USER, { gold: 25, renown: 1 });
    await db.addPayout(USER, { gold: 0, renown: 0 });
    expect(await db.getProfile(USER, true)).toMatchObject({ gold: 35, renown: 1, version: 3 });
  });

  it('credits a payout only to a profile that exists: a deleted player does not come back with gold', async () => {
    const { fake, db } = makeDb();
    expect(await db.addPayout(USER, { gold: 25, renown: 1 })).toBe('gone');
    expect(await db.addPayout(USER, { gold: 25, renown: 1 }, '2026-46:scout')).toBe('gone');
    expect(fake.size).toBe(0);

    await db.upsertProfileOnLogin({ id: USER, login: 'octo', installations: [], nowMs: NOW });
    expect(await db.addPayout(USER, { gold: 25, renown: 1 })).toBe('paid');
    await db.deleteUser(USER);
    expect(await db.addPayout(USER, { gold: 25, renown: 1 })).toBe('gone');
    expect(await db.getProfile(USER, true)).toBeNull();
    expect(fake.size).toBe(0);
  });

  it('pays an Act clear once: its name is recorded with the payout, and a repeat finds it there', async () => {
    const { fake, db } = makeDb();
    await db.upsertProfileOnLogin({ id: USER, login: 'octo', installations: [], nowMs: NOW });
    expect(await db.addPayout(USER, { gold: 20, renown: 0 }, '2026-46:scout')).toBe('paid');
    expect(await db.addPayout(USER, { gold: 20, renown: 0 }, '2026-46:scout')).toBe('already');
    expect(await db.addPayout(USER, { gold: 30, renown: 0 }, '2026-46:raid')).toBe('paid');
    expect(await db.getProfile(USER, true)).toMatchObject({
      gold: 50,
      actsPaid: ['2026-46:raid', '2026-46:scout'],
    });
    auditSchema(fake);
  });

  it('lists every profile id through the GSI, page by page', async () => {
    const { db } = makeDb();
    for (const id of [3, 1, 2, 4]) {
      await db.upsertProfileOnLogin({
        id,
        login: 'player-' + String(id),
        installations: [],
        nowMs: NOW,
      });
    }
    const found: number[] = [];
    for await (const id of db.scanProfileIds(3)) {
      found.push(id);
    }
    expect(found.sort()).toEqual([1, 2, 3, 4]);
  });

  it('stores a Combat Log row that belongs to no pull request', async () => {
    const { fake, db } = await profile();
    const full = eventRow({
      kind: 'weekly_streak',
      skill: 'endurance',
      monster: null,
      deliveryId: 'streak-2026-47',
    });
    delete full.repoId;
    delete full.repoPrivate;
    delete full.prNumber;
    await db.putEvent(full);
    const { rows } = await db.listEvents(USER, { limit: 5 });
    expect(rows[0]).toMatchObject({ kind: 'weekly_streak', skill: 'endurance' });
    expect(rows[0]).not.toHaveProperty('repoId');
    expect(rows[0]).not.toHaveProperty('prNumber');
    expect(
      fake.peek('USER#1001001', 'EVT#2026-11-09T12:00:00.000Z#streak-2026-47'),
    ).not.toHaveProperty('repo_id');
  });
});

describe('week items', () => {
  const baseRun = (): RunState => ({
    weekKey: '2026-46',
    act: 'scout',
    clearedActs: [],
    weeklyXp: 0,
    targets: { scout: 1200, raid: 2000, boss: 3000 },
    mogul: 'rocket-man',
    hand: [],
    played: [],
    shopSeed: 1,
    shop: null,
  });

  it('starts at version 0 with no request ids, counters, free pack or offer', async () => {
    const { db } = makeDb();
    await db.createWeek(USER, baseRun());
    expect(await db.getWeekItem(USER, '2026-46')).toEqual({
      run: baseRun(),
      version: 0,
      requestIds: [],
      pending: {},
      merges: 0,
      reviews: 0,
      freePack: null,
      legendary: null,
    });
    expect(await db.getWeekItem(USER, '2026-47')).toBeNull();
  });

  it('saves only under the version (and the act) it was read at, bumping the version', async () => {
    const { fake, db } = makeDb();
    await db.createWeek(USER, baseRun());
    expect(
      await db.saveWeek(USER, '2026-46', { version: 0 }, { requestIds: ['a'], freePack: 'pledge' }),
    ).toBe(true);
    expect(await db.saveWeek(USER, '2026-46', { version: 0 }, { requestIds: ['b'] })).toBe(false);
    expect(await db.getWeekItem(USER, '2026-46')).toMatchObject({
      version: 1,
      requestIds: ['a'],
      freePack: 'pledge',
    });

    // The act-clear claim: conditional on the act, and a null act removes the attribute.
    expect(await db.saveWeek(USER, '2026-46', { act: 'raid' }, { act: 'boss' })).toBe(false);
    expect(
      await db.saveWeek(USER, '2026-46', { act: 'scout' }, { act: null, legendary: rubberDuck }),
    ).toBe(true);
    expect(fake.peek('USER#1001001', 'WEEK#2026-46')).not.toHaveProperty('act');
    expect((await db.getWeekItem(USER, '2026-46'))?.legendary).toEqual(rubberDuck);
    // There is no such week to save to.
    expect(await db.saveWeek(USER, '2026-99', { version: 0 }, { requestIds: [] })).toBe(false);
    auditSchema(fake);
  });

  it('adds XP and the streak counters atomically and returns the week', async () => {
    const { db } = makeDb();
    await db.createWeek(USER, baseRun());
    const merged = await db.addWeekCredit(USER, '2026-46', { xp: 700, merge: true, review: false });
    expect(merged).toMatchObject({ run: { weeklyXp: 700 }, merges: 1, reviews: 0, version: 0 });
    const reviewed = await db.addWeekCredit(USER, '2026-46', {
      xp: 90,
      merge: false,
      review: true,
    });
    expect(reviewed).toMatchObject({ run: { weeklyXp: 790 }, merges: 1, reviews: 1 });
    expect(
      await db.addWeekCredit(USER, '2026-47', { xp: 5, merge: false, review: false }),
    ).toBeNull();
  });
});

describe('schema guard', () => {
  it('fails on an extra attribute on a PR# item, before anything is sent', async () => {
    const { fake, db } = makeDb();
    await expect(
      db.put('PR', prMetaKey(424242, 17), { repo_id: 424242, title: 'Fix the login bug' }),
    ).rejects.toThrow(SchemaViolationError);
    await expect(
      db.update('PR', prMetaKey(424242, 17), { set: { merged: true, body: 'secret' } }),
    ).rejects.toThrow(/body/);
    await expect(
      db.update('PR', prMetaKey(424242, 17), { add: { sync_count: 1 }, remove: ['file_paths'] }),
    ).rejects.toThrow(SchemaViolationError);
    expect(fake.calls).toHaveLength(0);
    expect(fake.size).toBe(0);
  });

  it('fails on an extra attribute on an EVT# item and on every other item type', async () => {
    const { fake, db } = makeDb();
    const key = profileKey(USER);
    for (const kind of Object.keys(ALLOWED_ATTRIBUTES) as (keyof typeof ALLOWED_ATTRIBUTES)[]) {
      await expect(db.put(kind, key, { comment_text: 'hello' })).rejects.toThrow(
        SchemaViolationError,
      );
      await expect(db.update(kind, key, { set: { pr_title: 'x' } })).rejects.toThrow(
        SchemaViolationError,
      );
      await expect(db.update(kind, key, { deleteFrom: { diff: new Set([1]) } })).rejects.toThrow(
        SchemaViolationError,
      );
    }
    expect(fake.calls).toHaveLength(0);
  });

  it('rejects undefined and non-finite values with a clear error', async () => {
    const { fake, db } = makeDb();
    await expect(db.put('STATE', profileKey(1), { ttl: undefined })).rejects.toThrow(TypeError);
    await expect(db.put('STATE', profileKey(1), { ttl: Number.NaN })).rejects.toThrow(TypeError);
    expect(fake.calls).toHaveLength(0);
  });

  it('allows exactly the attributes of Requirements 3.1 and 3.2 on PR and review items', () => {
    expect([...ALLOWED_ATTRIBUTES.PR].sort()).toEqual(
      [
        'installation_id',
        'repo_id',
        'repo_private',
        'pr_number',
        'author_id',
        'opened_at',
        'merged_at',
        'closed_at',
        'merged',
        'merged_by_id',
        'additions',
        'deletions',
        'changed_files',
        'commits',
        'review_round_count',
        'sync_count',
        'draft',
        'base_ref_is_default',
        // Bookkeeping, not a fact: the deliveries that added to the two counters.
        'counted',
      ].sort(),
    );
    expect([...ALLOWED_ATTRIBUTES.REVIEW].sort()).toEqual(
      [
        'pr_key',
        'reviewer_id',
        'reviewer_is_bot',
        'state',
        'submitted_at',
        'inline_comment_count',
        // Bookkeeping, not facts: the deliveries counted on a reviewer's record, under each cap.
        'counted',
        'counted_decisions',
        'counted_comments',
      ].sort(),
    );
    for (const forbidden of [
      'title',
      'body',
      'comment',
      'path',
      'diff',
      'repo_name',
      'login',
      'name',
    ]) {
      expect(ALLOWED_ATTRIBUTES.PR).not.toContain(forbidden);
      expect(ALLOWED_ATTRIBUTES.EVENT).not.toContain(forbidden);
      expect(ALLOWED_ATTRIBUTES.REVIEW).not.toContain(forbidden);
    }
  });

  it('allows exactly the run-layer attributes on PROFILE and WEEK items', () => {
    expect([...ALLOWED_ATTRIBUTES.PROFILE].sort()).toEqual(
      [
        'login',
        'created',
        'installations',
        'xp',
        'xp_smithing',
        'xp_vigilance',
        'xp_oratory',
        'xp_endurance',
        'level',
        'gold',
        'opens_day',
        'opens_count',
        'daily_first_day',
        'streak_weeks',
        'version',
        'GSI1PK',
        'GSI1SK',
        'renown',
        'vocation',
        'vouchers',
        'deck',
        'cosmetics',
        'charms',
        'repo_merges',
        'mogul_bag',
        'mogul_benched',
        'mogul_board_week',
        'run_week',
        'history',
        'kills',
        'first_seen',
        'wk_week',
        'wk_progress',
        'wk_completed',
        'wk_chain',
        'wk_dice',
        // The depth layers (task 22).
        'satchel',
        'expedition',
        'inventory',
        'gear',
        'pets',
        'charm_packs',
        'forge',
        'feats_unlocked',
        'titles',
        'pinned_feats',
        'feat_counters',
        'old_coin',
        'tz_offset',
        'badge_public',
        // Commit markers.
        'applied_requests',
        'credited',
        'acts_paid',
      ].sort(),
    );
    expect([...ALLOWED_ATTRIBUTES.EXPEDITION].sort()).toEqual(
      [
        'region',
        'hours',
        'forage',
        'sent_at',
        'returns_at',
        'seed',
        'provisions_paid',
        'pack_bonus',
        'collected',
        'collected_at',
        'loot',
      ].sort(),
    );
    expect([...ALLOWED_ATTRIBUTES.JOB].sort()).toEqual(
      [
        'recipe',
        'station',
        'started_at',
        'done_at',
        'seed',
        'piece',
        'collected',
        'collected_at',
        'output',
      ].sort(),
    );
    expect([...ALLOWED_ATTRIBUTES.FEAT].sort()).toEqual(['unlocked_at', 'delivery_id'].sort());
    expect([...ALLOWED_ATTRIBUTES.WEEK].sort()).toEqual(
      [
        'week_key',
        'act',
        'cleared_acts',
        'weekly_xp',
        'targets',
        'mogul',
        'hand',
        'played',
        'shop_seed',
        'shop',
        'version',
        'request_ids',
        'merges',
        'reviews',
        'free_pack',
        'legendary',
        'pending',
        'credited',
      ].sort(),
    );
    // Game state is ids, counts and timestamps: never text from a pull request.
    for (const kind of ['PROFILE', 'WEEK', 'EXPEDITION', 'JOB', 'FEAT'] as const) {
      for (const forbidden of ['title', 'body', 'comment', 'path', 'diff', 'repo_name', 'branch']) {
        expect(ALLOWED_ATTRIBUTES[kind]).not.toContain(forbidden);
      }
    }
  });

  it('assertItemAllowed accepts key attributes and rejects unknown ones', () => {
    expect(() => assertItemAllowed('STATE', { PK: 'STATE#x', SK: 'META', ttl: 1 })).not.toThrow();
    expect(() => assertItemAllowed('STATE', { PK: 'STATE#x', SK: 'META', token: 'x' })).toThrow(
      SchemaViolationError,
    );
  });
});

describe('a throttled DynamoDB call', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /**
   * The real client over a wire that is throttled `throttles` times and then answers, with the SDK's waits
   * on fake timers and every one as long as it can be.
   */
  async function read(throttles: number) {
    let calls = 0;
    const client = createDynamoClient({
      region: 'us-east-1',
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
      requestHandler: {
        handle: () => {
          calls += 1;
          const throttled = calls <= throttles;
          const body = throttled
            ? {
                __type: 'com.amazonaws.dynamodb.v20120810#ProvisionedThroughputExceededException',
                message: 'The level of configured provisioned throughput was exceeded.',
              }
            : {};
          return Promise.resolve({
            response: {
              statusCode: throttled ? 400 : 200,
              headers: {},
              body: Readable.from([Buffer.from(JSON.stringify(body))]),
            },
          });
        },
      },
    });
    // Only the waits are faked: the client also does real asynchronous work between them.
    vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    let waited = 0;
    let settled = false;
    const outcome = client
      .send(new GetItemCommand({ TableName: 't', Key: { PK: { S: 'a' }, SK: { S: 'b' } } }))
      .then(
        () => 'answered',
        (error: unknown) => (error as Error).name,
      )
      .finally(() => {
        waited = Date.now() - NOW;
        settled = true;
      });
    while (!settled) {
      await new Promise((done) => setImmediate(done));
      await vi.advanceTimersToNextTimerAsync();
    }
    return { outcome: await outcome, calls, waited };
  }

  it('is tried again until the table answers', async () => {
    const got = await read(DYNAMODB_MAX_ATTEMPTS - 1);
    expect(got).toMatchObject({ outcome: 'answered', calls: 5 });
    // 500 + 1,000 + 2,000 + 4,000 ms at the very most.
    expect(got.waited).toBeGreaterThan(7_400);
    expect(got.waited).toBeLessThan(7_500);
  });

  it('is given up after five tries', async () => {
    expect(await read(Infinity)).toMatchObject({
      outcome: 'ProvisionedThroughputExceededException',
      calls: DYNAMODB_MAX_ATTEMPTS,
    });
  });
});
