/**
 * What the game keeps about pull requests and says about what it did not score (Requirements 2.6, 3.7, 13):
 * the pointers and expiry of the shared `PR#` records, a deletion that takes the player's id off every one
 * of them, the export of those records, the zero-XP Combat Log rows, and last week's summary.
 */
import { CAPS, charmDefinition, makeCharm } from '@mergescape/shared';
import { describe, expect, it, vi } from 'vitest';
import type { LogResponse, MeResponse } from '../src/api-types';
import {
  DELETED_ACTOR_ID,
  PR_REFRESH_SECONDS,
  PR_TTL_SECONDS,
  prExpiry,
  prRefreshDue,
} from '../src/db';
import { apiRequest } from './api-harness';
import { DAY, makeGame, playLife } from './game-harness';
import type { Game } from './game-harness';
import { START } from './harness';
import { auditSchema, itemsWithPrefix } from './support';
import { AUTHOR_ID, fixtureDelivery, MERGER_ID, REPO_ID, REVIEWER_ID } from './webhooks';

const LOGINS: Record<number, string> = {
  [AUTHOR_ID]: 'octo-cat',
  [REVIEWER_ID]: 'rev-iewer',
  [MERGER_ID]: 'mer-ger',
};

function renumber(number: number) {
  return (payload: Record<string, unknown>): void => {
    if (typeof payload.number === 'number') {
      payload.number = number;
    }
    (payload.pull_request as Record<string, unknown>).number = number;
  };
}

async function deliverAll(game: Game, fixtures: string[], number: number): Promise<void> {
  for (const fixture of fixtures) {
    const result = await game.deliver(fixtureDelivery(fixture, renumber(number)));
    expect(result.statusCode).toBe(200);
  }
}

/** The author opens PR `number` and merges it themselves: nobody else is on it. */
const playSolo = (game: Game, number: number): Promise<void> =>
  deliverAll(game, ['pull_request.opened', 'pull_request.closed.merged-by-author'], number);

/** Three signed-in players, PR 17 with all of them on it, and PR 18 with only the author. */
async function populated(): Promise<Game> {
  const game = makeGame();
  for (const id of [AUTHOR_ID, REVIEWER_ID, MERGER_ID]) {
    await game.signIn(id, undefined, LOGINS[id]);
  }
  await playLife(game, 17);
  await playSolo(game, 18);
  return game;
}

const nowSeconds = (game: Game): number => Math.floor(game.clock.now / 1000);

/** Every `PR#` item as JSON text, sets as arrays. */
function prText(game: Game): string {
  return JSON.stringify(
    game.fake.snapshot().filter((item) => String(item.PK).startsWith('PR#')),
    (_key, value: unknown) => (value instanceof Set ? [...value] : value),
  );
}

/** True when the id appears anywhere on a `PR#` item: a field, a set or a sort key. */
const mentions = (game: Game, id: number): boolean =>
  new RegExp(`(?<!\\d)${String(id)}(?!\\d)`).test(prText(game));

const pr = (game: Game, number: number) =>
  game.fake.snapshot().filter((item) => item.PK === `PR#${REPO_ID}#${String(number)}`);
const metaOf = (game: Game, number: number) => pr(game, number).find((item) => item.SK === 'META');
/** `POST /delete`: it answers 204 with no body, which the game harness's JSON reader cannot take. */
async function remove(game: Game, userId = AUTHOR_ID): Promise<{ status: number }> {
  const result = await game.api({
    ...apiRequest({ method: 'POST', path: '/delete', token: await game.token(userId) }),
    body: JSON.stringify({ requestId: 'delete-00000001', confirmLogin: LOGINS[userId] }),
  });
  return { status: result.statusCode ?? 0 };
}

