import {
  createAppJwt,
  FIRST_DELIVERIES_URL,
  GitHubAppError,
  listDeliveries,
  redeliver,
} from './github-app';
import type { WebhookDelivery } from './github-app';
import type { FetchLike } from './github';
import type { Logger } from './log';
import type { Metrics } from './metrics';
import type { Secrets } from './secrets';

/** The EventBridge input of the hourly schedule (`{"action":"redeliver"}`, set on the rule in the CDK stack). */
export interface RedeliverEvent {
  action: 'redeliver';
}

/** True for the scheduled invocation and only for it, as `isRolloverEvent` is for the weekly one. */
export function isRedeliverEvent(event: unknown): event is RedeliverEvent {
  return (
    typeof event === 'object' &&
    event !== null &&
    !('requestContext' in event) &&
    (event as { action?: unknown }).action === 'redeliver'
  );
}

const HOUR_MS = 60 * 60 * 1000;
/** GitHub can redeliver only what happened in the past 3 days; the look-back stops a little short of that. */
export const LOOKBACK_MS = 3 * 24 * HOUR_MS - 6 * HOUR_MS;
/** At most 1000 attempts are read per run (100 a page). */
export const MAX_PAGES = 10;
/** A delivery whose latest attempt is younger than this is still in flight, or its retry is. */
export const MIN_AGE_MS = 5 * 60 * 1000;
/** The first attempt plus four redeliveries. */
export const MAX_ATTEMPTS = 5;
/** What one run asks GitHub to redeliver: a backlog drains over several hours instead of flooding `ingest`. */
export const MAX_REDELIVERIES = 20;
/** A run stops reading and asking this long after it began; the `api` function's limit is 60 s. */
export const RUN_BUDGET_MS = 40_000;
/**
 * A delivery that used up its attempts is counted as abandoned by the run that follows its last attempt, and
 * not again, so the alarm on it ends when the next hour passes without a new one. Two runs' worth of time.
 */
export const ABANDONED_REPORT_MS = 2 * HOUR_MS;

export interface RedeliverContext {
  secrets: Secrets;
  metrics: Metrics;
  log: Logger;
  fetch: FetchLike;
  /** Epoch milliseconds. */
  now: () => number;
}

export interface RedeliverResult {
  statusCode: 200;
  /** Redeliveries GitHub accepted in this run. */
  redelivered: number;
  /** Deliveries that used up their attempts, or were refused, since the previous run. */
  abandoned: number;
}

/** A timeout or refused connection (status 0), too many requests, or a server error: a retry can fix these. */
const canRetry = (statusCode: number): boolean =>
  statusCode === 0 || statusCode === 429 || (statusCode >= 500 && statusCode <= 599);

/** `ingest` refuses a body over 256 KB on purpose (Requirement 1.4), so a 413 is an answer, not a fault. */
const PAYLOAD_TOO_LARGE = 413;

const succeeded = (delivery: WebhookDelivery): boolean =>
  delivery.statusCode >= 200 && delivery.statusCode <= 299;

/**
 * The attempts of the look-back, newest first. `complete` is false when the page limit or the time budget ended
 * the read before the look-back was reached.
 */
async function readDeliveries(
  ctx: RedeliverContext,
  jwt: string,
  since: number,
  deadline: number,
): Promise<{ deliveries: WebhookDelivery[]; complete: boolean }> {
  const deliveries: WebhookDelivery[] = [];
  let url = FIRST_DELIVERIES_URL;
  for (let page = 1; ; page += 1) {
    const result = await listDeliveries(ctx.fetch, jwt, url);
    deliveries.push(...result.deliveries.filter((delivery) => delivery.deliveredAt >= since));
    const oldest = result.deliveries.at(-1);
    // GitHub lists newest first: a page that reaches past the look-back, or the last page, ends the read.
    if (result.next === null || oldest === undefined || oldest.deliveredAt < since) {
      return { deliveries, complete: true };
    }
    if (page >= MAX_PAGES || ctx.now() >= deadline) {
      return { deliveries, complete: false };
    }
    url = result.next;
  }
}

