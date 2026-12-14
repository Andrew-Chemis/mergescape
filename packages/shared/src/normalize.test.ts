import { describe, expect, it } from 'vitest';
import installationCreated from '../fixtures/webhooks/installation.created.json';
import installationDeleted from '../fixtures/webhooks/installation.deleted.json';
import reposAdded from '../fixtures/webhooks/installation_repositories.added.json';
import reposRemoved from '../fixtures/webhooks/installation_repositories.removed.json';
import prMergedBotAuthor from '../fixtures/webhooks/pull_request.closed.merged.bot-author.json';
import prMerged from '../fixtures/webhooks/pull_request.closed.merged.json';
import prClosed from '../fixtures/webhooks/pull_request.closed.unmerged.json';
import prLabeled from '../fixtures/webhooks/pull_request.labeled.json';
import prOpenedDraft from '../fixtures/webhooks/pull_request.opened.draft.json';
import prOpened from '../fixtures/webhooks/pull_request.opened.json';
import prOpenedNonDefault from '../fixtures/webhooks/pull_request.opened.non-default-base.json';
import prReady from '../fixtures/webhooks/pull_request.ready_for_review.json';
import prSync from '../fixtures/webhooks/pull_request.synchronize.json';
import reviewEdited from '../fixtures/webhooks/pull_request_review.edited.json';
import reviewApproved from '../fixtures/webhooks/pull_request_review.submitted.approved.json';
import reviewBot from '../fixtures/webhooks/pull_request_review.submitted.bot.json';
import reviewChanges from '../fixtures/webhooks/pull_request_review.submitted.changes_requested.json';
import reviewCommented from '../fixtures/webhooks/pull_request_review.submitted.commented.json';
import reviewComment from '../fixtures/webhooks/pull_request_review_comment.created.json';
import { ALLOWED_GAME_EVENT_KEYS, isBotAccount, normalize } from './normalize.js';
import type { Actor, GameEvent, PrRef } from './types.js';

const ALICE: Actor = { id: 1001, login: 'alice-example', isBot: false };
const BOB: Actor = { id: 1002, login: 'bob-example', isBot: false };

const PR: PrRef = {
  installationId: 900001,
  repoId: 100001,
  repoPrivate: true,
  number: 7,
  authorId: 1001,
  authorIsBot: false,
  draft: false,
  baseRefIsDefault: true,
  openedAt: '2026-11-10T09:00:00Z',
};
const STATS = { additions: 100, deletions: 20, changedFiles: 5, commits: 4 };
const PR_WITH_STATS = { ...PR, stats: STATS };

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Every property name at any depth of a value. */
function keysDeep(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) keysDeep(item, into);
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      into.add(key);
      keysDeep(child, into);
    }
  }
  return into;
}

/** Every string at any depth of a value. */
function stringsDeep(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') into.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsDeep(item, into);
  else if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) stringsDeep(child, into);
  }
  return into;
}

const FIXTURES: readonly [string, string, unknown][] = [
  ['pull_request', 'opened', prOpened],
  ['pull_request', 'opened.draft', prOpenedDraft],
  ['pull_request', 'opened.non-default-base', prOpenedNonDefault],
  ['pull_request', 'ready_for_review', prReady],
  ['pull_request', 'synchronize', prSync],
  ['pull_request', 'labeled', prLabeled],
  ['pull_request', 'closed.merged', prMerged],
  ['pull_request', 'closed.unmerged', prClosed],
  ['pull_request', 'closed.merged.bot-author', prMergedBotAuthor],
  ['pull_request_review', 'submitted.approved', reviewApproved],
  ['pull_request_review', 'submitted.changes_requested', reviewChanges],
  ['pull_request_review', 'submitted.commented', reviewCommented],
  ['pull_request_review', 'submitted.bot', reviewBot],
  ['pull_request_review', 'edited', reviewEdited],
  ['pull_request_review_comment', 'created', reviewComment],
  ['installation', 'created', installationCreated],
  ['installation', 'deleted', installationDeleted],
  ['installation_repositories', 'added', reposAdded],
  ['installation_repositories', 'removed', reposRemoved],
];

