/**
 * The hourly redelivery (Requirement 1.8): the App's JWT, the delivery list, which deliveries are asked for
 * again, and the limits that keep a backlog from flooding `ingest`. GitHub is a fake `fetch`.
 */
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createAppJwt, GitHubAppError, listDeliveries, redeliver } from '../src/github-app';
import type { FetchLike } from '../src/github';
import type { Logger } from '../src/log';
import { createRecordingMetrics } from '../src/metrics';
import {
  ABANDONED_REPORT_MS,
  isRedeliverEvent,
  LOOKBACK_MS,
  MAX_ATTEMPTS,
  MAX_PAGES,
  MAX_REDELIVERIES,
  MIN_AGE_MS,
  runRedelivery,
  RUN_BUDGET_MS,
} from '../src/redeliver';
import type { Secrets, SecretName } from '../src/secrets';
import { apiRequest } from './api-harness';

const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);
const MINUTE = 60_000;
const CLIENT_ID = 'Iv1.test-client-id';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

// --- The fake GitHub -----------------------------------------------------------------------------

interface FakeAttempt {
  id: string;
  guid: string;
  /** Minutes before NOW. */
  ago: number;
  statusCode?: number | null;
  redelivery?: boolean;
}

/** An attempt that failed with `statusCode`, `ago` minutes ago. */
const failed = (guid: string, ago: number, statusCode = 502, extra: Partial<FakeAttempt> = {}) =>
  ({
    id: `${guid}-${ago}`.replace(/\D/g, '') || '1',
    guid,
    ago,
    statusCode,
    ...extra,
  }) as FakeAttempt;

const guid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

interface Fake {
  fetch: FetchLike;
  /** Every call: method and URL, with the authorization header. */
  calls: { method: string; url: string; authorization: string | undefined }[];
  /** Ids a POST was made for, in order. */
  posted: string[];
  /** Ids whose POST fails with this status. */
  failPost: Map<string, number>;
  pagesServed: () => number;
}

/**
 * GitHub with the given attempts (newest first is how it serves them, whatever the order given), `pageSize`
 * to a page and a Link header whose cursor is the offset of the next page.
 */
function fakeGitHub(
  attempts: FakeAttempt[],
  pageSize = 100,
  nextHost = 'https://api.github.com',
): Fake {
  const sorted = [...attempts].sort((a, b) => a.ago - b.ago);
  const calls: Fake['calls'] = [];
  const posted: string[] = [];
  const failPost = new Map<string, number>();
  let pages = 0;
  const send: FetchLike = (input, init) => {
    const url = new URL(input);
    const headers = init?.headers as Record<string, string> | undefined;
    const method = init?.method ?? 'GET';
    calls.push({ method, url: input, authorization: headers?.authorization });
    if (method === 'POST') {
      const id = /\/attempts$/.test(url.pathname) ? (url.pathname.split('/')[4] ?? '') : '';
      posted.push(id);
      return Promise.resolve(new Response('{}', { status: failPost.get(id) ?? 202 }));
    }
    pages += 1;
    const offset = Number(url.searchParams.get('cursor') ?? 0);
    const page = sorted.slice(offset, offset + pageSize);
    // The ids are written as bare numbers, as GitHub does, so a large one is not rounded on the way.
    const text = JSON.stringify(
      page.map((attempt) => ({
        id: `@@${attempt.id}@@`,
        guid: attempt.guid,
        delivered_at: new Date(NOW - attempt.ago * MINUTE).toISOString(),
        redelivery: attempt.redelivery ?? false,
        status: 'x',
        status_code: attempt.statusCode === null ? undefined : (attempt.statusCode ?? 502),
        event: 'pull_request',
        action: 'opened',
      })),
    ).replace(/"@@(\d+)@@"/g, '$1');
    const more = offset + pageSize < sorted.length;
    return Promise.resolve(
      new Response(text, {
        status: 200,
        headers: more
          ? {
              link: `<${nextHost}/app/hook/deliveries?per_page=100&cursor=${offset + pageSize}>; rel="next"`,
            }
          : {},
      }),
    );
  };
  return { fetch: send, calls, posted, failPost, pagesServed: () => pages };
}