describe('pointers and expiry of the shared PR records', () => {
  it('writes each signed-in player one pointer per PR, with the id on the record, and no more', async () => {
    const game = await populated();
    for (const id of [AUTHOR_ID, REVIEWER_ID, MERGER_ID]) {
      const pointers = itemsWithPrefix(game.fake, `USER#${id}`).filter((item) =>
        String(item.SK).startsWith('PRREF#'),
      );
      expect(pointers.map((item) => item.SK)).toEqual(
        id === AUTHOR_ID ? [`PRREF#${REPO_ID}#17`, `PRREF#${REPO_ID}#18`] : [`PRREF#${REPO_ID}#17`],
      );
    }
    expect(metaOf(game, 17)?.ref_ids).toEqual(new Set([AUTHOR_ID, REVIEWER_ID, MERGER_ID]));
    expect(metaOf(game, 18)?.ref_ids).toEqual(new Set([AUTHOR_ID]));

    // Further events on the PR add no pointer and refresh nothing: nothing is written for a pointer.
    const before = game.fake.calls.length;
    await deliverAll(game, ['pull_request.synchronize'], 17);
    const writes = game.fake.calls
      .slice(before)
      .filter((call) => JSON.stringify(call.input.Key ?? call.input.Item ?? '').includes('PRREF#'));
    expect(writes).toEqual([]);
    auditSchema(game.fake);
  });

  it('gives the PR item, its reviews and the pointers a ttl a year past the last event', async () => {
    const game = await populated();
    const ttl = (item: { ttl?: unknown } | undefined): number => Number(item?.ttl);
    const at = nowSeconds(game);
    for (const item of [...pr(game, 17), ...itemsWithPrefix(game.fake, `USER#${REVIEWER_ID}`)]) {
      if (String(item.PK).startsWith('PR#') || String(item.SK).startsWith('PRREF#')) {
        expect(ttl(item), `${String(item.PK)} ${String(item.SK)}`).toBeGreaterThanOrEqual(
          at - 600 + PR_TTL_SECONDS,
        );
        expect(ttl(item)).toBeLessThanOrEqual(at + PR_TTL_SECONDS + PR_REFRESH_SECONDS);
      }
    }
    // Combat Log rows keep their 90 days.
    const row = itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`).find((item) =>
      String(item.SK).startsWith('EVT#'),
    );
    expect(Number(row?.ttl) - at).toBeLessThan(91 * 86_400);
  });

  it('refreshes them at most once a month, all together, and the sweep then spares them', async () => {
    const game = await populated();
    const first = Number(metaOf(game, 17)?.ttl);
    // Within the month a later event leaves the ttl of every record alone.
    game.clock.now += 10 * DAY;
    await deliverAll(game, ['pull_request.synchronize'], 17);
    expect(Number(metaOf(game, 17)?.ttl)).toBe(first);
    // Past a month it is renewed on the PR item, the review, the inline record and the pointers.
    game.clock.now += 25 * DAY;
    await deliverAll(game, ['pull_request.synchronize'], 17);
    const renewed = Number(metaOf(game, 17)?.ttl);
    expect(renewed).toBeGreaterThan(first + 30 * 86_400);
    for (const item of pr(game, 17)) {
      expect(Number(item.ttl), String(item.SK)).toBe(renewed);
    }
    for (const id of [AUTHOR_ID, REVIEWER_ID, MERGER_ID]) {
      const pointer = itemsWithPrefix(game.fake, `USER#${id}`).find(
        (item) => item.SK === `PRREF#${REPO_ID}#17`,
      );
      expect(Number(pointer?.ttl)).toBe(renewed);
    }
    // 364 days after the last event nothing is swept; once it is over a year and a month, everything is.
    game.fake.expireTtl(nowSeconds(game) + 364 * 86_400);
    expect(pr(game, 17).length).toBeGreaterThan(0);
    game.fake.expireTtl(nowSeconds(game) + PR_TTL_SECONDS + PR_REFRESH_SECONDS + 1);
    expect(pr(game, 17)).toEqual([]);
    expect(
      itemsWithPrefix(game.fake, `USER#${REVIEWER_ID}`).some((item) =>
        String(item.SK).startsWith('PRREF#'),
      ),
    ).toBe(false);
  });

  it('says when a refresh is due', () => {
    expect(prRefreshDue(null, START)).toBe(true);
    expect(prRefreshDue(prExpiry(START), START + 29 * DAY)).toBe(false);
    expect(prRefreshDue(prExpiry(START), START + 31 * DAY)).toBe(true);
  });

  it('treats an item past its ttl and not yet swept like any other: read, written, deleted', async () => {
    const game = await populated();
    // The sweep has not run: every item is still readable, whatever its ttl says.
    game.clock.now += 400 * DAY;
    expect((await game.db.getPR(REPO_ID, 17)).meta?.ttl).toBeLessThan(nowSeconds(game));
    expect((await game.db.getPR(REPO_ID, 17)).reviews).toHaveLength(1);
    // A new event on it renews the whole record, the pointers included.
    await deliverAll(game, ['pull_request.synchronize'], 17);
    expect(Number(metaOf(game, 17)?.ttl)).toBeGreaterThan(nowSeconds(game));
    // And a deletion removes the author from it whether or not it had expired.
    expect((await remove(game)).status).toBe(204);
    expect(mentions(game, AUTHOR_ID)).toBe(false);
  });
});

