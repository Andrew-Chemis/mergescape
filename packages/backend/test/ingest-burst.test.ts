/**
 * Bursts: one GitHub review with N inline comments is N webhooks for one player at the same moment, and the
 * player's Lambdas race each other on one profile. No delivery may be lost (GitHub does not redeliver by
 * itself) and the per-PR inline cap must be exact.
 *
 * The races are real ones, made repeatable: every DynamoDB call takes a small random time, and both that
 * latency and the retry jitter come from a seeded generator on fake timers.
 */
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { CAPS, charmDefinition, DAY_MS, makeCharm, mulberry32 } from '@mergescape/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REVIEW_SETTLE_MS } from '../src/ingest';
import { makeIngestHarness, PLAYERS, START } from './harness';
import type { Harness } from './harness';
import { auditSchema, TABLE_NAME } from './support';
import { fixtureDelivery, PR_NUMBER, REPO_ID, REVIEWER_ID } from './webhooks';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Delivery = ReturnType<typeof fixtureDelivery>;

const comment = (): Delivery => fixtureDelivery('pull_request_review_comment.created');

const approvalOf = (number: number): Delivery =>
  fixtureDelivery('pull_request_review.approved', (payload) => {
    (payload.pull_request as Record<string, unknown>).number = number;
  });

/** Send every delivery at once, each DynamoDB call taking 2 to 16 ms, and return the status codes. */
async function burst(h: Harness, deliveries: Delivery[], seed: number): Promise<number[]> {
  vi.useFakeTimers();
  const latency = mulberry32(seed);
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed + 1000));
  const wait = () => new Promise((done) => setTimeout(done, 1 + latency() * 7));
  const send = h.fake.send.bind(h.fake);
  const spy = vi.spyOn(h.fake, 'send').mockImplementation(async (command: unknown) => {
    await wait();
    try {
      return await send(command);
    } finally {
      await wait();
    }
  });
  const responses = Promise.all(deliveries.map((delivery) => h.handler(delivery)));
  await vi.runAllTimersAsync();
  const statuses = (await responses).map((response) => response.statusCode ?? 0);
  spy.mockRestore();
  vi.useRealTimers();
  return statuses;
}

async function inTurn(h: Harness, deliveries: Delivery[]): Promise<void> {
  for (const delivery of deliveries) {
    expect((await h.handler(delivery)).statusCode).toBe(200);
  }
}

async function reviewerHarness(): Promise<Harness> {
  const h = makeIngestHarness();
  await h.signIn(PLAYERS.reviewer);
  return h;
}

async function outcome(h: Harness) {
  const profile = await h.db.getProfile(REVIEWER_ID, true);
  const all = await h.db.listEvents(REVIEWER_ID, { limit: 100 });
  const week = await h.db.getWeekItem(REVIEWER_ID, '2026-46');
  // `rows` are the scored ones; the zero-XP rows that only explain a silence are `zero`.
  return {
    profile,
    rows: all.rows.filter((row) => row.skip === undefined),
    zero: all.rows.filter((row) => row.skip !== undefined),
    week,
  };
}

/** The delivery fails at the ledger write: its place under the cap is taken, nothing else is written. */
async function dieBeforeLedger(h: Harness, delivery: Delivery): Promise<void> {
  const send = h.fake.send.bind(h.fake);
  const spy = vi.spyOn(h.fake, 'send').mockImplementation((command: unknown) => {
    const { input } = command as {
      input: { ExpressionAttributeNames?: Record<string, string> };
    };
    return Object.values(input.ExpressionAttributeNames ?? {}).includes('credits')
      ? Promise.reject(new Error('the Lambda was killed'))
      : send(command);
  });
  expect((await h.handler(delivery)).statusCode).toBe(500);
  spy.mockRestore();
}

/** The numbers in order; a missing one shows up as -1. */
const ascending = (values: (number | undefined)[]): number[] =>
  values.map((value) => value ?? -1).sort((a, b) => a - b);