function setup(attempts: FakeAttempt[], pageSize?: number) {
  const github = fakeGitHub(attempts, pageSize);
  const metrics = createRecordingMetrics();
  const logs: string[] = [];
  const log: Logger = {
    error: (event, context, error) =>
      logs.push(
        JSON.stringify({
          event,
          ...context,
          error: error instanceof Error ? error.name : undefined,
        }),
      ),
  };
  const asked: SecretName[] = [];
  const secrets: Secrets = {
    get: (name) => {
      asked.push(name);
      return Promise.resolve(name === 'github-app-private-key' ? privateKey : CLIENT_ID);
    },
  };
  const clock = { now: NOW };
  const run = () =>
    runRedelivery({ secrets, metrics, log, fetch: github.fetch, now: () => clock.now });
  return { github, metrics, logs, asked, clock, run };
}

// --- The JWT -------------------------------------------------------------------------------------

describe('the App JWT', () => {
  const jwt = createAppJwt(privateKey, CLIENT_ID, NOW);
  const [header, claims, signature] = jwt.split('.') as [string, string, string];
  const decode = (part: string): Record<string, unknown> =>
    JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;

  it('is an RS256 JWT from a PKCS#1 key, issued by the client id', () => {
    expect(privateKey).toContain('BEGIN RSA PRIVATE KEY');
    expect(decode(header)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(decode(claims)).toMatchObject({ iss: CLIENT_ID });
  });

  it('is backdated 60 seconds and expires well under 10 minutes from now', () => {
    const { iat, exp } = decode(claims) as { iat: number; exp: number };
    expect(iat).toBe(NOW / 1000 - 60);
    expect(exp - NOW / 1000).toBeGreaterThan(0);
    expect(exp - NOW / 1000).toBeLessThan(10 * 60);
  });

  it('carries a signature that the public key verifies, and that a changed claim breaks', () => {
    const key = createPublicKey(publicKey);
    expect(
      verify(
        'RSA-SHA256',
        Buffer.from(`${header}.${claims}`),
        key,
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
    expect(
      verify(
        'RSA-SHA256',
        Buffer.from(`${header}.${claims}x`),
        key,
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(false);
  });

  it('refuses a key that is not a PEM', () => {
    expect(() => createAppJwt('not a key', CLIENT_ID, NOW)).toThrow();
  });
});

// --- The scheduled input -------------------------------------------------------------------------

describe('isRedeliverEvent', () => {
  it('recognises the hourly EventBridge input and nothing that came over HTTP', () => {
    expect(isRedeliverEvent({ action: 'redeliver' })).toBe(true);
    expect(isRedeliverEvent({ action: 'rollover' })).toBe(false);
    expect(isRedeliverEvent(null)).toBe(false);
    expect(isRedeliverEvent('redeliver')).toBe(false);
    expect(isRedeliverEvent({ ...apiRequest({ path: '/x' }), action: 'redeliver' })).toBe(false);
  });
});

// --- The delivery list ---------------------------------------------------------------------------

describe('listDeliveries', () => {
  it('keeps an id above 2^53 exact', async () => {
    const big = '9007199254740993';
    expect(Number(big).toString()).not.toBe(big); // the number it would have become
    const github = fakeGitHub([{ id: big, guid: guid(1), ago: 10 }]);
    const page = await listDeliveries(github.fetch, 'jwt');
    expect(page.deliveries[0]?.id).toBe(big);
    await redeliver(github.fetch, 'jwt', big);
    expect(github.posted).toEqual([big]);
    expect(github.calls[1]?.url).toBe(`https://api.github.com/app/hook/deliveries/${big}/attempts`);
  });

  it('reads the fields and sends the JWT as a bearer token', async () => {
    const github = fakeGitHub([failed(guid(1), 10, 0, { id: '77', redelivery: true })]);
    const page = await listDeliveries(github.fetch, 'the-jwt');
    expect(page).toEqual({
      deliveries: [
        {
          id: '77',
          guid: guid(1),
          deliveredAt: NOW - 10 * MINUTE,
          redelivery: true,
          statusCode: 0,
        },
      ],
      next: null,
    });
    expect(github.calls[0]?.authorization).toBe('Bearer the-jwt');
  });

  it('treats a missing status code as 0 and skips an entry with a bad id, guid or time', async () => {
    const fetchFn: FetchLike = () =>
      Promise.resolve(
        new Response(
          JSON.stringify([
            { id: 1, guid: guid(1), delivered_at: '2026-12-22T11:00:00Z' },
            { id: 2, guid: 'x', delivered_at: '2026-12-22T11:00:00Z' },
            { id: 3, guid: guid(3), delivered_at: 'yesterday' },
            { id: -4, guid: guid(4), delivered_at: '2026-12-22T11:00:00Z' },
            { id: 5.5, guid: guid(5), delivered_at: '2026-12-22T11:00:00Z' },
            'nonsense',
          ]),
        ),
      );
    const page = await listDeliveries(fetchFn, 'jwt');
    expect(page.deliveries).toEqual([
      {
        id: '1',
        guid: guid(1),
        deliveredAt: Date.parse('2026-12-22T11:00:00Z'),
        redelivery: false,
        statusCode: 0,
      },
    ]);
  });

  it('follows the next link only when it stays on the deliveries endpoint of api.github.com', async () => {
    const own = fakeGitHub([failed(guid(1), 1), failed(guid(2), 2)], 1);
    expect((await listDeliveries(own.fetch, 'jwt')).next).toBe(
      'https://api.github.com/app/hook/deliveries?per_page=100&cursor=1',
    );
    const foreign = fakeGitHub([failed(guid(1), 1), failed(guid(2), 2)], 1, 'https://evil.example');
    expect((await listDeliveries(foreign.fetch, 'jwt')).next).toBeNull();
    for (const link of [
      '<https://api.github.com/user>; rel="next"',
      '<http://api.github.com/app/hook/deliveries?cursor=1>; rel="next"',
      '<https://api.github.com.evil.example/app/hook/deliveries?cursor=1>; rel="next"',
      '<not a url>; rel="next"',
      '<https://api.github.com/app/hook/deliveries?cursor=1>; rel="prev"',
    ]) {
      const fetchFn: FetchLike = () => Promise.resolve(new Response('[]', { headers: { link } }));
      expect((await listDeliveries(fetchFn, 'jwt')).next, link).toBeNull();
    }
  });

  it('fails with the HTTP status for an error answer, a body that is not a list, or no answer at all', async () => {
    const answer =
      (response: Response): FetchLike =>
      () =>
        Promise.resolve(response);
    await expect(
      listDeliveries(answer(new Response('{}', { status: 401 })), 'jwt'),
    ).rejects.toMatchObject({
      name: 'GitHubAppError',
      status: 401,
    });
    await expect(listDeliveries(answer(new Response('{}')), 'jwt')).rejects.toBeInstanceOf(
      GitHubAppError,
    );
    await expect(listDeliveries(answer(new Response('<html>')), 'jwt')).rejects.toBeInstanceOf(
      GitHubAppError,
    );
    await expect(
      listDeliveries(() => Promise.reject(new Error('socket hang up')), 'jwt'),
    ).rejects.toMatchObject({
      status: 0,
    });
  });

  it('will not build a redelivery URL from an id that is not digits', async () => {
    const github = fakeGitHub([]);
    await expect(redeliver(github.fetch, 'jwt', '12/../../user')).rejects.toBeInstanceOf(
      GitHubAppError,
    );
    expect(github.calls).toHaveLength(0);
  });
});

// --- Which deliveries are asked for again ---------------------------------------------------------

describe('runRedelivery: which deliveries', () => {
  it('reads the App secrets and asks GitHub again for a delivery that failed with a retryable status', async () => {
    const t = setup([
      failed(guid(1), 30, 502, { id: '101' }),
      failed(guid(2), 30, 0, { id: '102' }),
      failed(guid(3), 30, 429, { id: '103' }),
      failed(guid(4), 30, 500, { id: '104' }),
      failed(guid(5), 30, 599, { id: '105' }),
      // A missing status code is a timeout.
      failed(guid(6), 30, undefined, { id: '106', statusCode: null }),
    ]);
    const result = await t.run();
    expect(t.asked.sort()).toEqual(['github-app-private-key', 'github-oauth-client-id']);
    expect(t.github.posted.sort()).toEqual(['101', '102', '103', '104', '105', '106']);
    expect(result).toEqual({ statusCode: 200, redelivered: 6, abandoned: 0 });
    expect(t.metrics.totals.get('redelivered')).toBe(6);
    expect(t.logs).toEqual([]);
  });

  it('never retries a 4xx other than 429, a success or a status it does not know', async () => {
    const t = setup([
      failed(guid(1), 30, 400, { id: '1' }),
      failed(guid(2), 30, 401, { id: '2' }),
      failed(guid(3), 30, 404, { id: '3' }),
      failed(guid(4), 30, 408, { id: '4' }),
      failed(guid(5), 30, 413, { id: '5' }),
      failed(guid(6), 30, 301, { id: '6' }),
      failed(guid(7), 30, 200, { id: '7' }),
      failed(guid(8), 30, 204, { id: '8' }),
    ]);
    await t.run();
    expect(t.github.posted).toEqual([]);
    // Lost, so alarmed: all but the two successes and the 413, which ingest answers on purpose.
    expect(t.metrics.totals.get('redelivery_abandoned')).toBe(5);
  });

  it('does not retry a GUID that has a success in the look-back, however its attempts are ordered', async () => {
    const t = setup([
      // Failed, then a redelivery that worked.
      failed(guid(1), 200, 502, { id: '11' }),
      failed(guid(1), 100, 200, { id: '12', redelivery: true }),
      // Worked, then someone redelivered it by hand and that failed.
      failed(guid(2), 200, 200, { id: '21' }),
      failed(guid(2), 100, 502, { id: '22', redelivery: true }),
    ]);
    await t.run();
    expect(t.github.posted).toEqual([]);
  });

  it('retries the latest attempt of a GUID whose attempts all failed', async () => {
    const t = setup([
      failed(guid(1), 300, 502, { id: '11' }),
      failed(guid(1), 200, 0, { id: '12', redelivery: true }),
      failed(guid(1), 100, 503, { id: '13', redelivery: true }),
    ]);
    await t.run();
    expect(t.github.posted).toEqual(['13']);
  });

  it('lets the latest attempt decide: a redelivery that got a 400 is final', async () => {
    // The first attempt timed out, the redelivery got a 400: the latest decides, and 400 is final.
    const t = setup([
      failed(guid(1), 200, 0, { id: '11' }),
      failed(guid(1), 100, 400, { id: '12', redelivery: true }),
    ]);
    await t.run();
    expect(t.github.posted).toEqual([]);
  });

  it('leaves an attempt younger than 5 minutes alone, and takes it once it is old enough', async () => {
    const t = setup([
      failed(guid(1), 4, 502, { id: '1' }),
      failed(guid(2), MIN_AGE_MS / MINUTE, 502, { id: '2' }),
    ]);
    await t.run();
    expect(t.github.posted).toEqual(['2']);
  });

  it('gives up after 5 attempts and counts the GUID as abandoned once', async () => {
    const attempts = [300, 240, 180, 120, 61].map((ago, i) =>
      failed(guid(1), ago, 502, { id: String(10 + i), redelivery: i > 0 }),
    );
    expect(attempts).toHaveLength(MAX_ATTEMPTS);
    const first = setup(attempts);
    expect(await first.run()).toEqual({ statusCode: 200, redelivered: 0, abandoned: 1 });
    expect(first.github.posted).toEqual([]);
    expect(first.metrics.totals.get('redelivery_abandoned')).toBe(1);

    // Two hours after its last attempt the next runs no longer count it, so the alarm can end.
    const later = setup(attempts);
    later.clock.now = NOW + ABANDONED_REPORT_MS;
    expect(await later.run()).toEqual({ statusCode: 200, redelivered: 0, abandoned: 0 });
    expect(later.metrics.totals.get('redelivery_abandoned')).toBe(0);
  });

  it('keeps retrying with 4 attempts', async () => {
    const t = setup(
      [300, 240, 180, 120].map((ago, i) =>
        failed(guid(1), ago, 502, { id: String(10 + i), redelivery: i > 0 }),
      ),
    );
    await t.run();
    expect(t.github.posted).toEqual(['13']);
  });

  it('ignores attempts older than the look-back', async () => {
    const t = setup([
      failed(guid(1), LOOKBACK_MS / MINUTE - 1, 502, { id: '1' }),
      failed(guid(2), LOOKBACK_MS / MINUTE + 1, 502, { id: '2' }),
    ]);
    await t.run();
    expect(t.github.posted).toEqual(['1']);
  });

  it('counts nothing and asks for nothing when GitHub has nothing', async () => {
    const t = setup([]);
    expect(await t.run()).toEqual({ statusCode: 200, redelivered: 0, abandoned: 0 });
  });
});

// --- Paging ----------------------------------------------------------------------------------------

describe('runRedelivery: paging', () => {
  it('follows the cursor to older pages, and stops at the first page that reaches past the look-back', async () => {
    const lookback = LOOKBACK_MS / MINUTE;
    const t = setup(
      [
        failed(guid(1), 30, 502, { id: '1' }),
        failed(guid(2), 60, 502, { id: '2' }),
        // This page ends past the look-back: its newer entry counts, its older one does not.
        failed(guid(3), lookback - 5, 502, { id: '3' }),
        failed(guid(4), lookback + 5, 502, { id: '4' }),
        // Never requested.
        failed(guid(5), lookback + 10, 502, { id: '5' }),
        failed(guid(6), lookback + 20, 502, { id: '6' }),
      ],
      2,
    );
    await t.run();
    expect(t.github.pagesServed()).toBe(2);
    expect(t.github.posted.sort()).toEqual(['1', '2', '3']);
  });

  it('a page that reaches past the look-back ends the read even when more pages follow', async () => {
    const lookback = LOOKBACK_MS / MINUTE;
    const t = setup(
      [
        failed(guid(1), 30, 502, { id: '1' }),
        failed(guid(3), lookback - 5, 502, { id: '3' }),
        failed(guid(4), lookback + 5, 502, { id: '4' }),
        failed(guid(5), lookback + 10, 502, { id: '5' }),
      ],
      3,
    );
    await t.run();
    expect(t.github.pagesServed()).toBe(1);
    expect(t.github.posted.sort()).toEqual(['1', '3']);
  });

  it('when the page limit cuts the look-back short, a GUID whose first attempt was not read is left alone', async () => {
    // One attempt a page. The GUIDs of the first 9 pages are filler that succeeded. The 10th page, the last
    // that is read, holds a failed redelivery of GUID A whose first attempt (and maybe a success) is on a page
    // that is never read, and a failed first attempt of GUID B, whose whole history is therefore known.
    const filler = Array.from({ length: MAX_PAGES - 1 }, (_, i) =>
      failed(guid(100 + i), 20 + i, 200, { id: String(900 + i) }),
    );
    const readLast = [failed(guid(1), 20 + MAX_PAGES, 502, { id: '21', redelivery: true })];
    const t = setup([...filler, ...readLast, failed(guid(1), 1000, 200, { id: '20' })], 1);
    await t.run();
    expect(t.github.pagesServed()).toBe(MAX_PAGES);
    expect(t.github.posted).toEqual([]);
    expect(t.logs).toEqual([
      JSON.stringify({ event: 'redeliver.look_back_cut_short', attempts: MAX_PAGES }),
    ]);
  });

  it('when the page limit cuts the look-back short, a GUID whose first attempt was read is still retried', async () => {
    const filler = Array.from({ length: MAX_PAGES - 1 }, (_, i) =>
      failed(guid(100 + i), 20 + i, 200, { id: String(900 + i) }),
    );
    const t = setup(
      [
        ...filler,
        failed(guid(2), 20 + MAX_PAGES, 502, { id: '31' }),
        failed(guid(9), 5000, 502, { id: '32' }),
      ],
      1,
    );
    await t.run();
    expect(t.github.posted).toEqual(['31']);
  });

  it('when the look-back is read to its end, a GUID whose first attempt is older than it is retried', async () => {
    const t = setup([failed(guid(1), 100, 502, { id: '9', redelivery: true })]);
    await t.run();
    expect(t.github.posted).toEqual(['9']);
  });

  it('stops reading and asking when the time budget is spent', async () => {
    const t = setup(
      [failed(guid(1), 30, 502, { id: '1' }), failed(guid(2), 40, 502, { id: '2' })],
      1,
    );
    const fetchFn = t.github.fetch;
    let reads = 0;
    const slow: FetchLike = (input, init) => {
      if ((init?.method ?? 'GET') === 'GET') {
        reads += 1;
        t.clock.now += RUN_BUDGET_MS; // the first page took the whole budget
      }
      return fetchFn(input, init);
    };
    const metrics = createRecordingMetrics();
    const result = await runRedelivery({
      secrets: {
        get: (name) => Promise.resolve(name === 'github-app-private-key' ? privateKey : CLIENT_ID),
      },
      metrics,
      log: { error: () => undefined },
      fetch: slow,
      now: () => t.clock.now,
    });
    expect(reads).toBe(1);
    // The read was cut short and the budget is spent: nothing is asked for, and the run does not fail.
    expect(result.redelivered).toBe(0);
    expect(t.github.posted).toEqual([]);
  });
});

// --- Limits and failures ---------------------------------------------------------------------------

describe('runRedelivery: limits and failures', () => {
  it('asks for at most 20 redeliveries a run, the oldest first, one after the other', async () => {
    const attempts = Array.from({ length: MAX_REDELIVERIES + 10 }, (_, i) =>
      failed(guid(i + 1), 60 + i, 502, { id: String(i + 1) }),
    );
    const t = setup(attempts);
    const result = await t.run();
    expect(result.redelivered).toBe(MAX_REDELIVERIES);
    // Id n is n-1 minutes older than id 1, so the oldest are the highest ids.
    expect(t.github.posted).toEqual(
      Array.from({ length: MAX_REDELIVERIES }, (_, i) => String(MAX_REDELIVERIES + 10 - i)),
    );
  });

  it('carries on after a failed request, then fails the run, having reported what it did', async () => {
    const t = setup([
      failed(guid(1), 90, 502, { id: '1' }),
      failed(guid(2), 80, 502, { id: '2' }),
      failed(guid(3), 70, 502, { id: '3' }),
    ]);
    t.github.failPost.set('2', 422);
    await expect(t.run()).rejects.toThrow('Redelivery failed for 1 delivery(ies)');
    expect(t.github.posted).toEqual(['1', '2', '3']);
    expect(t.metrics.totals.get('redelivered')).toBe(2);
    expect(t.logs).toEqual([
      JSON.stringify({ event: 'redeliver.failed', status: 422, error: 'GitHubAppError' }),
    ]);
  });

  it('flushes its metrics when the run fails, and fails before any request when the list cannot be read', async () => {
    let flushed = 0;
    const metrics = { ...createRecordingMetrics(), flush: () => (flushed += 1) };
    await expect(
      runRedelivery({
        secrets: {
          get: (name) =>
            Promise.resolve(name === 'github-app-private-key' ? privateKey : CLIENT_ID),
        },
        metrics,
        log: { error: () => undefined },
        fetch: () => Promise.resolve(new Response('{}', { status: 401 })),
        now: () => NOW,
      }),
    ).rejects.toMatchObject({ name: 'GitHubAppError', status: 401 });
    expect(flushed).toBe(1);
  });

  it('fails when a secret is not available', async () => {
    const t = setup([failed(guid(1), 30)]);
    await expect(
      runRedelivery({
        secrets: { get: () => Promise.reject(new Error('no secret')) },
        metrics: t.metrics,
        log: { error: () => undefined },
        fetch: t.github.fetch,
        now: () => NOW,
      }),
    ).rejects.toThrow('no secret');
    expect(t.github.calls).toEqual([]);
  });

  it('logs event names and counts only, never an id, a GUID or a token', async () => {
    const t = setup([failed(guid(1), 30, 502, { id: '123456' })]);
    t.github.failPost.set('123456', 500);
    await expect(t.run()).rejects.toThrow();
    const text = t.logs.join('\n') + JSON.stringify([...t.metrics.totals]);
    expect(text).not.toContain('123456');
    expect(text).not.toContain(guid(1));
    expect(text).not.toContain('BEGIN');
    expect(text).not.toContain(CLIENT_ID);
  });
});
