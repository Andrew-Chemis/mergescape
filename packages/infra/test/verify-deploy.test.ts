/**
 * The post-deploy check (F-61): `scripts/verify-deploy.mjs` asks the live site, api, ingest and badge
 * addresses five questions and fails when an answer is wrong. The addresses are fakes here, and a real local
 * server answers once, to prove that the request really carries the Origin header that `/me` needs.
 */
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  ATTEMPTS,
  BACKOFF_SECONDS,
  BADGE_LOGIN,
  EXPECTED_TITLE,
  readEnv,
  verifyDeploy,
} from '../scripts/verify-deploy.mjs';
import type { DeployEnv } from '../scripts/verify-deploy.mjs';

const ENV: DeployEnv = {
  SITE_URL: 'https://octocat.github.io/mergescape/',
  API_ORIGIN: 'https://api.example.test',
  INGEST_URL: 'https://ingest.example.test/',
  BADGE_ORIGIN: 'https://badge.example.test',
  PAGES_ORIGIN: 'https://octocat.github.io',
};

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** A healthy deploy, with any one answer replaced. */
function deploy(overrides: Record<string, () => Response | Promise<Response>> = {}): Fetch {
  const answers: Record<string, () => Response> = {
    site: () => new Response(`<html><title>${EXPECTED_TITLE}</title></html>`, { status: 200 }),
    login: () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://github.com/login/oauth/authorize?client_id=Iv1.abc&state=s' },
      }),
    me: () => new Response('{"error":"unauthorized"}', { status: 401 }),
    ingest: () => new Response('{"error":"invalid_signature"}', { status: 401 }),
    badge: () =>
      new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', {
        status: 200,
        headers: { 'content-type': 'image/svg+xml; charset=utf-8' },
      }),
  };
  return (url, init) => {
    const key = url.startsWith(ENV.SITE_URL)
      ? 'site'
      : url.endsWith('/auth/login')
        ? 'login'
        : url.endsWith('/me')
          ? 'me'
          : url.startsWith(ENV.INGEST_URL)
            ? 'ingest'
            : url.includes('/badge/')
              ? 'badge'
              : 'unknown';
    void init;
    const answer = overrides[key] ?? answers[key];
    if (!answer) throw new Error(`unexpected request to ${url}`);
    return Promise.resolve(answer());
  };
}

const run = async (fetchFn: Fetch, attempts = 1) => {
  const slept: number[] = [];
  const logs: string[] = [];
  const outcomes = await verifyDeploy(ENV, {
    fetch: fetchFn,
    attempts,
    sleep: (ms) => {
      slept.push(ms);
      return Promise.resolve();
    },
    log: (line) => logs.push(line),
  });
  return { outcomes, slept, logs };
};

const failing = (outcomes: { name: string; ok: boolean }[]) =>
  outcomes.filter((outcome) => !outcome.ok).map((outcome) => outcome.name);

describe('readEnv', () => {
  const good = { ...ENV };

  it('takes the five addresses and trims a trailing slash from the origins', () => {
    const { env, problems } = readEnv({
      ...good,
      API_ORIGIN: 'https://api.example.test/',
      BADGE_ORIGIN: 'https://badge.example.test//',
    });
    expect(problems).toEqual([]);
    expect(env.API_ORIGIN).toBe('https://api.example.test');
    expect(env.BADGE_ORIGIN).toBe('https://badge.example.test');
    expect(env.SITE_URL).toBe(ENV.SITE_URL);
  });

  it('names every address that is missing, empty, not https or not an address', () => {
    const { problems } = readEnv({
      SITE_URL: 'http://octocat.github.io/',
      API_ORIGIN: '   ',
      INGEST_URL: 'not an address',
      PAGES_ORIGIN: 'https://octocat.github.io',
    });
    expect(problems).toEqual([
      'SITE_URL is not https',
      'API_ORIGIN is not set',
      'INGEST_URL is not an address',
      'BADGE_ORIGIN is not set',
    ]);
  });

  it('allows http for this machine only', () => {
    expect(readEnv({ ...good, API_ORIGIN: 'http://127.0.0.1:8080' }).problems).toEqual([]);
    expect(readEnv({ ...good, API_ORIGIN: 'http://example.test' }).problems).toEqual([
      'API_ORIGIN is not https',
    ]);
  });
});

