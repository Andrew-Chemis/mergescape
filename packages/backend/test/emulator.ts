/**
 * The backend tests against a real DynamoDB engine (Requirement 18.3): the AWS Emulator.
 *
 * `pnpm test:emulator` (tools/with-emulator.mjs) starts the emulator and sets `AWS_EMULATOR_ENDPOINT`. With it,
 * every call a test's handlers make through `FakeDynamo` is also sent, in the same order, to a table of its own on
 * that server. The handlers get the server's answer (the fake's on fake timers, see `repeat`), and the test fails
 * if the two ever answer differently or end with different items. So the whole suite runs against DynamoDB, and
 * the fake is proven to behave like it for the runs that have no server.
 *
 * Without the variable nothing here runs and the suite needs no server. CI always sets it.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { CreateTableCommand, DescribeTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { CreateTableCommandInput } from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb';
import type { BatchWriteCommandInput, BatchWriteCommandOutput } from '@aws-sdk/lib-dynamodb';
import { vi } from 'vitest';

type Item = Record<string, unknown>;

export const EMULATOR_ENDPOINT = process.env['AWS_EMULATOR_ENDPOINT'];

/** The key pair the emulator made for this run. It works nowhere else, and the tests read no other. */
function emulatorCredentials(): { accessKeyId: string; secretAccessKey: string } {
  const file = readFileSync(process.env['AWS_EMULATOR_CREDENTIALS_FILE'] ?? '', 'utf8');
  const read = (name: string): string =>
    new RegExp(`^${name}\\s*=\\s*(\\S+)`, 'm').exec(file)?.[1] ?? '';
  return {
    accessKeyId: read('aws_access_key_id'),
    secretAccessKey: read('aws_secret_access_key'),
  };
}

/** The output fields the repository can see. Everything else (`$metadata`) differs by nature. */
const COMPARED = ['Item', 'Items', 'Count', 'Attributes', 'LastEvaluatedKey'] as const;

let sharedClient: DynamoDBClient | undefined;

function rawClient(): DynamoDBClient {
  if (!EMULATOR_ENDPOINT) {
    throw new Error('AWS_EMULATOR_ENDPOINT is not set');
  }
  sharedClient ??= new DynamoDBClient({
    endpoint: EMULATOR_ENDPOINT,
    region: 'us-east-1',
    credentials: emulatorCredentials(),
    // One partition takes about 1,000 writes a second whatever the table's capacity; wait it out.
    maxAttempts: 10,
  });
  return sharedClient;
}

/** The emulator enforces capacity, and a suite that sends a week of play in seconds would be throttled at 5. */
const CAPACITY = { ReadCapacityUnits: 10_000, WriteCapacityUnits: 10_000 };

/**
 * The table as the CDK stack declares it, read from the template snapshot the infra tests pin, with two
 * differences: `CAPACITY`, and TTL left off. The emulator expires items by the real clock, and the tests' clock is
 * a fixed week in the past, so it would delete items while a test still uses them. `expireTtl` covers expiry.
 */
function tableDefinition(): CreateTableCommandInput {
  const template = JSON.parse(
    readFileSync(
      new URL('../../infra/test/__snapshots__/mergescape.template.json', import.meta.url),
      'utf8',
    ),
  ) as { Resources: Record<string, { Type: string; Properties: Record<string, unknown> }> };
  const resource = Object.values(template.Resources).find(
    ({ Type }) => Type === 'AWS::DynamoDB::Table',
  );
  if (!resource) {
    throw new Error('the CDK template snapshot has no DynamoDB table');
  }
  // `TimeToLiveSpecification` is no field of CreateTable, so the SDK leaves it out.
  const table = resource.Properties as unknown as CreateTableCommandInput;
  return {
    ...table,
    ProvisionedThroughput: CAPACITY,
    GlobalSecondaryIndexes: table.GlobalSecondaryIndexes?.map((index) => ({
      ...index,
      ProvisionedThroughput: CAPACITY,
    })),
  };
}

export interface LocalTable {
  /** A document client whose commands, written for `tableName`, go to this table. */
  client: { send(command: unknown): Promise<Record<string, unknown>> };
  items(): Promise<Item[]>;
  /** Delete every item in `items`, which must be all of them. */
  empty(items: Item[]): Promise<void>;
}

/** Create an empty table on the server. Tests address it as `tableName`; its real name is unique. */
export async function createLocalTable(tableName: string): Promise<LocalTable> {
  const realName = `${tableName}-${randomUUID()}`;
  const raw = rawClient();
  const documents = DynamoDBDocumentClient.from(raw);
  await raw.send(new CreateTableCommand({ ...tableDefinition(), TableName: realName }));
  // As on AWS, a new table refuses calls until it is ACTIVE.
  for (;;) {
    const { Table } = await raw.send(new DescribeTableCommand({ TableName: realName }));
    if (Table?.TableStatus === 'ACTIVE') {
      break;
    }
    await delay(10);
  }
  const rename = (name: string): string => (name === tableName ? realName : name);
  const restore = (name: string): string => (name === realName ? tableName : name);
  const renameKeys = (
    tables: Record<string, unknown>,
    to: (name: string) => string,
  ): Record<string, unknown> =>
    Object.fromEntries(Object.entries(tables).map(([name, rows]) => [to(name), rows]));
  return {
    client: {
      async send(command) {
        const { constructor, input } = command as {
          constructor: new (input: unknown) => Parameters<typeof documents.send>[0];
          input: { TableName?: string; RequestItems?: Record<string, unknown> };
        };
        const output = (await documents.send(
          new constructor({
            ...input,
            ...(input.TableName === undefined ? {} : { TableName: rename(input.TableName) }),
            ...(input.RequestItems === undefined
              ? {}
              : { RequestItems: renameKeys(input.RequestItems, rename) }),
          }),
        )) as Record<string, unknown>;
        // What a throttled batch left undone, under the name the caller knows, so that it can retry.
        const left = output.UnprocessedItems as Record<string, unknown> | undefined;
        return left ? { ...output, UnprocessedItems: renameKeys(left, restore) } : output;
      },
    },
    async items() {
      const items: Item[] = [];
      let start: Item | undefined;
      do {
        const page = await documents.send(
          new ScanCommand({ TableName: realName, ConsistentRead: true, ExclusiveStartKey: start }),
        );
        items.push(...(page.Items ?? []));
        start = page.LastEvaluatedKey;
      } while (start);
      return items;
    },
    async empty(items) {
      for (let start = 0; start < items.length; start += 25) {
        const requests = items
          .slice(start, start + 25)
          .map(({ PK, SK }) => ({ DeleteRequest: { Key: { PK, SK } } }));
        let RequestItems: BatchWriteCommandInput['RequestItems'] = { [realName]: requests };
        // A throttled batch comes back in part, not as an error.
        while (RequestItems && Object.keys(RequestItems).length > 0) {
          const output: BatchWriteCommandOutput = await documents.send(
            new BatchWriteCommand({ RequestItems }),
          );
          RequestItems = output.UnprocessedItems;
        }
      }
    },
  };
}