describe('normalize: pull_request', () => {
  it('opened', () => {
    expect(normalize('pull_request', prOpened)).toEqual<GameEvent[]>([
      { kind: 'pr_opened', actor: ALICE, occurredAt: '2026-11-10T09:00:00Z', pr: PR_WITH_STATS },
    ]);
  });

  it('opened as a draft keeps draft: true', () => {
    const [event] = normalize('pull_request', prOpenedDraft);
    expect(event).toMatchObject({ kind: 'pr_opened', pr: { number: 8, draft: true } });
  });

  it('opened against a non-default branch', () => {
    const [event] = normalize('pull_request', prOpenedNonDefault);
    expect(event).toMatchObject({ kind: 'pr_opened', pr: { number: 9, baseRefIsDefault: false } });
  });

  it('ready_for_review', () => {
    expect(normalize('pull_request', prReady)).toEqual<GameEvent[]>([
      {
        kind: 'pr_ready',
        actor: ALICE,
        occurredAt: '2026-11-10T11:00:00Z',
        pr: { ...PR_WITH_STATS, number: 8 },
      },
    ]);
  });

  it('synchronize (counted only, never scored)', () => {
    expect(normalize('pull_request', prSync)).toEqual<GameEvent[]>([
      {
        kind: 'pr_synchronized',
        actor: ALICE,
        occurredAt: '2026-11-10T12:00:00Z',
        pr: PR_WITH_STATS,
      },
    ]);
  });

  it('closed with merged: true', () => {
    expect(normalize('pull_request', prMerged)).toEqual<GameEvent[]>([
      {
        kind: 'pr_merged',
        actor: ALICE,
        occurredAt: '2026-11-11T08:00:00Z',
        mergedAt: '2026-11-11T08:00:00Z',
        mergedBy: ALICE,
        pr: PR_WITH_STATS,
      },
    ]);
  });

  it('closed with merged: false', () => {
    expect(normalize('pull_request', prClosed)).toEqual<GameEvent[]>([
      {
        kind: 'pr_closed',
        actor: ALICE,
        occurredAt: '2026-11-11T08:30:00Z',
        closedAt: '2026-11-11T08:30:00Z',
        pr: PR_WITH_STATS,
      },
    ]);
  });

  it('a bot-authored PR merged by a human credits the human merger (R2.7)', () => {
    expect(normalize('pull_request', prMergedBotAuthor)).toEqual<GameEvent[]>([
      {
        kind: 'pr_merged',
        actor: BOB,
        occurredAt: '2026-11-12T08:00:00Z',
        mergedAt: '2026-11-12T08:00:00Z',
        mergedBy: BOB,
        pr: { ...PR_WITH_STATS, number: 11, authorId: 2001, authorIsBot: true },
      },
    ]);
  });

  it('a bot-authored PR merged by a bot stays with the (bot) author', () => {
    const payload = clone(prMergedBotAuthor);
    payload.pull_request.merged_by = { ...payload.pull_request.user, id: 2003 };
    const [event] = normalize('pull_request', payload);
    expect(event).toMatchObject({ kind: 'pr_merged', actor: { id: 2001, isBot: true } });
  });

  it('ignores other actions', () => {
    expect(normalize('pull_request', prLabeled)).toEqual([]);
  });
});

