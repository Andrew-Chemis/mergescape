import { Db } from '../src/db';
import type { DocClient } from '../src/db';
import { createIngestHandler } from '../src/handlers/ingest';
import type { Logger } from '../src/log';
import { createRecordingMetrics } from '../src/metrics';
import type { Secrets } from '../src/secrets';
import { FakeDynamo } from './fake-dynamo';
import { TABLE_NAME } from './support';
import { AUTHOR_ID, INSTALLATION_ID, MERGER_ID, REVIEWER_ID, WEBHOOK_SECRET } from './webhooks';

/** Monday 2026-11-09 12:00 UTC: the day of the fixtures' timestamps. */
export const START = Date.UTC(2026, 10, 9, 12, 0, 0);

/**
 * The seed every test run starts with. It makes the week's Mogul The Two-Pizza Boss, whose modifier applies
 * only once the Raid act has cleared, so fixture tests that stay short of that score exactly as the shared
 * scorer says without a Mogul (the next week's Mogul is The Rocket Man).
 */
export const SEED = 1;

/** The operations the ingest role may call (Requirement 12.2): no DeleteItem, no BatchWriteItem. */
export const INGEST_ROLE = ['PutItem', 'GetItem', 'UpdateItem', 'Query'] as const;

export interface Harness {
  fake: FakeDynamo;
  db: Db;
  metrics: ReturnType<typeof createRecordingMetrics>;
  /** Every line the handler logged. */
  logs: string[];
  clock: { now: number };
  handler: ReturnType<typeof createIngestHandler>;
  /** Create a signed-in player (a profile with the given installations). */
  signIn(id: number, installations?: number[], login?: string): Promise<void>;
}

/**
 * The ingest handler over an in-memory table restricted to the ingest role's DynamoDB operations. A review
 * does not wait for its inline comments unless a test asks for it with `reviewSettleMs`.
 */
export function makeIngestHarness({ reviewSettleMs = 0 } = {}): Harness {
  const fake = new FakeDynamo({ tableName: TABLE_NAME, allowedOperations: INGEST_ROLE });
  const db = new Db(fake as unknown as DocClient, TABLE_NAME);
  const metrics = createRecordingMetrics();
  const logs: string[] = [];
  const log: Logger = {
    error(event, context, error) {
      logs.push(
        JSON.stringify({
          event,
          ...context,
          error: error instanceof Error ? error.name : undefined,
        }),
      );
    },
  };
  const secrets: Secrets = { get: () => Promise.resolve(WEBHOOK_SECRET) };
  const clock = { now: START };
  const handler = createIngestHandler({
    db,
    secrets,
    metrics,
    log,
    now: () => clock.now,
    newSeed: () => SEED,
    reviewSettleMs,
  });
  return {
    fake,
    db,
    metrics,
    logs,
    clock,
    handler,
    async signIn(id, installations = [INSTALLATION_ID], login = `player-${id}`) {
      // In production the api service does this at sign-in (an UpdateItem, which the ingest role also has).
      await db.upsertProfileOnLogin({ id, login, installations, nowMs: START - 86_400_000 });
    },
  };
}

export const PLAYERS = { author: AUTHOR_ID, reviewer: REVIEWER_ID, merger: MERGER_ID };