/**
 * Emptied tables ready for the next test of this file. A new table takes the emulator two seconds to make, as
 * it does AWS, so tests share them instead of each making its own.
 */
const spareTables: LocalTable[] = [];

type Outcome = { output: Record<string, unknown> } | { error: unknown };

function describeOutcome(command: unknown, outcome: Outcome): unknown {
  if ('error' in outcome) {
    return { error: outcome.error instanceof Error ? outcome.error.name : String(outcome.error) };
  }
  if (command instanceof ScanCommand) {
    // A scan's order, and so what each page holds, is DynamoDB's own: only success can be compared.
    return {};
  }
  return Object.fromEntries(
    COMPARED.flatMap((field) =>
      outcome.output[field] === undefined ? [] : [[field, outcome.output[field]]],
    ),
  );
}

const byKey = (a: Item, b: Item): number => {
  const ka = `${String(a.PK)}|${String(a.SK)}`;
  const kb = `${String(b.PK)}|${String(b.SK)}`;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
};

async function takeTable(tableName: string): Promise<LocalTable> {
  return spareTables.pop() ?? (await createLocalTable(tableName));
}

const realSetTimeout = setTimeout;

/** Calls cross a real socket, so the ones made on a test's fake timers wait until it is done with them. */
async function realTimers(): Promise<void> {
  while (vi.isFakeTimers()) {
    await new Promise((done) => realSetTimeout(done, 5));
  }
}

const openMirrors = new Set<LocalMirror>();

/** One `FakeDynamo`'s table on the server, and the differences seen between the two. */
export class LocalMirror {
  private table: Promise<LocalTable> | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly differences: string[] = [];

  constructor(
    private readonly tableName: string,
    private readonly fakeItems: () => Item[],
  ) {
    openMirrors.add(this);
  }

  /**
   * Repeat a call the fake has just answered. Calls go out one at a time in the order the fake took them, so
   * both see the same history even when a test races two requests. On fake timers the caller gets the fake's
   * answer at once, and the server's is compared with it afterwards.
   */
  repeat(command: unknown, fake: Outcome): Promise<Record<string, unknown>> {
    const run = this.queue.then(async (): Promise<Outcome> => {
      await realTimers();
      this.table ??= takeTable(this.tableName);
      const { client } = await this.table;
      try {
        return { output: await client.send(command) };
      } catch (error) {
        return { error };
      }
    });
    const compared = run.then((real) => {
      const expected = describeOutcome(command, fake);
      const actual = describeOutcome(command, real);
      if (!isDeepStrictEqual(actual, expected)) {
        const { constructor, input } = command as { constructor: { name: string }; input: unknown };
        this.differences.push(
          `${constructor.name} ${show(input)}\n  emulator: ${show(actual)}${
            'error' in real ? ` ${String(real.error)}` : ''
          }\n  fake:     ${show(expected)}`,
        );
      }
      return real;
    });
    this.queue = compared;
    return (vi.isFakeTimers() ? Promise.resolve(fake) : compared).then((outcome) => {
      if ('error' in outcome) {
        throw outcome.error;
      }
      return outcome.output;
    });
  }

  /** Delete items the fake expired: the server's clock is the real one, not the test's. */
  remove(keys: { PK: string; SK: string }[]): void {
    this.queue = this.queue.then(async () => {
      await realTimers();
      this.table ??= takeTable(this.tableName);
      const { client } = await this.table;
      for (const Key of keys) {
        await client.send(new DeleteCommand({ TableName: this.tableName, Key }));
      }
    });
  }

  async close(): Promise<string[]> {
    await this.queue;
    if (this.table) {
      const table = await this.table;
      const real = (await table.items()).sort(byKey);
      const fake = this.fakeItems().sort(byKey);
      if (!isDeepStrictEqual(real, fake)) {
        this.differences.push(`final items\n  emulator: ${show(real)}\n  fake:     ${show(fake)}`);
      }
      await table.empty(real);
      spareTables.push(table);
    }
    return this.differences;
  }
}

function show(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner instanceof Set ? { set: [...inner] } : inner,
  ).slice(0, 2000);
}

/** Close every mirror opened since the last call and return what differed. */
export async function closeMirrors(): Promise<string[]> {
  const mirrors = [...openMirrors];
  openMirrors.clear();
  return (await Promise.all(mirrors.map((mirror) => mirror.close()))).flat();
}