describe('normalize: pull_request_review', () => {
  it.each([
    [reviewApproved, 'APPROVED'],
    [reviewChanges, 'CHANGES_REQUESTED'],
    [reviewCommented, 'COMMENTED'],
  ] as const)('submitted → %#: %s', (payload, state) => {
    expect(normalize('pull_request_review', payload)).toEqual<GameEvent[]>([
      {
        kind: 'review_submitted',
        actor: BOB,
        occurredAt: '2026-11-10T13:00:00Z',
        submittedAt: '2026-11-10T13:00:00Z',
        state,
        pr: PR,
      },
    ]);
  });

  it('review events carry no size fields', () => {
    const [event] = normalize('pull_request_review', reviewApproved);
    expect(event && 'pr' in event ? event.pr : null).not.toHaveProperty('stats');
  });

  it('marks a Bot-typed reviewer as a bot', () => {
    const [event] = normalize('pull_request_review', reviewBot);
    expect(event).toMatchObject({ actor: { id: 2002, login: 'review-helper', isBot: true } });
  });

  it('accepts dismissed and uppercase states, ignores unknown states', () => {
    const dismissed = clone(reviewApproved);
    dismissed.review.state = 'DISMISSED';
    expect(normalize('pull_request_review', dismissed)[0]).toMatchObject({ state: 'DISMISSED' });
    const unknown = clone(reviewApproved);
    unknown.review.state = 'pending';
    expect(normalize('pull_request_review', unknown)).toEqual([]);
  });

  it('ignores actions other than submitted', () => {
    expect(normalize('pull_request_review', reviewEdited)).toEqual([]);
  });
});

describe('normalize: pull_request_review_comment', () => {
  it('created', () => {
    expect(normalize('pull_request_review_comment', reviewComment)).toEqual<GameEvent[]>([
      { kind: 'review_comment', actor: BOB, occurredAt: '2026-11-10T13:01:00Z', pr: PR },
    ]);
  });

  it('ignores edited and deleted comments', () => {
    expect(
      normalize('pull_request_review_comment', { ...reviewComment, action: 'edited' }),
    ).toEqual([]);
  });
});

describe('normalize: installation events', () => {
  it('installation.created keeps account and repo ids only', () => {
    expect(normalize('installation', installationCreated)).toEqual<GameEvent[]>([
      {
        kind: 'installation',
        action: 'created',
        installationId: 900001,
        accountId: 5000001,
        repoIds: [100001, 100002],
      },
    ]);
  });

  it('installation.deleted', () => {
    expect(normalize('installation', installationDeleted)).toEqual<GameEvent[]>([
      {
        kind: 'installation',
        action: 'deleted',
        installationId: 900001,
        accountId: 5000001,
        repoIds: [100001],
      },
    ]);
  });

  it('installation without a repositories list', () => {
    const payload = clone(installationCreated) as Record<string, unknown>;
    delete payload.repositories;
    expect(normalize('installation', { ...payload, action: 'suspend' })).toEqual<GameEvent[]>([
      {
        kind: 'installation',
        action: 'suspend',
        installationId: 900001,
        accountId: 5000001,
        repoIds: [],
      },
    ]);
  });

  it('ignores unknown installation actions', () => {
    expect(normalize('installation', { ...installationCreated, action: 'renamed' })).toEqual([]);
  });

  it('installation_repositories.added', () => {
    expect(normalize('installation_repositories', reposAdded)).toEqual<GameEvent[]>([
      {
        kind: 'installation_repositories',
        action: 'added',
        installationId: 900001,
        accountId: 5000001,
        repoIdsAdded: [100003],
        repoIdsRemoved: [],
      },
    ]);
  });

  it('installation_repositories.removed', () => {
    expect(normalize('installation_repositories', reposRemoved)).toEqual<GameEvent[]>([
      {
        kind: 'installation_repositories',
        action: 'removed',
        installationId: 900001,
        accountId: 5000001,
        repoIdsAdded: [],
        repoIdsRemoved: [100002],
      },
    ]);
  });

  it('ignores other installation_repositories actions', () => {
    expect(normalize('installation_repositories', { ...reposAdded, action: 'other' })).toEqual([]);
  });
});