describe('a burst of inline comments on one PR', () => {
  it.each([1, 2, 3])(
    'credits every delivery and stops at the cap exactly (seed %i)',
    async (seed) => {
      const sequential = await reviewerHarness();
      await inTurn(
        sequential,
        Array.from({ length: CAPS.inlineCommentsPerPrPerReviewer }, comment),
      );
      const expected = await outcome(sequential);

      const h = await reviewerHarness();
      const statuses = await burst(h, Array.from({ length: 30 }, comment), seed);
      expect(statuses).toEqual(new Array<number>(30).fill(200));
      expect(h.logs).toEqual([]);

      const got = await outcome(h);
      expect(got.rows).toHaveLength(10);
      // The twenty comments past the cap leave one row between them, not twenty.
      expect(got.zero.map((row) => row.skip)).toEqual(['cap']);
      expect(ascending(got.rows.map((row) => row.inlineComments))).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
      ]);
      expect(got.profile?.satchel.ink).toBe(5);
      expect((await h.db.getPR(REPO_ID, PR_NUMBER)).inline).toMatchObject([
        { reviewerId: REVIEWER_ID, count: 10 },
      ]);
      expect(got.profile?.xp).toBe(expected.profile?.xp);
      expect(got.profile?.skillXp).toEqual(expected.profile?.skillXp);
      expect(got.profile?.gold).toBe(expected.profile?.gold);
      expect(got.week?.run.weeklyXp).toBe(expected.week?.run.weeklyXp);
      expect(h.metrics.totals.get('events_scored')).toBe(10);
      auditSchema(h.fake);
    },
  );
});

describe('a review submitted together with 30 inline comments', () => {
  it('settles all 31 deliveries and scores the review', async () => {
    const h = await reviewerHarness();
    const deliveries = [approvalOf(PR_NUMBER), ...Array.from({ length: 30 }, comment)];
    expect(await burst(h, deliveries, 4)).toEqual(new Array<number>(31).fill(200));
    expect(h.logs).toEqual([]);

    const got = await outcome(h);
    expect(got.rows).toHaveLength(1 + CAPS.inlineCommentsPerPrPerReviewer);
    expect(got.profile?.xp).toBe(got.rows.reduce((sum, row) => sum + row.xp, 0));
    auditSchema(h.fake);
  });
});

describe('a redelivery after a burst of later credits', () => {
  it('does not pay again for a credit that was committed before the burst', async () => {
    const h = await reviewerHarness();
    const died = approvalOf(99);
    const send = h.fake.send.bind(h.fake);
    const spy = vi.spyOn(h.fake, 'send').mockImplementation((command: unknown) => {
      const { Item } = (command as { input: { Item?: { SK?: string } } }).input;
      return Item?.SK?.startsWith('EVT#')
        ? Promise.reject(new Error('the Lambda was killed'))
        : send(command);
    });
    expect((await h.handler(died)).statusCode).toBe(500);
    spy.mockRestore();
    expect((await outcome(h)).profile?.xp).toBeGreaterThan(0);

    await inTurn(
      h,
      Array.from({ length: 31 }, (_, i) => approvalOf(100 + i)),
    );
    const before = await outcome(h);
    expect(before.rows).toHaveLength(31);

    await inTurn(h, [died]);
    const after = await outcome(h);
    expect(after.profile?.xp).toBe(before.profile?.xp);
    expect(after.profile?.gold).toBe(before.profile?.gold);
    expect(after.rows).toHaveLength(32);
  });
});

describe('an inline comment the plan read can already place', () => {
  const inlineWrites = (h: Harness): number =>
    h.fake.calls.filter((call) => {
      const { Key, Item, UpdateExpression } = call.input as {
        Key?: { SK?: string };
        Item?: { SK?: string };
        UpdateExpression?: string;
      };
      const writes = Item !== undefined || UpdateExpression !== undefined;
      return writes && String(Key?.SK ?? Item?.SK).startsWith('INLINE#');
    }).length;

  it('makes no INLINE# write past the cap, or for a delivery already counted', async () => {
    const h = await reviewerHarness();
    const first = comment();
    await dieBeforeLedger(h, first);
    await inTurn(h, Array.from({ length: CAPS.inlineCommentsPerPrPerReviewer - 1 }, comment));
    expect(inlineWrites(h)).toBe(CAPS.inlineCommentsPerPrPerReviewer);

    h.fake.calls.length = 0;
    await inTurn(h, [comment(), first]);
    expect(inlineWrites(h)).toBe(0);
    expect((await outcome(h)).rows).toHaveLength(CAPS.inlineCommentsPerPrPerReviewer);
  });
});