describe('deleting a player takes their id off every PR record', () => {
  it('deletes the records nobody else is on and scrubs the shared ones, with the pointers alone to find them', async () => {
    const game = await populated();
    // The Combat Log rows have expired (90 days); the PR records have not (a year).
    game.fake.expireTtl(nowSeconds(game) + 100 * 86_400);
    expect(
      itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`).filter((item) =>
        String(item.SK).startsWith('EVT#'),
      ),
    ).toEqual([]);

    expect((await remove(game)).status).toBe(204);
    expect(itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`)).toEqual([]);
    // PR 18 had only the author on it: gone, with its reviews. PR 17 stays for the others.
    expect(pr(game, 18)).toEqual([]);
    expect(metaOf(game, 17)).toMatchObject({
      author_id: DELETED_ACTOR_ID,
      merged_by_id: MERGER_ID,
      merged: true,
    });
    expect(metaOf(game, 17)?.ref_ids).toEqual(new Set([REVIEWER_ID, MERGER_ID]));
    expect(pr(game, 17).filter((item) => String(item.SK).startsWith('REVIEW#'))).toHaveLength(1);
    expect(mentions(game, AUTHOR_ID)).toBe(false);
    // The others' own records are untouched.
    expect(
      itemsWithPrefix(game.fake, `USER#${REVIEWER_ID}`).some((item) => item.SK === 'PROFILE'),
    ).toBe(true);
    auditSchema(game.fake);
  });

  it("removes a reviewer's review and inline records from a PR that others are on", async () => {
    const game = await populated();
    expect(mentions(game, REVIEWER_ID)).toBe(true);
    expect((await remove(game, REVIEWER_ID)).status).toBe(204);
    expect(mentions(game, REVIEWER_ID)).toBe(false);
    const left = pr(game, 17).map((item) => String(item.SK));
    expect(left).toEqual(['META']);
    expect(metaOf(game, 17)).toMatchObject({ author_id: AUTHOR_ID, merged_by_id: MERGER_ID });
  });

  it('keeps the shared facts for the others, and never lets the neutral id match or credit anyone', async () => {
    const game = await populated();
    expect((await remove(game)).status).toBe(204);
    // Another event on the PR from someone who is signed in does not bring the author's id back.
    await deliverAll(game, ['pull_request.synchronize', 'pull_request_review.commented'], 17);
    expect(metaOf(game, 17)?.author_id).toBe(DELETED_ACTOR_ID);
    expect(mentions(game, AUTHOR_ID)).toBe(false);
    // A deleted id is negative: no webhook actor (a non-negative id) can ever equal it, and it has no profile.
    expect(DELETED_ACTOR_ID).toBeLessThan(0);
    expect(await game.db.getProfile(DELETED_ACTOR_ID).catch(() => 'rejected')).toBe('rejected');
    // The merge of a PR whose author was deleted credits only the people who are on it.
    const before = (await game.get('/me', MERGER_ID)).body as unknown as MeResponse;
    await deliverAll(game, ['pull_request.closed.merged'], 17);
    const after = (await game.get('/me', MERGER_ID)).body as unknown as MeResponse;
    expect(after.xp).toBeGreaterThanOrEqual(before.xp);
    expect((await game.get('/me', AUTHOR_ID)).status).toBe(404);
  });

  it('can be repeated after a failure part-way, and a second delete changes nothing', async () => {
    const game = await populated();
    let failed = false;
    game.intercept.api = (input) => {
      const requests = (input as { RequestItems?: Record<string, unknown[]> }).RequestItems;
      if (requests && !failed) {
        failed = true;
        throw new Error('the Lambda was killed');
      }
    };
    await expect(game.db.deleteUser(AUTHOR_ID)).rejects.toThrow('killed');
    game.intercept.api = undefined;
    // The first step (the PR records) was done before it died, and the profile and pointers are still there.
    expect(itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`).length).toBeGreaterThan(0);
    expect(metaOf(game, 17)?.author_id).toBe(DELETED_ACTOR_ID);

    expect((await remove(game)).status).toBe(204);
    const snapshot = JSON.stringify(game.fake.snapshot());
    expect((await remove(game)).status).toBe(204);
    expect(JSON.stringify(game.fake.snapshot())).toBe(snapshot);
    expect(mentions(game, AUTHOR_ID)).toBe(false);
    expect(itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`)).toEqual([]);
  });

  it('is safe against an event that arrives while the delete runs', async () => {
    const game = await populated();
    let raced = false;
    game.intercept.api = async (input) => {
      const requests = (
        input as { RequestItems?: Record<string, { DeleteRequest: { Key: { SK: string } } }[]> }
      ).RequestItems;
      const deletesProfile = Object.values(requests ?? {})
        .flat()
        .some((request) => request.DeleteRequest.Key.SK === 'PROFILE');
      if (deletesProfile && !raced) {
        raced = true;
        game.intercept.api = undefined;
        // An in-flight webhook writes the author's id back onto both records and adds a review of theirs.
        await game.db.upsertPR(
          {
            installationId: 777001,
            repoId: REPO_ID,
            number: 17,
            repoPrivate: false,
            author: { id: AUTHOR_ID, isBot: false },
            mergedBy: { id: AUTHOR_ID, isBot: false },
            openedAt: null,
            mergedAt: null,
            closedAt: null,
            merged: true,
            draft: false,
            baseRefIsDefault: true,
            stats: null,
          },
          {},
          undefined,
          { nowMs: game.clock.now, create: false, players: [AUTHOR_ID] },
        );
        await game.db.putReview(REPO_ID, 17, {
          reviewerId: AUTHOR_ID,
          reviewerIsBot: false,
          state: 'COMMENTED',
          submittedAt: '2026-11-09T12:00:00Z',
          deliveryId: 'raced-review',
        });
      }
    };
    expect((await remove(game)).status).toBe(204);
    expect(raced).toBe(true);
    expect(mentions(game, AUTHOR_ID)).toBe(false);
    expect(itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`)).toEqual([]);
  });

  it('keeps the older behaviour for records without pointers: they are found through the Combat Log', async () => {
    const game = await populated();
    // A record from before the pointers existed: no `ref_ids` and no pointer, only Combat Log rows.
    for (const item of itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`)) {
      if (String(item.SK).startsWith('PRREF#')) {
        await game.fake.send(
          new (await import('@aws-sdk/lib-dynamodb')).DeleteCommand({
            TableName: 'mergescape',
            Key: { PK: item.PK, SK: item.SK },
          }),
        );
      }
    }
    expect((await remove(game)).status).toBe(204);
    expect(pr(game, 18)).toEqual([]);
    expect(metaOf(game, 17)?.author_id).toBe(DELETED_ACTOR_ID);
  });
});

describe('the export of pull request records (Requirement 13.1)', () => {
  const exported = async (game: Game, id: number) => {
    const reply = await game.get('/export', id);
    expect(reply.status).toBe(200);
    return reply.body as unknown as {
      pullRequests: Record<string, unknown>[];
      pullRequestRefs: Record<string, unknown>[];
    };
  };

  it("holds the author's records with 'you', the facts, and nobody else's id", async () => {
    const game = await populated();
    const body = await exported(game, AUTHOR_ID);
    expect(body.pullRequests.map((record) => record.prNumber)).toEqual([17, 18].sort());
    const shared = body.pullRequests.find((record) => record.prNumber === 17);
    expect(shared).toMatchObject({
      repoId: REPO_ID,
      author: 'you',
      mergedBy: 'someone_else',
      merged: true,
      yourReviews: [],
      yourInlineComments: 0,
    });
    expect(Object.keys(shared ?? {})).not.toContain('ref_ids');
    const text = JSON.stringify(body);
    for (const other of [REVIEWER_ID, MERGER_ID]) {
      expect(text).not.toMatch(new RegExp(`(?<!\\d)${String(other)}(?!\\d)`));
    }
    expect(body.pullRequestRefs).toHaveLength(2);
  });

  it("holds only the reviewer's own reviews and comment count, and calls the author someone else", async () => {
    const game = await populated();
    const body = await exported(game, REVIEWER_ID);
    expect(body.pullRequests).toHaveLength(1);
    expect(body.pullRequests[0]).toMatchObject({
      prNumber: 17,
      author: 'someone_else',
      mergedBy: 'someone_else',
      yourReviews: [{ state: 'APPROVED' }],
      yourInlineComments: 1,
    });
    const text = JSON.stringify(body.pullRequests);
    for (const other of [AUTHOR_ID, MERGER_ID]) {
      expect(text).not.toMatch(new RegExp(`(?<!\\d)${String(other)}(?!\\d)`));
    }
  });

  it('finds a record older than the pointers through the Combat Log, and leaves out one the player is not on', async () => {
    const game = await populated();
    const { DeleteCommand } = await import('@aws-sdk/lib-dynamodb');
    for (const item of itemsWithPrefix(game.fake, `USER#${REVIEWER_ID}`)) {
      if (String(item.SK).startsWith('PRREF#')) {
        await game.fake.send(
          new DeleteCommand({ TableName: 'mergescape', Key: { PK: item.PK, SK: item.SK } }),
        );
      }
    }
    expect(
      (await exported(game, REVIEWER_ID)).pullRequests.map((record) => record.prNumber),
    ).toEqual([17]);
    // A pointer to a record the player's id is not on (a zero-XP claim) exports nothing.
    await game.db.noteZero(REVIEWER_ID, REPO_ID, 18, 'cap', game.clock.now);
    expect(
      (await exported(game, REVIEWER_ID)).pullRequests.map((record) => record.prNumber),
    ).toEqual([17]);
  });
});