/**
 * Hourly redelivery (Requirement 1.8, gap F-57). GitHub never retries a failed webhook delivery, so a delivery
 * that `ingest` missed (a timeout, a throttle, a 5xx) would stay lost. This lists the App's recent deliveries,
 * finds the ones that failed for a reason a retry can fix, and asks GitHub to redeliver them with the same GUID
 * and body. `ingest` dedupes on the GUID and on the body for 7 days, so a delivery that did get processed
 * before it timed out is not scored twice, and a redelivery that fails again is simply tried again next hour.
 *
 * A GUID needs a redelivery when none of its attempts in the look-back succeeded (2xx), its latest attempt
 * failed with a retryable status, that attempt is older than `MIN_AGE_MS` and fewer than `MAX_ATTEMPTS` were
 * made. A 4xx other than 429 is never retried, because the same request would get the same answer; it is counted
 * as abandoned at once, so that a wrong webhook secret (a 401 on every delivery) raises the alarm.
 *
 * The attempts of a GUID are all newer than its first one. When the read stopped short of the look-back, a GUID
 * whose first attempt was not read may have a success on a page that was not read, so it is left alone.
 *
 * A failed request does not stop the rest; the run then fails so that Lambda records an error, and the
 * asynchronous retry of that run finds the earlier attempts too young to repeat. Only event names and counts
 * are logged.
 */
export async function runRedelivery(ctx: RedeliverContext): Promise<RedeliverResult> {
  const started = ctx.now();
  const deadline = started + RUN_BUDGET_MS;
  let redelivered = 0;
  let abandoned = 0;
  let failed = 0;
  try {
    const [clientId, privateKey] = await Promise.all([
      ctx.secrets.get('github-oauth-client-id'),
      ctx.secrets.get('github-app-private-key'),
    ]);
    const jwt = createAppJwt(privateKey, clientId, started);
    const { deliveries, complete } = await readDeliveries(
      ctx,
      jwt,
      started - LOOKBACK_MS,
      deadline,
    );
    if (!complete) {
      ctx.log.error('redeliver.look_back_cut_short', { attempts: deliveries.length });
    }

    const byGuid = new Map<string, WebhookDelivery[]>();
    for (const delivery of deliveries) {
      byGuid.set(delivery.guid, [...(byGuid.get(delivery.guid) ?? []), delivery]);
    }

    const retry: WebhookDelivery[] = [];
    for (const attempts of byGuid.values()) {
      attempts.sort((a, b) => b.deliveredAt - a.deliveredAt);
      const latest = attempts[0];
      if (
        latest === undefined ||
        attempts.some(succeeded) ||
        latest.statusCode === PAYLOAD_TOO_LARGE
      ) {
        continue;
      }
      if (!complete && attempts.every((attempt) => attempt.redelivery)) {
        continue;
      }
      const age = started - latest.deliveredAt;
      // A refusal (a 401 means the webhook secret no longer matches) is as lost as a delivery out of attempts.
      if (attempts.length >= MAX_ATTEMPTS || !canRetry(latest.statusCode)) {
        if (age < ABANDONED_REPORT_MS) {
          abandoned += 1;
        }
      } else if (age >= MIN_AGE_MS) {
        retry.push(latest);
      }
    }

    // The oldest first: they are the ones about to fall out of GitHub's 3 days.
    retry.sort((a, b) => a.deliveredAt - b.deliveredAt);
    for (const delivery of retry.slice(0, MAX_REDELIVERIES)) {
      if (ctx.now() >= deadline) {
        break;
      }
      try {
        await redeliver(ctx.fetch, jwt, delivery.id);
        redelivered += 1;
      } catch (error) {
        failed += 1;
        ctx.log.error(
          'redeliver.failed',
          { status: error instanceof GitHubAppError ? error.status : 0 },
          error,
        );
      }
    }
    ctx.metrics.count('redelivered', redelivered);
    ctx.metrics.count('redelivery_abandoned', abandoned);
  } finally {
    ctx.metrics.flush();
  }

  if (failed > 0) {
    throw new Error(`Redelivery failed for ${failed} delivery(ies)`);
  }
  return { statusCode: 200, redelivered, abandoned };
}