describe('verifyDeploy', () => {
  it('passes a healthy deploy, naming each check and its status', async () => {
    const { outcomes, logs } = await run(deploy());
    expect(outcomes).toEqual([
      { name: 'site', ok: true, detail: 'status 200, expected title' },
      {
        name: 'auth-login',
        ok: true,
        detail: 'status 302 to the GitHub authorize page, with a client_id',
      },
      { name: 'me-unauthenticated', ok: true, detail: 'status 401' },
      { name: 'ingest-unsigned', ok: true, detail: 'status 401' },
      { name: 'badge', ok: true, detail: 'status 200, an SVG' },
    ]);
    expect(logs).toEqual([]);
  });

  it('asks /auth/login without following the redirect, and /me with the Pages origin', async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const inner = deploy();
    await run((url, init) => {
      seen.push({ url, ...(init ? { init } : {}) });
      return inner(url, init);
    });
    const login = seen.find((request) => request.url.endsWith('/auth/login'));
    expect(login?.init?.redirect).toBe('manual');
    const me = seen.find((request) => request.url.endsWith('/me'));
    expect(me?.init?.headers).toEqual({ origin: ENV.PAGES_ORIGIN });
    const ingest = seen.find((request) => request.url === ENV.INGEST_URL);
    expect(ingest?.init?.method).toBe('POST');
    expect(JSON.stringify(ingest?.init?.headers ?? {})).not.toMatch(/signature/i);
    expect(seen.find((request) => request.url.includes('/badge/'))?.url).toBe(
      `${ENV.BADGE_ORIGIN}/badge/${BADGE_LOGIN}.svg`,
    );
  });

  const cases: [string, string, Record<string, () => Response>][] = [
    ['site', 'a site that is not found', { site: () => new Response('nope', { status: 404 }) }],
    ['site', 'a page with another title', { site: () => new Response('<title>Hello</title>') }],
    ['site', 'a page with no title', { site: () => new Response('<html></html>') }],
    ['auth-login', 'a login that answers 200', { login: () => new Response('ok') }],
    ['auth-login', 'a login that answers 500', { login: () => new Response('', { status: 500 }) }],
    [
      'auth-login',
      'a login that redirects somewhere else',
      {
        login: () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://evil.example/login/oauth/authorize?client_id=x' },
          }),
      },
    ],
    [
      'auth-login',
      'a login that redirects to github.com but not the authorize page',
      {
        login: () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://github.com/login?client_id=x' },
          }),
      },
    ],
    [
      'auth-login',
      'a login whose authorize link has no client_id',
      {
        login: () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://github.com/login/oauth/authorize?state=s' },
          }),
      },
    ],
    [
      'auth-login',
      'a login with no location',
      { login: () => new Response(null, { status: 302 }) },
    ],
    [
      'me-unauthenticated',
      'a /me that lets an anonymous caller in',
      { me: () => new Response('{}') },
    ],
    [
      'me-unauthenticated',
      'a /me that says 403 (the Origin check)',
      { me: () => new Response('{}', { status: 403 }) },
    ],
    [
      'me-unauthenticated',
      'a /me that fails with 500',
      { me: () => new Response('{}', { status: 500 }) },
    ],
    [
      'ingest-unsigned',
      'an ingest that accepts an unsigned post',
      { ingest: () => new Response('{}') },
    ],
    [
      'ingest-unsigned',
      'an ingest that cannot load its secret (500)',
      { ingest: () => new Response('{}', { status: 500 }) },
    ],
    ['badge', 'a badge that is not found', { badge: () => new Response('', { status: 404 }) }],
    [
      'badge',
      'a badge that is HTML',
      { badge: () => new Response('<svg></svg>', { headers: { 'content-type': 'text/html' } }) },
    ],
    [
      'badge',
      'a badge that is an empty SVG response',
      { badge: () => new Response('', { headers: { 'content-type': 'image/svg+xml' } }) },
    ],
  ];
  for (const [name, title, overrides] of cases) {
    it(`fails ${name} for ${title}, and only ${name}`, async () => {
      const { outcomes } = await run(deploy(overrides));
      expect(failing(outcomes)).toEqual([name]);
    });
  }

  it('fails the check, not the run, when an address gives no answer at all', async () => {
    const { outcomes } = await run(
      deploy({
        badge: () => Promise.reject(new Error('getaddrinfo ENOTFOUND')) as unknown as Response,
      }),
    );
    expect(outcomes.find((outcome) => outcome.name === 'badge')).toEqual({
      name: 'badge',
      ok: false,
      detail: 'no answer',
    });
    expect(failing(outcomes)).toEqual(['badge']);
  });

  it('tries again with a growing pause, and passes when the deploy shows up', async () => {
    let calls = 0;
    const { outcomes, slept, logs } = await run(
      deploy({
        site: () => {
          calls += 1;
          return calls < 3
            ? new Response('', { status: 404 })
            : new Response(`<title>${EXPECTED_TITLE}</title>`);
        },
      }),
      ATTEMPTS,
    );
    expect(failing(outcomes)).toEqual([]);
    expect(calls).toBe(3);
    expect(slept).toEqual([5000, 10000]);
    expect(logs).toEqual([
      'site: status 404 (attempt 1 of 8)',
      'site: status 404 (attempt 2 of 8)',
    ]);
  });

  it('gives up after its attempts, pausing 5, 10, 20 and then 30 seconds', async () => {
    let calls = 0;
    const { outcomes, slept } = await run(
      deploy({
        badge: () => {
          calls += 1;
          return new Response('', { status: 502 });
        },
      }),
      ATTEMPTS,
    );
    expect(failing(outcomes)).toEqual(['badge']);
    expect(calls).toBe(ATTEMPTS);
    expect(BACKOFF_SECONDS).toEqual([5, 10, 20, 30]);
    expect(slept).toEqual([5, 10, 20, 30, 30, 30, 30].map((seconds) => seconds * 1000));
  });

  it('prints names and statuses only: no address, header, body or client id', async () => {
    const { outcomes, logs } = await run(
      deploy({
        login: () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://github.com/login/oauth/authorize?state=secret-state' },
          }),
        me: () => new Response('{"token":"leaked"}', { status: 500 }),
      }),
      2,
    );
    const text = JSON.stringify([outcomes, logs]);
    for (const forbidden of [
      'example.test',
      'octocat',
      'secret-state',
      'leaked',
      'Iv1',
      'github.com',
    ]) {
      expect(text).not.toContain(forbidden);
    }
  });
});