describe('zero-XP Combat Log rows (Requirement 2.6)', () => {
  const log = async (game: Game, id = AUTHOR_ID) =>
    (await game.get('/log', id)).body as unknown as LogResponse;

  it('explains a draft once, and the row counts for nothing', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, undefined, LOGINS[AUTHOR_ID]);
    const before = (await game.get('/me')).body as unknown as MeResponse;
    await deliverAll(game, ['pull_request.opened.draft'], 18);
    const entries = (await log(game)).entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: 'pr_opened',
      prNumber: 18,
      skip: 'draft',
      xp: 0,
      points: 0,
      skill: null,
      breakdown: [],
    });
    const after = (await game.get('/me')).body as unknown as MeResponse;
    // Nothing moved: no XP, gold, kills, Bestiary entry, supplies or expedition.
    expect(after).toEqual(before);
    const profile = await game.db.getProfile(AUTHOR_ID, true);
    expect(profile).toMatchObject({ xp: 0, kills: {}, firstSeen: {}, dailyFirstDay: null });
    const week = await game.db.getWeekItem(AUTHOR_ID, '2026-46');
    expect(week?.run.weeklyXp).toBe(0);
    expect(week?.merges).toBe(0);
    auditSchema(game.fake);
  });

  it('leaves one row per reason per PR however many events hit the cap, and a row for each PR', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, undefined, LOGINS[AUTHOR_ID]);
    // Five PRs opened in a day score; the sixth to ninth do not, and are one row each (a PR each).
    for (let number = 101; number <= 109; number += 1) {
      await deliverAll(game, ['pull_request.opened'], number);
    }
    const entries = (await log(game)).entries;
    expect(entries.filter((entry) => entry.skip === undefined)).toHaveLength(5);
    expect(entries.filter((entry) => entry.skip === 'cap').map((entry) => entry.prNumber)).toEqual([
      109, 108, 107, 106,
    ]);
    // The same PR again (a reopen) writes no second row.
    const calls = game.fake.calls.length;
    await deliverAll(game, ['pull_request.opened'], 109);
    expect(
      game.fake.calls
        .slice(calls)
        .filter((call) => ['PutItem', 'UpdateItem'].includes(call.operation))
        .filter((call) => JSON.stringify(call.input).includes('EVT#')),
    ).toEqual([]);
    expect((await log(game)).entries.filter((entry) => entry.skip === 'cap')).toHaveLength(4);
    // The profile is what five opens made it: the capped ones changed nothing.
    const week = await game.db.getWeekItem(AUTHOR_ID, '2026-46');
    const scored = entries.filter((entry) => entry.skip === undefined);
    expect(week?.run.weeklyXp).toBe(scored.reduce((sum, entry) => sum + entry.xp, 0));
  });

  it('explains a review of your own PR', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, undefined, LOGINS[AUTHOR_ID]);
    await deliverAll(game, ['pull_request.opened'], 17);
    const asAuthor = (payload: Record<string, unknown>): void => {
      (payload.sender as Record<string, unknown>).id = AUTHOR_ID;
      ((payload.review as Record<string, unknown>).user as Record<string, unknown>).id = AUTHOR_ID;
    };
    await game.deliver(fixtureDelivery('pull_request_review.commented', asAuthor));
    await game.deliver(fixtureDelivery('pull_request_review.commented', asAuthor));
    const skipped = (await log(game)).entries.filter((entry) => entry.skip !== undefined);
    expect(skipped.map((entry) => [entry.skip, entry.kind])).toEqual([
      ['own_pr', 'review_submitted'],
    ]);
    expect((await game.db.getProfile(AUTHOR_ID))?.xp).toBeGreaterThan(0); // the open, only
  });

  it('writes nothing for someone who has not signed in, and nothing for a bot', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, undefined, LOGINS[AUTHOR_ID]);
    await game.deliver(fixtureDelivery('pull_request_review.commented-by-bot', renumber(17)));
    await game.deliver(fixtureDelivery('pull_request_review_comment.created.by-bot', renumber(17)));
    // The reviewer has not signed in: the review is a shared fact about the author's PR, and leaves no row.
    await game.deliver(fixtureDelivery('pull_request_review.approved', renumber(17)));
    expect((await log(game)).entries).toEqual([]);
    expect(itemsWithPrefix(game.fake, `USER#${REVIEWER_ID}`)).toEqual([]);
  });

  it('says no_access once per PR, flags the connection, and a sign-in clears the flag', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, [123], LOGINS[AUTHOR_ID]);
    await game.signIn(REVIEWER_ID, undefined, LOGINS[REVIEWER_ID]);
    expect(((await game.get('/me')).body as unknown as MeResponse).accessStale).toBe(false);
    await deliverAll(game, ['pull_request.opened', 'pull_request.synchronize'], 17);
    await game.deliver(fixtureDelivery('pull_request.closed.merged-by-author', renumber(17)));
    const entries = (await log(game)).entries;
    // One row per PR: the merge finds the PR already explained.
    expect(entries.map((entry) => [entry.skip, entry.kind])).toEqual([['no_access', 'pr_opened']]);
    expect(entries.every((entry) => entry.xp === 0)).toBe(true);
    const me = (await game.get('/me')).body as unknown as MeResponse;
    expect(me).toMatchObject({ accessStale: true, xp: 0 });
    // Nobody else learns of it: the reviewer's log and profile are untouched by the author's denial.
    expect((await log(game, REVIEWER_ID)).entries).toEqual([]);
    expect(((await game.get('/me', REVIEWER_ID)).body as unknown as MeResponse).accessStale).toBe(
      false,
    );
    // Signing in again reads the list again, and the notice goes.
    await game.db.upsertProfileOnLogin({
      id: AUTHOR_ID,
      login: LOGINS[AUTHOR_ID] ?? '',
      installations: [123, 777001],
      nowMs: game.clock.now,
    });
    expect(((await game.get('/me')).body as unknown as MeResponse).accessStale).toBe(false);
    // And the next event scores.
    await deliverAll(game, ['pull_request.opened'], 40);
    expect((await game.db.getProfile(AUTHOR_ID))?.xp).toBeGreaterThan(0);
  });

  it('leaves nothing for an installation that is suspended or deleted', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, undefined, LOGINS[AUTHOR_ID]);
    await game.db.setInstallationSuspended({ id: 777001, accountId: 5005005, suspended: true });
    await deliverAll(game, ['pull_request.opened'], 17);
    expect((await log(game)).entries).toEqual([]);
  });
});