describe('normalize: robustness', () => {
  it('ignores events outside the subscription', () => {
    expect(normalize('issue_comment', prOpened)).toEqual([]);
    expect(normalize('push', {})).toEqual([]);
  });

  it.each([null, undefined, 'text', 42, []])('ignores a non-object payload: %j', (payload) => {
    expect(normalize('pull_request', payload)).toEqual([]);
  });

  it('returns [] for payloads missing required fields', () => {
    const noInstallation = clone(prOpened) as Partial<typeof prOpened>;
    delete noInstallation.installation;
    expect(normalize('pull_request', noInstallation)).toEqual([]);

    const badId = clone(prOpened);
    (badId.repository as { id: unknown }).id = 'not-a-number';
    expect(normalize('pull_request', badId)).toEqual([]);

    const badPrivate = clone(prOpened);
    (badPrivate.repository as { private: unknown }).private = 'yes';
    expect(normalize('pull_request', badPrivate)).toEqual([]);

    const badLogin = clone(prOpened);
    (badLogin.pull_request.user as { login: unknown }).login = 7;
    expect(normalize('pull_request', badLogin)).toEqual([]);

    const mergedNoStats = clone(prMerged) as { pull_request: Record<string, unknown> };
    delete mergedNoStats.pull_request.additions;
    expect(normalize('pull_request', mergedNoStats)).toEqual([]);

    const badRepos = clone(installationCreated) as Record<string, unknown>;
    badRepos.repositories = { id: 1 };
    expect(normalize('installation', badRepos)).toEqual([]);
  });

  it('rethrows unexpected errors', () => {
    const hostile = {
      action: 'opened',
      get pull_request(): never {
        throw new RangeError('boom');
      },
    };
    expect(() => normalize('pull_request', hostile)).toThrow(RangeError);
  });
});

describe('isBotAccount (R2.7)', () => {
  it.each([
    ['Bot', 'anything', true],
    ['User', 'helper[bot]', true],
    [undefined, 'helper[bot]', true],
    ['User', 'alice', false],
    ['Organization', 'bot-fan', false],
  ])('type %s, login %s → %s', (type, login, expected) => {
    expect(isBotAccount(type, login)).toBe(expected);
  });
});

describe('metadata-only boundary (R3.1–3.3)', () => {
  const outputs = FIXTURES.map(([event, , payload]) => normalize(event, payload));

  it.each(FIXTURES)('%s.%s emits no property outside the allowed set', (event, _name, payload) => {
    const keys = keysDeep(normalize(event, payload));
    const extra = [...keys].filter((k) => !ALLOWED_GAME_EVENT_KEYS.has(k));
    expect(extra).toEqual([]);
  });

  it('the fixtures do contain forbidden fields, so the test above is meaningful', () => {
    const inputKeys = keysDeep(FIXTURES.map(([, , payload]) => payload));
    for (const key of ['title', 'body', 'path', 'diff_hunk', 'full_name', 'name', 'html_url']) {
      expect(inputKeys.has(key)).toBe(true);
    }
  });

  it('no titles, bodies, comment text, paths, branch or repo names survive', () => {
    const strings = stringsDeep(outputs).join('\n');
    for (const secret of [
      'Rotate the production signing key',
      'SECRET-DETAILS',
      'Please do not store',
      'This leaks the key',
      'src/secret/keys.ts',
      'secret code',
      'feature/secret-branch',
      'feature/stack-1',
      'sample-repo',
      'other-repo',
      'example-org',
      'https://',
    ]) {
      expect(strings).not.toContain(secret);
    }
  });

  it('every fixture except ignored actions yields exactly one event', () => {
    const counts = FIXTURES.map(([event, name], i) => [`${event}.${name}`, outputs[i]?.length]);
    expect(Object.fromEntries(counts)).toEqual({
      'pull_request.opened': 1,
      'pull_request.opened.draft': 1,
      'pull_request.opened.non-default-base': 1,
      'pull_request.ready_for_review': 1,
      'pull_request.synchronize': 1,
      'pull_request.labeled': 0,
      'pull_request.closed.merged': 1,
      'pull_request.closed.unmerged': 1,
      'pull_request.closed.merged.bot-author': 1,
      'pull_request_review.submitted.approved': 1,
      'pull_request_review.submitted.changes_requested': 1,
      'pull_request_review.submitted.commented': 1,
      'pull_request_review.submitted.bot': 1,
      'pull_request_review.edited': 0,
      'pull_request_review_comment.created': 1,
      'installation.created': 1,
      'installation.deleted': 1,
      'installation_repositories.added': 1,
      'installation_repositories.removed': 1,
    });
  });
});