describe('verifyDeploy against a real server', () => {
  it('sends the Origin header that /me needs, and a POST without a signature to ingest', async () => {
    const seen: string[] = [];
    const server = createServer((request: IncomingMessage, response: ServerResponse) => {
      const path = request.url ?? '';
      seen.push(`${request.method ?? ''} ${path} origin=${String(request.headers.origin)}`);
      if (path === '/') {
        response
          .writeHead(200, { 'content-type': 'text/html' })
          .end(`<title>${EXPECTED_TITLE}</title>`);
      } else if (path === '/auth/login') {
        response
          .writeHead(302, {
            location: 'https://github.com/login/oauth/authorize?client_id=Iv1.abc',
          })
          .end();
      } else if (path === '/me') {
        response.writeHead(request.headers.origin === ENV.PAGES_ORIGIN ? 401 : 403).end('{}');
      } else if (path === '/ingest') {
        response.writeHead(request.method === 'POST' ? 401 : 405).end('{}');
      } else if (path.startsWith('/badge/')) {
        response.writeHead(200, { 'content-type': 'image/svg+xml' }).end('<svg></svg>');
      } else {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const { env, problems } = readEnv({
        SITE_URL: `${origin}/`,
        API_ORIGIN: origin,
        INGEST_URL: `${origin}/ingest`,
        BADGE_ORIGIN: origin,
        PAGES_ORIGIN: ENV.PAGES_ORIGIN,
      });
      expect(problems).toEqual([]);
      const outcomes = await verifyDeploy(env as DeployEnv, {
        attempts: 1,
        sleep: () => Promise.resolve(),
      });
      expect(outcomes.filter((outcome) => !outcome.ok)).toEqual([]);
      expect(seen).toContain(`GET /me origin=${ENV.PAGES_ORIGIN}`);
      expect(seen).toContain('POST /ingest origin=undefined');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