describe("last week's summary", () => {
  const me = async (game: Game) => (await game.get('/me')).body as unknown as MeResponse;

  it('is absent for a new player, and summarises the week that has just closed', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, undefined, LOGINS[AUTHOR_ID]);
    await game.signIn(REVIEWER_ID, undefined, LOGINS[REVIEWER_ID]);
    expect((await me(game)).lastWeek).toBeNull();
    await playLife(game, 17);
    const week = await game.db.getWeekItem(AUTHOR_ID, '2026-46');
    game.clock.now += 7 * DAY;
    const next = await me(game);
    expect(next.lastWeek).toEqual({
      weekKey: '2026-W46',
      xp: week?.run.weeklyXp,
      actsCleared: week?.run.clearedActs.length,
      mogul: week?.run.mogul,
      bossBeaten: week?.run.clearedActs.includes('boss'),
      merges: week?.merges,
      reviews: week?.reviews,
    });
    expect(next.lastWeek?.xp).toBeGreaterThan(0);
    expect(next.lastWeek?.merges).toBe(1);
    expect(next.week?.weekKey).toBe('2026-W47');
    auditSchema(game.fake);
  });

  it('is still there for a week with no work, and gone after a longer gap', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, undefined, LOGINS[AUTHOR_ID]);
    expect((await me(game)).lastWeek).toBeNull();
    game.clock.now += 7 * DAY;
    const quiet = (await me(game)).lastWeek;
    expect(quiet).toMatchObject({ weekKey: '2026-W46', xp: 0, actsCleared: 0, bossBeaten: false });
    game.clock.now += 21 * DAY;
    expect((await me(game)).lastWeek).toBeNull();
  });
});

describe('selling a Charm while the shop is closed (F-33)', () => {
  it('pays half the price, with the shop closed, and changes nothing about the shop', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID);
    const charm = makeCharm(
      charmDefinition('lantern') as NonNullable<ReturnType<typeof charmDefinition>>,
    );
    const profile = await game.db.getProfile(AUTHOR_ID, true);
    await game.db.saveProfile(AUTHOR_ID, profile?.version ?? 0, { charms: [charm], gold: 5 });
    const closed = (await game.get('/week')).body as { shop: unknown };
    expect(closed.shop).toBeNull();
    const sold = await game.post('/shop/sell', {
      requestId: 'sell-request-001',
      charmId: 'lantern',
    });
    expect(sold.status).toBe(200);
    expect((sold.body as { me: MeResponse }).me).toMatchObject({ gold: 25, charms: [] });
    expect((sold.body as { week: { shop: unknown } }).week.shop).toBeNull();
    const again = await game.post('/shop/sell', {
      requestId: 'sell-request-002',
      charmId: 'lantern',
    });
    expect(again).toEqual({ status: 409, body: { error: 'not_held' } });
    expect(await game.db.getProfile(AUTHOR_ID)).toMatchObject({ gold: 25 });
  });
});