describe('a burst across different PRs, the first of the week', () => {
  // Monday, and Thursday: after Tuesday the first loads of the week also race to auto-play the Pledges.
  it.each([
    ['Monday', START],
    ['Thursday', START + 3 * DAY_MS],
  ])('credits each of 30 deliveries exactly once (%s)', async (_day, now) => {
    const approvals = () => Array.from({ length: 30 }, (_, i) => approvalOf(100 + i));
    const sequential = await reviewerHarness();
    sequential.clock.now = now;
    await inTurn(sequential, approvals());

    const h = await reviewerHarness();
    h.clock.now = now;
    expect(await h.db.getWeekItem(REVIEWER_ID, '2026-46')).toBeNull();
    expect(await burst(h, approvals(), 7)).toEqual(new Array<number>(30).fill(200));
    expect(h.logs).toEqual([]);

    const got = await outcome(h);
    expect(ascending(got.rows.map((row) => row.prNumber))).toEqual(
      Array.from({ length: 30 }, (_, i) => 100 + i),
    );
    const total = got.rows.reduce((sum, row) => sum + row.xp, 0);
    expect(got.profile?.xp).toBe(total);
    expect(got.week?.run.weeklyXp).toBe(total);
    expect(got.profile?.xp).toBe((await outcome(sequential)).profile?.xp);
    expect(got.week?.run.clearedActs).toContain('scout');
    expect(h.metrics.totals.get('events_scored')).toBe(30);
    auditSchema(h.fake);
  });
});

describe('a redelivery of an inline comment that died after its claim', () => {
  it('scores it once, with the rank it claimed, though the cap has filled up since', async () => {
    const h = await reviewerHarness();
    await inTurn(h, Array.from({ length: 4 }, comment));
    const fifth = comment();
    await dieBeforeLedger(h, fifth);
    // Ranks 6 to 10, then one that finds the cap full.
    await inTurn(h, Array.from({ length: 6 }, comment));
    const before = await outcome(h);
    expect(before.rows).toHaveLength(9);
    expect(before.profile?.satchel.ink).toBe(4);

    await inTurn(h, [fifth, fifth]);
    const after = await outcome(h);
    expect(after.rows).toHaveLength(10);
    const id = fifth.headers['x-github-delivery'];
    const row = after.rows.filter((entry) => entry.deliveryId === id);
    expect(row.map((entry) => [entry.inlineComments, entry.supplies.ink])).toEqual([[5, 1]]);
    expect(after.profile?.satchel.ink).toBe(5);
    expect((await h.db.getPR(REPO_ID, PR_NUMBER)).inline).toMatchObject([
      { reviewerId: REVIEWER_ID, count: 10 },
    ]);
  });
});

const commentReview = (): Delivery => fixtureDelivery('pull_request_review.commented');
const approval = (): Delivery => approvalOf(PR_NUMBER);
const changesRequest = (): Delivery => fixtureDelivery('pull_request_review.changes_requested');

describe('reviews of one PR by one person, processed at the same instant', () => {
  it.each([1, 2, 3])(
    'scores two decisions and one comment review, however many arrive (seed %i)',
    async (seed) => {
      const deliveries = () => [
        approval(),
        approval(),
        changesRequest(),
        approval(),
        commentReview(),
        commentReview(),
        commentReview(),
      ];
      const h = await reviewerHarness();
      expect(await burst(h, deliveries(), seed)).toEqual(new Array<number>(7).fill(200));
      expect(h.logs).toEqual([]);

      const got = await outcome(h);
      const states = got.rows.map((row) => row.reviewState);
      expect(states.filter((state) => state === 'COMMENTED')).toHaveLength(
        CAPS.commentReviewsPerPrPerReviewer,
      );
      expect(states.filter((state) => state !== 'COMMENTED')).toHaveLength(
        CAPS.decisionReviewsPerPrPerReviewer,
      );
      expect(got.profile?.xp).toBe(got.rows.reduce((sum, row) => sum + row.xp, 0));
      // Every review is recorded, scoring or not.
      expect((await h.db.getPR(REPO_ID, PR_NUMBER)).reviews).toHaveLength(7);
      auditSchema(h.fake);
    },
  );
});

