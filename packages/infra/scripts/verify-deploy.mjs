// The post-deploy check (F-61): after the stack and the Pages site are published, ask the live addresses
// the five questions whose wrong answer means the game is broken for a player, and fail the workflow if any
// answer is wrong. It needs no AWS credentials and no secret: every request is one an anonymous visitor (or
// GitHub, for the ingest URL) could make.
//
//   SITE_URL      the published client (the `pages` job's page_url)
//   API_ORIGIN    the api Function URL, no trailing slash (the stack output ApiUrl)
//   INGEST_URL    the ingest Function URL (the stack output IngestUrl)
//   BADGE_ORIGIN  https://<the stack output BadgeDomain>
//   PAGES_ORIGIN  the Origin the api accepts (the PAGES_ORIGIN variable): the client's own origin
//
//   node packages/infra/scripts/verify-deploy.mjs
//
// A check is tried again with a growing pause, because Pages and CloudFront take a while to show a new
// deploy. Only names and statuses are printed: never a URL, a header or a body.
/* global fetch, URL, AbortSignal, setTimeout */
import { pathToFileURL } from 'node:url';

/** What the client's index.html says in its <title>. */
export const EXPECTED_TITLE = 'Mergescape';
/** Any login will do: an unknown one gets the neutral badge, and that is a 200 SVG too. */
export const BADGE_LOGIN = 'deploy-check';
export const ATTEMPTS = 8;
/** Seconds to wait before the second, third, ... attempt. The last one is repeated. */
export const BACKOFF_SECONDS = [5, 10, 20, 30];
export const REQUEST_TIMEOUT_MS = 10_000;

const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';

/** @typedef {{ name: string, ok: boolean, detail: string }} Outcome */

/** A request that failed to get an answer at all reads as status 0. */
async function ask(fetchFn, url, init) {
  try {
    return await fetchFn(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    return undefined;
  }
}

const statusOf = (response) => (response ? `status ${response.status}` : 'no answer');

/** The checks, each a function of the addresses that returns `{ ok, detail }`. */
export function checksFor(env, fetchFn) {
  const api = env.API_ORIGIN;
  return [
    {
      name: 'site',
      run: async () => {
        const response = await ask(fetchFn, env.SITE_URL, { method: 'GET' });
        if (response?.status !== 200) return { ok: false, detail: statusOf(response) };
        const text = await response.text();
        const title = /<title>\s*([^<]*?)\s*<\/title>/i.exec(text)?.[1];
        return title === EXPECTED_TITLE
          ? { ok: true, detail: 'status 200, expected title' }
          : { ok: false, detail: 'status 200, but not the expected title' };
      },
    },
    {
      name: 'auth-login',
      run: async () => {
        const response = await ask(fetchFn, `${api}/auth/login`, {
          method: 'GET',
          redirect: 'manual',
        });
        if (response?.status !== 302) return { ok: false, detail: statusOf(response) };
        const location = response.headers.get('location') ?? '';
        let target;
        try {
          target = new URL(location);
        } catch {
          return { ok: false, detail: 'status 302, but no usable location' };
        }
        const authorize = `${target.origin}${target.pathname}` === AUTHORIZE_URL;
        const clientId = target.searchParams.get('client_id');
        return authorize && clientId
          ? { ok: true, detail: 'status 302 to the GitHub authorize page, with a client_id' }
          : {
              ok: false,
              detail: authorize
                ? 'status 302 to the authorize page, but no client_id'
                : 'status 302, but not to the GitHub authorize page',
            };
      },
    },
    {
      name: 'me-unauthenticated',
      run: async () => {
        // The api checks Origin before the token: without it the answer is 403, not the 401 asked about.
        const response = await ask(fetchFn, `${api}/me`, {
          method: 'GET',
          headers: { origin: env.PAGES_ORIGIN },
        });
        return { ok: response?.status === 401, detail: statusOf(response) };
      },
    },
    {
      name: 'ingest-unsigned',
      run: async () => {
        const response = await ask(fetchFn, env.INGEST_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        });
        return { ok: response?.status === 401, detail: statusOf(response) };
      },
    },
    {
      name: 'badge',
      run: async () => {
        const response = await ask(fetchFn, `${env.BADGE_ORIGIN}/badge/${BADGE_LOGIN}.svg`, {
          method: 'GET',
        });
        if (response?.status !== 200) return { ok: false, detail: statusOf(response) };
        const type = response.headers.get('content-type') ?? '';
        const text = await response.text();
        return type.startsWith('image/svg+xml') && text.includes('<svg')
          ? { ok: true, detail: 'status 200, an SVG' }
          : { ok: false, detail: 'status 200, but not an SVG' };
      },
    },
  ];
}

const REQUIRED = ['SITE_URL', 'API_ORIGIN', 'INGEST_URL', 'BADGE_ORIGIN', 'PAGES_ORIGIN'];

/** An https address, or http on this machine (the tests start a server). Returns the problem, or null. */
function badAddress(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return 'is not an address';
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  return url.protocol === 'https:' || (local && url.protocol === 'http:') ? null : 'is not https';
}

/** The addresses from the environment, with the problems found: a name for each missing or malformed one. */
export function readEnv(source) {
  const env = {};
  const problems = [];
  for (const name of REQUIRED) {
    const value = (source[name] ?? '').trim();
    if (value === '') {
      problems.push(`${name} is not set`);
      continue;
    }
    const bad = badAddress(value);
    if (bad) problems.push(`${name} ${bad}`);
    env[name] = name === 'SITE_URL' || name === 'INGEST_URL' ? value : value.replace(/\/+$/, '');
  }
  return { env, problems };
}

/**
 * Run every check, each with up to `attempts` tries and a growing pause between them, all at once.
 * @returns {Promise<Outcome[]>}
 */
export async function verifyDeploy(env, options = {}) {
  const fetchFn = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const attempts = options.attempts ?? ATTEMPTS;
  const log = options.log ?? (() => undefined);
  return Promise.all(
    checksFor(env, fetchFn).map(async (check) => {
      let result = { ok: false, detail: 'not run' };
      for (let attempt = 1; attempt <= attempts; attempt += 1) {
        result = await check.run();
        if (result.ok) break;
        log(`${check.name}: ${result.detail} (attempt ${attempt} of ${attempts})`);
        if (attempt < attempts) {
          await sleep(BACKOFF_SECONDS[Math.min(attempt, BACKOFF_SECONDS.length) - 1] * 1000);
        }
      }
      return { name: check.name, ...result };
    }),
  );
}

async function main() {
  const { env, problems } = readEnv(process.env);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`::error::${problem}`);
    return 1;
  }
  const outcomes = await verifyDeploy(env, { log: (line) => console.log(`retry  ${line}`) });
  for (const outcome of outcomes) {
    console.log(`${outcome.ok ? 'ok    ' : 'FAILED'} ${outcome.name}: ${outcome.detail}`);
  }
  const failed = outcomes.filter((outcome) => !outcome.ok);
  if (failed.length > 0) {
    console.error(
      `::error::${failed.length} post-deploy check(s) failed: ${failed.map((o) => o.name).join(', ')}`,
    );
    return 1;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