describe('the reviewer records that hold the per-reviewer caps', () => {
  /** The reviewer signs in; the author has not. Three approvals arrive, one more than the cap holds. */
  async function overCap(): Promise<{ game: Game; third: ReturnType<typeof fixtureDelivery> }> {
    const game = makeGame();
    await game.signIn(REVIEWER_ID, undefined, LOGINS[REVIEWER_ID]);
    await game.deliver(fixtureDelivery('pull_request.opened', renumber(17)));
    for (let i = 0; i < CAPS.decisionReviewsPerPrPerReviewer; i += 1) {
      await game.deliver(fixtureDelivery('pull_request_review.approved', renumber(17)));
    }
    const third = fixtureDelivery('pull_request_review.approved', renumber(17));
    expect((await game.deliver(third)).statusCode).toBe(200);
    return { game, third };
  }

  const inlineOf = (game: Game) => pr(game, 17).find((item) => item.SK === `INLINE#${REVIEWER_ID}`);
  const zeroRowsOf = async (game: Game) =>
    ((await game.get('/log', REVIEWER_ID)).body as unknown as LogResponse).entries.filter(
      (entry) => entry.skip !== undefined,
    );

  it('explains a review over its cap exactly when the cap refuses it, once, however often it arrives', async () => {
    const { game, third } = await overCap();
    const entries = ((await game.get('/log', REVIEWER_ID)).body as unknown as LogResponse).entries;
    expect(entries.filter((entry) => entry.skip === undefined)).toHaveLength(
      CAPS.decisionReviewsPerPrPerReviewer,
    );
    expect((await zeroRowsOf(game)).map((entry) => entry.skip)).toEqual(['cap']);
    expect(inlineOf(game)?.counted_decisions).toHaveLength(CAPS.decisionReviewsPerPrPerReviewer);

    // The same delivery again, and a fourth review: no second row, no second pointer.
    const calls = game.fake.calls.length;
    expect((await game.deliver(third)).statusCode).toBe(200);
    await game.deliver(fixtureDelivery('pull_request_review.approved', renumber(17)));
    expect(await zeroRowsOf(game)).toHaveLength(1);
    const pointers = itemsWithPrefix(game.fake, `USER#${REVIEWER_ID}`).filter((item) =>
      String(item.SK).startsWith('PRREF#'),
    );
    expect(pointers).toHaveLength(1);
    expect(pointers[0]?.noted).toEqual(new Set(['cap']));
    expect(
      game.fake.calls
        .slice(calls)
        .filter(
          (call) => JSON.stringify(call.input).includes('EVT#') && call.operation !== 'Query',
        ),
    ).toEqual([]);
    auditSchema(game.fake);
  });

  it('gives the reviewer record a ttl with the rest of the PR, though it holds no inline comment', async () => {
    const { game } = await overCap();
    const at = nowSeconds(game);
    expect(inlineOf(game)?.inline_comment_count).toBeUndefined();
    expect(Number(inlineOf(game)?.ttl)).toBeGreaterThanOrEqual(at - 600 + PR_TTL_SECONDS);
    // Each review renews it a minute later than the one before: all within one refresh period of the PR item.
    expect(Math.abs(Number(inlineOf(game)?.ttl) - Number(metaOf(game, 17)?.ttl))).toBeLessThan(600);
  });

  it("exports nothing of it but the reviewer's own review count", async () => {
    const { game } = await overCap();
    const reply = await game.get('/export', REVIEWER_ID);
    const body = reply.body as unknown as { pullRequests: Record<string, unknown>[] };
    expect(body.pullRequests).toHaveLength(1);
    expect(body.pullRequests[0]).toMatchObject({
      author: 'someone_else',
      yourInlineComments: 0,
    });
    expect(body.pullRequests[0]?.yourReviews).toHaveLength(
      CAPS.decisionReviewsPerPrPerReviewer + 1,
    );
    const text = JSON.stringify(body.pullRequests);
    expect(text).not.toContain('counted');
    expect(text).not.toContain(`"${String(AUTHOR_ID)}"`);
  });

  it('takes the reviewer record away with the reviewer, and leaves the PR facts', async () => {
    const { game } = await overCap();
    expect(inlineOf(game)).toBeDefined();
    expect((await remove(game, REVIEWER_ID)).status).toBe(204);
    expect(inlineOf(game)).toBeUndefined();
    expect(pr(game, 17).map((item) => item.SK)).toEqual(['META']);
    expect(JSON.stringify(pr(game, 17))).not.toContain(`"reviewer_id":${String(REVIEWER_ID)}`);
  });
});

/** What the code stored before expiry and pointers: no `ttl`, no `ref_ids` and no pointer. */
async function asBeforePointers(game: Game): Promise<void> {
  const { DeleteCommand, UpdateCommand } = await import('@aws-sdk/lib-dynamodb');
  for (const item of game.fake.snapshot()) {
    const sk = String(item.SK);
    if (String(item.PK).startsWith('PR#')) {
      await game.fake.send(
        new UpdateCommand({
          TableName: 'mergescape',
          Key: { PK: item.PK, SK: item.SK },
          UpdateExpression: 'REMOVE #a, #b',
          ExpressionAttributeNames: { '#a': 'ttl', '#b': 'ref_ids' },
        }),
      );
    } else if (sk.startsWith('PRREF#')) {
      await game.fake.send(
        new DeleteCommand({ TableName: 'mergescape', Key: { PK: item.PK, SK: item.SK } }),
      );
    }
  }
}

/** Make every call to the table for which `when(input, command name)` holds fail, for both Lambdas' roles. */
function failWhen(game: Game, when: (input: Record<string, unknown>, command: string) => boolean) {
  const fake = game.fake as unknown as { dispatch(...args: unknown[]): unknown };
  const real = fake.dispatch.bind(fake);
  return vi.spyOn(fake, 'dispatch').mockImplementation((command, allowed, role) => {
    const input = (command as { input?: Record<string, unknown> }).input ?? {};
    if (when(input, (command as object).constructor.name)) {
      throw new Error('throttled');
    }
    return real(command, allowed, role);
  });
}

const pointersOf = (game: Game, id: number) =>
  itemsWithPrefix(game.fake, `USER#${id}`).filter((item) => String(item.SK).startsWith('PRREF#'));

