/**
 * Production wiring shared by the Lambda entry points: real AWS clients built once per container, lazily,
 * so importing a handler (in a test, say) needs no environment and makes no network call.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { DynamoDBClientConfig } from '@aws-sdk/client-dynamodb';
import { SSMClient } from '@aws-sdk/client-ssm';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { loadConfig } from './config';
import type { Config } from './config';
import { Db } from './db';
import { createLogger } from './log';
import type { Logger } from './log';
import { createSecrets } from './secrets';
import type { Secrets } from './secrets';

export interface Runtime {
  config: Config;
  db: Db;
  secrets: Secrets;
  log: Logger;
}

/**
 * Tries per DynamoDB call, the first one included (the SDK's own default is 3). The table has 5 write units,
 * so a burst is throttled for a moment, and a call that gives up is a 500 and a webhook GitHub does not send
 * again by itself. This rides out a short throttle only: a table asked for more than it gives for longer than
 * that still fails, and no number of tries solves sustained overload.
 *
 * The SDK waits between tries, a random time under a ceiling: for a throttled call 500, 1,000, 2,000 and
 * 4,000 ms, so just under 7.5 s at worst (half that on average) for one call; for a server error or a timeout
 * 100 to 800 ms, 1.5 s at worst. That is not counted in `MAX_DELIVERY_WAIT_MS`, and every call backs off on
 * its own, so a badly throttled delivery CAN run past the ingest Lambda's 10 s (6 s of its own waiting and one
 * call's 7.5 s are already 13.5 s). The Lambda is then killed: its claim on the delivery lapses with the
 * lease, and "Redeliver" in GitHub finishes it.
 */
export const DYNAMODB_MAX_ATTEMPTS = 5;

/** The DynamoDB client of production; tests pass their own request handler. */
export function createDynamoClient(options: DynamoDBClientConfig = {}): DynamoDBClient {
  return new DynamoDBClient({ ...options, maxAttempts: DYNAMODB_MAX_ATTEMPTS });
}

let cached: Runtime | undefined;

export function getRuntime(): Runtime {
  if (!cached) {
    const config = loadConfig();
    const log = createLogger();
    const documentClient = DynamoDBDocumentClient.from(createDynamoClient());
    cached = {
      config,
      log,
      db: new Db(documentClient, config.tableName),
      secrets: createSecrets({ ssm: new SSMClient({}), prefix: config.ssmPrefix, log }),
    };
  }
  return cached;
}