describe('a redelivery of a review that died after its record was written', () => {
  it.each([
    ['a comment review', [], commentReview],
    ['the second decision', [approval], changesRequest],
  ] as const)('scores %s without counting itself', async (_name, before, last) => {
    const sequential = await reviewerHarness();
    await inTurn(sequential, [...before.map((make) => make()), last()]);
    const expected = await outcome(sequential);

    const h = await reviewerHarness();
    await inTurn(
      h,
      before.map((make) => make()),
    );
    const died = last();
    await dieBeforeLedger(h, died);
    expect((await h.db.getPR(REPO_ID, PR_NUMBER)).reviews).toHaveLength(before.length + 1);
    await inTurn(h, [died, died]);

    const got = await outcome(h);
    expect(got.rows).toHaveLength(before.length + 1);
    expect(got.profile?.xp).toBe(expected.profile?.xp);
    expect(got.profile?.gold).toBe(expected.profile?.gold);
    expect(got.profile?.satchel).toEqual(expected.profile?.satchel);
    expect(got.profile?.featCounters).toEqual(expected.profile?.featCounters);
  });

  it('keeps the place it claimed, though the cap has filled up since', async () => {
    const h = await reviewerHarness();
    const died = approval();
    await dieBeforeLedger(h, died);
    // The second place, then one that finds the cap full.
    await inTurn(h, [approval(), approval()]);
    expect((await outcome(h)).rows).toHaveLength(1);

    await inTurn(h, [died]);
    expect((await outcome(h)).rows).toHaveLength(CAPS.decisionReviewsPerPrPerReviewer);
  });
});

/** A player with the Rubber Duck: extra Power on a review that comes with 3 or more inline comments. */
const duckHarness = (): Promise<Harness> => charmHarness('rubber-duck');

/** A reviewer who holds one Charm, on the production settle time. */
async function charmHarness(id: Parameters<typeof charmDefinition>[0]): Promise<Harness> {
  const h = makeIngestHarness({ reviewSettleMs: REVIEW_SETTLE_MS });
  await h.signIn(PLAYERS.reviewer);
  const profile = await h.db.getProfile(REVIEWER_ID, true);
  const charm = charmDefinition(id) as NonNullable<ReturnType<typeof charmDefinition>>;
  await h.db.saveProfile(REVIEWER_ID, profile?.version ?? 0, { charms: [makeCharm(charm)] });
  return h;
}

/** An approval submitted `ago` milliseconds before the harness's clock. */
const submitted = (ago: number): Delivery =>
  fixtureDelivery('pull_request_review.approved', (payload) => {
    (payload.review as Record<string, unknown>).submitted_at = new Date(START - ago)
      .toISOString()
      .replace('.000Z', 'Z');
  });

const reviewRow = async (h: Harness) =>
  (await outcome(h)).rows.find((row) => row.kind === 'review_submitted');

const expectFiveComments = async (h: Harness): Promise<void> => {
  const row = await reviewRow(h);
  expect(row?.inlineComments).toBe(5);
  expect(JSON.stringify(row?.breakdown)).toContain('Rubber Duck');
};

const fiveComments = (): Delivery[] => Array.from({ length: 5 }, comment);

/** Start a delivery on fake timers and say whether it finishes without any time passing. */
async function finishesAtOnce(h: Harness, delivery: Delivery): Promise<boolean> {
  vi.useFakeTimers();
  let done = false;
  const response = h.handler(delivery).then((result) => {
    done = true;
    return result;
  });
  await vi.advanceTimersByTimeAsync(0);
  const atOnce = done;
  await vi.runAllTimersAsync();
  expect((await response).statusCode).toBe(200);
  vi.useRealTimers();
  return atOnce;
}