describe('records stored before expiry and pointers (Requirement 3.8)', () => {
  it('get them at the weekly rollover, and a deletion then finds them after their Combat Log rows are gone', async () => {
    const game = await populated();
    await asBeforePointers(game);
    expect(pr(game, 17).some((item) => item.ttl !== undefined)).toBe(false);
    expect(pointersOf(game, AUTHOR_ID)).toEqual([]);

    game.clock.now += 7 * DAY;
    await game.rollover();
    const at = nowSeconds(game);
    for (const item of [...pr(game, 17), ...pr(game, 18)]) {
      expect(Number(item.ttl), `${String(item.PK)} ${String(item.SK)}`).toBeGreaterThanOrEqual(
        at + PR_TTL_SECONDS - 60,
      );
    }
    // The players whose Combat Log rows name the record: the merger has none, so nothing names this one for them.
    for (const id of [AUTHOR_ID, REVIEWER_ID]) {
      expect(pointersOf(game, id).map((item) => item.SK)).toContain(`PRREF#${REPO_ID}#17`);
      expect(Number(pointersOf(game, id)[0]?.ttl)).toBeGreaterThanOrEqual(at + PR_TTL_SECONDS - 60);
    }
    expect(metaOf(game, 17)?.ref_ids).toEqual(new Set([AUTHOR_ID, REVIEWER_ID]));

    // The rows that named the records are swept; the pointers still find them.
    game.fake.expireTtl(nowSeconds(game) + 91 * 86_400);
    expect(
      itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`).some((item) =>
        String(item.SK).startsWith('EVT#'),
      ),
    ).toBe(false);
    expect((await remove(game)).status).toBe(204);
    expect(pr(game, 18)).toEqual([]);
    expect(metaOf(game, 17)?.author_id).toBe(DELETED_ACTOR_ID);
  });

  it('is done once: a second rollover writes nothing to the records, and one that fails does not stop the rollover', async () => {
    const game = await populated();
    await asBeforePointers(game);
    // A failure while repairing is logged by id and the rollover still finishes; the next one completes it.
    game.intercept.api = (input) => {
      if (String(input.Key?.PK).startsWith('PR#') && input.UpdateExpression) {
        throw new Error('throttled');
      }
    };
    const result = await game.rollover();
    expect(result.processed).toBeGreaterThan(0);
    expect(game.logs.some((line) => line.includes('rollover.backfill_failed'))).toBe(true);
    expect(game.logs.join('')).not.toMatch(/octo-cat|rev-iewer|mer-ger/);
    game.intercept.api = undefined;
    await game.rollover();
    expect(pr(game, 17).every((item) => item.ttl !== undefined)).toBe(true);

    const calls = game.fake.calls.length;
    await game.rollover();
    const writes = game.fake.calls
      .slice(calls)
      .filter((call) => ['PutItem', 'UpdateItem', 'DeleteItem'].includes(call.operation))
      .filter((call) => JSON.stringify(call.input).includes('PR#'));
    expect(writes).toEqual([]);
  });

  it('is bounded: only so many records are repaired in one go, newest first', async () => {
    const game = await populated();
    await asBeforePointers(game);
    const bounds = { examine: 10, repair: 1 };
    expect(await game.db.backfillPrRecords(AUTHOR_ID, game.clock.now, bounds)).toBe(1);
    const done = [17, 18].filter((number) => metaOf(game, number)?.ttl !== undefined);
    expect(done).toHaveLength(1);
    expect(await game.db.backfillPrRecords(AUTHOR_ID, game.clock.now, bounds)).toBe(1);
    expect(await game.db.backfillPrRecords(AUTHOR_ID, game.clock.now, bounds)).toBe(0);
  });

  it('gives a signed-in reviewer already on the record a pointer when the next event comes', async () => {
    const game = await populated();
    await asBeforePointers(game);
    await deliverAll(game, ['pull_request.synchronize'], 17);
    for (const id of [AUTHOR_ID, REVIEWER_ID]) {
      expect(pointersOf(game, id).map((item) => item.SK)).toContain(`PRREF#${REPO_ID}#17`);
    }
    expect(metaOf(game, 17)?.ref_ids).toEqual(expect.objectContaining({}));
    const listed = [...(metaOf(game, 17)?.ref_ids as Set<number>)];
    expect(listed).toEqual(expect.arrayContaining([AUTHOR_ID, REVIEWER_ID]));
  });
});

describe('the ttl of a PR record never outlives its other items', () => {
  it('is not renewed by an event that did not read the record (a player without access comments)', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, undefined, LOGINS[AUTHOR_ID]);
    await game.signIn(REVIEWER_ID, [123], LOGINS[REVIEWER_ID]);
    await deliverAll(game, ['pull_request.opened'], 17);
    const first = Number(metaOf(game, 17)?.ttl);
    expect(first).toBeGreaterThan(0);
    game.clock.now += 40 * DAY;
    await game.deliver(fixtureDelivery('pull_request_review_comment.created', renumber(17)));
    expect(Number(metaOf(game, 17)?.ttl)).toBe(first);
  });

  it('is renewed last: when renewing the rest fails, it keeps its old value', async () => {
    const game = await populated();
    const first = Number(metaOf(game, 17)?.ttl);
    game.clock.now += 40 * DAY;
    const spy = failWhen(game, (input) =>
      String((input.Key as { SK?: string })?.SK).startsWith('PRREF#'),
    );
    const reply = await game.deliver(fixtureDelivery('pull_request.synchronize', renumber(17)));
    spy.mockRestore();
    // The bookkeeping failed and the delivery did not: it was scored and finished, and the failure was logged.
    expect(reply.statusCode).toBe(200);
    expect(game.logs.some((line) => line.includes('ingest.refresh_failed'))).toBe(true);
    expect(Number(metaOf(game, 17)?.ttl)).toBe(first);
    // The next event on the PR does it again, and the item that says a refresh is due comes last.
    await deliverAll(game, ['pull_request.synchronize'], 17);
    expect(Number(metaOf(game, 17)?.ttl)).toBeGreaterThan(first);
    for (const item of pr(game, 17)) {
      expect(Number(item.ttl), String(item.SK)).toBe(Number(metaOf(game, 17)?.ttl));
    }
  });
});

