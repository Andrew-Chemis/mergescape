/**
 * The two calls the hourly redelivery makes as the GitHub App itself (not as a player): list the App's webhook
 * deliveries and ask GitHub to redeliver one. The App authenticates with a short-lived RS256 JWT signed with
 * its private key (no installation token, no dependency: `node:crypto` is enough). `fetch` is injected for
 * tests. Nothing here reads or returns a webhook payload; the delivery list holds none.
 */
import { createPrivateKey, sign } from 'node:crypto';
import { isRecord } from '@mergescape/shared';
import type { FetchLike } from './github';

const API = 'https://api.github.com';
const DELIVERIES_PATH = '/app/hook/deliveries';
const REQUEST_TIMEOUT_MS = 5000;

/** GitHub's advice: `iat` 60 seconds in the past against clock drift. */
const IAT_BACKDATE_SECONDS = 60;
/** GitHub refuses an `exp` more than 10 minutes ahead. The token lives 8 minutes from now. */
const JWT_LIFETIME_SECONDS = 9 * 60;

/** A GitHub call failed. `status` is the HTTP status, or 0 when GitHub could not be reached. */
export class GitHubAppError extends Error {
  constructor(readonly status: number) {
    super(`GitHub App request failed: ${status}`);
    this.name = 'GitHubAppError';
  }
}

const base64url = (value: string | Buffer): string => Buffer.from(value).toString('base64url');

/**
 * The App's JWT. GitHub accepts the App's client id as `iss`. The private key is the PEM GitHub issues
 * (PKCS#1, `BEGIN RSA PRIVATE KEY`); `createPrivateKey` reads PKCS#8 as well.
 */
export function createAppJwt(privateKeyPem: string, clientId: string, nowMs: number): string {
  const issuedAt = Math.floor(nowMs / 1000) - IAT_BACKDATE_SECONDS;
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iat: issuedAt, exp: issuedAt + JWT_LIFETIME_SECONDS, iss: clientId }),
  );
  const signature = sign(
    'RSA-SHA256',
    Buffer.from(`${header}.${claims}`),
    createPrivateKey(privateKeyPem),
  );
  return `${header}.${claims}.${base64url(signature)}`;
}

/** One attempt to deliver a webhook, as the delivery list reports it. */
export interface WebhookDelivery {
  /** The attempt's id, as the decimal string GitHub sent: it can exceed 2^53, so it is never a number. */
  id: string;
  /** Shared by the first attempt and every redelivery of it (the `X-GitHub-Delivery` header). */
  guid: string;
  /** Epoch milliseconds. */
  deliveredAt: number;
  /** True for an attempt made by a redelivery. */
  redelivery: boolean;
  /** The HTTP status our endpoint answered; 0 when it timed out or could not be reached. */
  statusCode: number;
}

export interface DeliveryPage {
  /** Newest first, as GitHub lists them. */
  deliveries: WebhookDelivery[];
  /** The next (older) page, or null on the last. Always an `https://api.github.com` deliveries URL. */
  next: string | null;
}

const NUMERIC_ID = /^[0-9]{1,19}$/;
const GUID = /^[A-Za-z0-9-]{8,64}$/;
const NEXT_LINK = /<([^>]+)>\s*;\s*rel="next"/;

/** The first page: the newest 100 attempts. */
export const FIRST_DELIVERIES_URL = `${API}${DELIVERIES_PATH}?per_page=100`;

/**
 * The URL of rel="next" in the Link header, only when it stays on the deliveries endpoint of
 * https://api.github.com: the JWT is sent to whatever this returns, so nothing else is followed.
 */
function nextUrl(link: string | null): string | null {
  const match = link === null ? null : NEXT_LINK.exec(link);
  if (!match?.[1]) {
    return null;
  }
  try {
    const url = new URL(match[1]);
    return url.origin === API && url.pathname === DELIVERIES_PATH ? url.toString() : null;
  } catch {
    return null;
  }
}

function toDelivery(entry: unknown): WebhookDelivery | null {
  if (!isRecord(entry)) {
    return null;
  }
  const { id, guid, delivered_at: deliveredAt, redelivery, status_code: statusCode } = entry;
  const time = typeof deliveredAt === 'string' ? Date.parse(deliveredAt) : Number.NaN;
  if (
    typeof id !== 'string' ||
    !NUMERIC_ID.test(id) ||
    typeof guid !== 'string' ||
    !GUID.test(guid) ||
    Number.isNaN(time)
  ) {
    return null;
  }
  return {
    id,
    guid,
    deliveredAt: time,
    redelivery: redelivery === true,
    // GitHub reports 0 for a timeout or a refused connection; a missing code is treated the same way.
    statusCode: typeof statusCode === 'number' && Number.isInteger(statusCode) ? statusCode : 0,
  };
}

function appHeaders(jwt: string): Record<string, string> {
  return {
    authorization: `Bearer ${jwt}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'mergescape',
  };
}

async function call(fetchFn: FetchLike, url: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetchFn(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    throw new GitHubAppError(0);
  }
  return response;
}

/** One page of the App's webhook deliveries, newest first. A delivery with a malformed field is skipped. */
export async function listDeliveries(
  fetchFn: FetchLike,
  jwt: string,
  url: string = FIRST_DELIVERIES_URL,
): Promise<DeliveryPage> {
  const response = await call(fetchFn, url, { method: 'GET', headers: appHeaders(jwt) });
  if (!response.ok) {
    throw new GitHubAppError(response.status);
  }
  let parsed: unknown;
  try {
    // A delivery id can be larger than 2^53, which JSON.parse would round to a different id. The ids are
    // quoted in the text first, so they reach the code as the exact digits GitHub sent. A delivery is flat,
    // and a quote inside a JSON string is escaped, so `"id":` only ever matches the key of a delivery.
    const text = (await response.text()).replace(/"id"\s*:\s*(\d+)(?![\d.eE+-])/g, '"id":"$1"');
    parsed = JSON.parse(text);
  } catch {
    throw new GitHubAppError(response.status);
  }
  if (!Array.isArray(parsed)) {
    throw new GitHubAppError(response.status);
  }
  const deliveries: WebhookDelivery[] = [];
  for (const entry of parsed as unknown[]) {
    const delivery = toDelivery(entry);
    if (delivery) {
      deliveries.push(delivery);
    }
  }
  return { deliveries, next: nextUrl(response.headers.get('link')) };
}

/** Ask GitHub to deliver an attempt again, with the same GUID and body. It answers 202 and does so later. */
export async function redeliver(
  fetchFn: FetchLike,
  jwt: string,
  deliveryId: string,
): Promise<void> {
  if (!NUMERIC_ID.test(deliveryId)) {
    throw new GitHubAppError(0);
  }
  const response = await call(fetchFn, `${API}${DELIVERIES_PATH}/${deliveryId}/attempts`, {
    method: 'POST',
    headers: appHeaders(jwt),
  });
  if (response.status !== 202) {
    throw new GitHubAppError(response.status);
  }
}