describe('a review processed before its inline comments', () => {
  it.each([1, 2, 3])('counts comments delivered at the same time (seed %i)', async (seed) => {
    const h = await duckHarness();
    expect(await burst(h, [submitted(1_000), ...fiveComments()], seed)).toEqual(
      new Array<number>(6).fill(200),
    );
    expect(h.logs).toEqual([]);
    await expectFiveComments(h);
    auditSchema(h.fake);
  });

  it('counts comments delivered after it, within the settle time', async () => {
    const h = await duckHarness();
    vi.useFakeTimers();
    const review = h.handler(submitted(1_000));
    await vi.advanceTimersByTimeAsync(REVIEW_SETTLE_MS / 2);
    const comments = Promise.all(fiveComments().map((delivery) => h.handler(delivery)));
    await vi.runAllTimersAsync();
    expect((await review).statusCode).toBe(200);
    await comments;
    vi.useRealTimers();
    await expectFiveComments(h);
  });

  it('does not wait for a review submitted long ago, and still reads its comments', async () => {
    const h = await duckHarness();
    await inTurn(h, fiveComments());
    expect(await finishesAtOnce(h, submitted(60_001))).toBe(true);
    await expectFiveComments(h);
  });

  /** A 50-line PR opened an hour before the approval, whose size the game knows from its opening. */
  async function hotPotatoRow(deliver: (h: Harness, approval: Delivery) => Promise<void>) {
    const h = await charmHarness('hot-potato');
    await h.signIn(PLAYERS.author);
    const small = (payload: Record<string, unknown>): void => {
      Object.assign(payload.pull_request as object, {
        additions: 40,
        deletions: 10,
        created_at: new Date(START - 3_600_000).toISOString().replace('.000Z', 'Z'),
      });
    };
    await inTurn(h, [fixtureDelivery('pull_request.opened', small)]);
    const approval = fixtureDelivery('pull_request_review.approved', (payload) => {
      small(payload);
      (payload.review as Record<string, unknown>).submitted_at = new Date(START - 1_000)
        .toISOString()
        .replace('.000Z', 'Z');
    });
    vi.useFakeTimers();
    const delivered = deliver(h, approval);
    await vi.runAllTimersAsync();
    await delivered;
    vi.useRealTimers();
    return JSON.stringify((await reviewRow(h))?.breakdown);
  }

  it('pays Hot Potato when the comment is delivered before the approval', async () => {
    const breakdown = await hotPotatoRow((h, approval) => inTurn(h, [comment(), approval]));
    expect(breakdown).toContain('Hot Potato');
  });

  it('pays Hot Potato when the approval is delivered before the comment', async () => {
    const breakdown = await hotPotatoRow(async (h, approval) => {
      const review = h.handler(approval);
      await vi.advanceTimersByTimeAsync(REVIEW_SETTLE_MS / 2);
      await inTurn(h, [comment()]);
      expect((await review).statusCode).toBe(200);
    });
    expect(breakdown).toContain('Hot Potato');
  });

  it('does not pay Hot Potato for an approval without a comment', async () => {
    const breakdown = await hotPotatoRow((h, approval) => inTurn(h, [approval]));
    expect(breakdown).toBeDefined();
    expect(breakdown).not.toContain('Hot Potato');
  });

  it('adds up the comments that v1 stored one record each', async () => {
    const h = await duckHarness();
    for (let i = 0; i < 5; i += 1) {
      await h.fake.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            PK: `PR#${REPO_ID}#${PR_NUMBER}`,
            SK: `INLINE#${REVIEWER_ID}#v1-${i}`,
            pr_key: `PR#${REPO_ID}#${PR_NUMBER}`,
            reviewer_id: REVIEWER_ID,
            reviewer_is_bot: false,
            inline_comment_count: 1,
          },
        }),
      );
    }
    expect((await h.handler(submitted(60_001))).statusCode).toBe(200);
    await expectFiveComments(h);
  });

  it('waits for a review submitted just now, but not once the inline list is full', async () => {
    const h = await duckHarness();
    expect(await finishesAtOnce(h, submitted(60_000))).toBe(false);
    await inTurn(h, Array.from({ length: CAPS.inlineCommentsPerPrPerReviewer }, comment));
    expect(await finishesAtOnce(h, submitted(1_000))).toBe(true);
  });
});