describe('an event dropped for want of access (Requirement 2.6)', () => {
  /** The author has not signed in; the reviewer has, with an installation list that does not hold the App's. */
  async function deniedReviewer(): Promise<Game> {
    const game = makeGame();
    await game.signIn(REVIEWER_ID, [123], LOGINS[REVIEWER_ID]);
    return game;
  }

  it('writes only its row and the flag: no review, no counted place, no pointer, no PR record', async () => {
    const game = await deniedReviewer();
    await game.deliver(fixtureDelivery('pull_request_review.approved', renumber(17)));
    await game.deliver(fixtureDelivery('pull_request_review_comment.created', renumber(17)));
    expect(pr(game, 17)).toEqual([]);
    const own = itemsWithPrefix(game.fake, `USER#${REVIEWER_ID}`).map((item) => String(item.SK));
    expect(own.filter((sk) => sk !== 'PROFILE' && !sk.startsWith('EVT#'))).toEqual([
      `PRREF#${REPO_ID}#17`,
    ]);
    // That item only holds the claim of the one row; it names no record.
    expect(pointersOf(game, REVIEWER_ID)[0]?.noted).toEqual(new Set(['no_access']));
    const entries = ((await game.get('/log', REVIEWER_ID)).body as unknown as LogResponse).entries;
    expect(entries.map((entry) => entry.skip)).toEqual(['no_access']);
    expect(await game.db.getProfile(REVIEWER_ID)).toMatchObject({ accessStale: true });
    auditSchema(game.fake);
  });

  it('stays scoreable when GitHub sends it again after the player has access', async () => {
    const game = await deniedReviewer();
    const approval = fixtureDelivery('pull_request_review.approved', renumber(17));
    expect((await game.deliver(approval)).statusCode).toBe(200);
    expect((await game.db.getProfile(REVIEWER_ID))?.xp).toBe(0);
    // Meanwhile it is only dropped: nothing more is written.
    const calls = game.fake.calls.length;
    expect((await game.deliver(approval)).statusCode).toBe(200);
    expect(
      game.fake.calls
        .slice(calls)
        .filter((call) => ['PutItem', 'UpdateItem'].includes(call.operation))
        .filter((call) => JSON.stringify(call.input).includes('EVT#')),
    ).toEqual([]);
    // The player signs in again with access, and the same delivery is sent once more.
    await game.db.upsertProfileOnLogin({
      id: REVIEWER_ID,
      login: LOGINS[REVIEWER_ID] ?? '',
      installations: [123, 777001],
      nowMs: game.clock.now,
    });
    expect((await game.deliver(approval)).statusCode).toBe(200);
    expect((await game.db.getProfile(REVIEWER_ID))?.xp).toBeGreaterThan(0);
  });

  it('does not fail a delivery when its explanation cannot be written, and logs only ids', async () => {
    const game = makeGame();
    await game.signIn(AUTHOR_ID, undefined, LOGINS[AUTHOR_ID]);
    const spy = failWhen(game, (input) =>
      String((input.Item as { SK?: string })?.SK).startsWith('EVT#'),
    );
    const reply = await game.deliver(fixtureDelivery('pull_request.opened.draft', renumber(18)));
    spy.mockRestore();
    expect(reply.statusCode).toBe(200);
    expect(game.logs.some((line) => line.includes('ingest.zero_row_failed'))).toBe(true);
    expect(game.logs.join('')).not.toContain('octo-cat');
  });
});

describe('the export of a record with no PR item', () => {
  it("still holds the player's own review, with the shared facts left empty", async () => {
    const game = await populated();
    await game.db.putPRRef(REVIEWER_ID, REPO_ID, 99, game.clock.now);
    await game.db.putReview(REPO_ID, 99, {
      reviewerId: REVIEWER_ID,
      reviewerIsBot: false,
      state: 'APPROVED',
      submittedAt: '2026-11-09T12:00:00Z',
      deliveryId: 'orphan-review',
    });
    const body = (await game.get('/export', REVIEWER_ID)).body as unknown as {
      pullRequests: Record<string, unknown>[];
    };
    const record = body.pullRequests.find((entry) => entry.prNumber === 99);
    expect(record).toMatchObject({
      repoId: REPO_ID,
      author: null,
      mergedBy: null,
      repoPrivate: null,
      yourReviews: [{ state: 'APPROVED', submittedAt: '2026-11-09T12:00:00Z' }],
    });
    expect(JSON.stringify(record)).not.toContain('orphan-review');
  });
});

describe('deleting a very large account makes progress on a retry', () => {
  it('removes each pointer and its Combat Log rows once its PR is dealt with', async () => {
    const game = await populated();
    // The delete dies while it deals with PR 18, after PR 17 is done.
    const spy = failWhen(
      game,
      (input, command) => command === 'BatchWriteCommand' && JSON.stringify(input).includes('#18'),
    );
    await expect(game.db.deleteUser(AUTHOR_ID)).rejects.toThrow('throttled');
    await new Promise((done) => setTimeout(done, 20));
    spy.mockRestore();
    const own = itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`).map((item) => String(item.SK));
    expect(own).toContain('PROFILE');
    expect(own).not.toContain(`PRREF#${REPO_ID}#17`);
    expect(own).toContain(`PRREF#${REPO_ID}#18`);
    expect((await remove(game)).status).toBe(204);
    expect(itemsWithPrefix(game.fake, `USER#${AUTHOR_ID}`)).toEqual([]);
    expect(pr(game, 18)).toEqual([]);
  });
});
