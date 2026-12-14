import { BOT_LOGIN_SUFFIX, BOT_USER_TYPE } from './constants.js';
import type { Actor, GameEvent, InstallationAction, PrRef, PrStats, ReviewState } from './types.js';

/**
 * Every property name a normalised GameEvent may carry, at any depth. Anything a
 * webhook holds beyond these (titles, bodies, comment text, paths, repo names,
 * URLs, ...) is dropped here so nothing downstream can persist or log it (R3.1–3.3).
 */
export const ALLOWED_GAME_EVENT_KEYS: ReadonlySet<string> = new Set([
  // envelope
  'kind',
  'action',
  'occurredAt',
  'actor',
  'pr',
  // actor
  'id',
  'login',
  'isBot',
  // PR (R3.1)
  'installationId',
  'repoId',
  'repoPrivate',
  'number',
  'authorId',
  'authorIsBot',
  'draft',
  'baseRefIsDefault',
  'openedAt',
  'stats',
  'additions',
  'deletions',
  'changedFiles',
  'commits',
  'closedAt',
  'mergedAt',
  'mergedBy',
  // review (R3.2)
  'state',
  'submittedAt',
  // installation (R1.7)
  'accountId',
  'repoIds',
  'repoIdsAdded',
  'repoIdsRemoved',
]);

/** Thrown internally when a payload lacks a field we need; normalize() returns []. */
class MalformedPayload extends Error {}

type Json = Readonly<Record<string, unknown>>;

function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function obj(value: unknown): Json {
  if (!isJson(value)) throw new MalformedPayload('expected object');
  return value;
}

function num(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new MalformedPayload('expected number');
  }
  return value;
}

function str(value: unknown): string {
  if (typeof value !== 'string') throw new MalformedPayload('expected string');
  return value;
}

function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new MalformedPayload('expected boolean');
  return value;
}

function ids(value: unknown): number[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new MalformedPayload('expected array');
  return value.map((item) => num(obj(item).id));
}

/** R2.7: `type === 'Bot'` or a login ending in `[bot]`. */
export function isBotAccount(type: unknown, login: string): boolean {
  return type === BOT_USER_TYPE || login.endsWith(BOT_LOGIN_SUFFIX);
}

function actor(user: unknown): Actor {
  const u = obj(user);
  const login = str(u.login);
  return { id: num(u.id), login, isBot: isBotAccount(u.type, login) };
}

function stats(pr: Json): PrStats | null {
  if (pr.additions === undefined) return null;
  return {
    additions: num(pr.additions),
    deletions: num(pr.deletions),
    changedFiles: num(pr.changed_files),
    commits: num(pr.commits),
  };
}

function prRef(payload: Json, pr: Json): PrRef {
  const repo = obj(payload.repository);
  const base = obj(pr.base);
  const author = actor(pr.user);
  const ref: PrRef = {
    installationId: num(obj(payload.installation).id),
    repoId: num(repo.id),
    repoPrivate: bool(repo.private),
    number: num(pr.number),
    authorId: author.id,
    authorIsBot: author.isBot,
    draft: pr.draft === true,
    baseRefIsDefault: str(base.ref) === str(obj(base.repo).default_branch),
    openedAt: str(pr.created_at),
  };
  const s = stats(pr);
  return s ? { ...ref, stats: s } : ref;
}

function pullRequest(payload: Json): GameEvent[] {
  const pr = obj(payload.pull_request);
  const ref = prRef(payload, pr);
  const author = actor(pr.user);
  switch (payload.action) {
    case 'opened':
      return [{ kind: 'pr_opened', actor: author, occurredAt: ref.openedAt, pr: ref }];
    case 'ready_for_review':
      return [{ kind: 'pr_ready', actor: author, occurredAt: str(pr.updated_at), pr: ref }];
    case 'synchronize':
      return [{ kind: 'pr_synchronized', actor: author, occurredAt: str(pr.updated_at), pr: ref }];
    case 'closed': {
      if (bool(pr.merged)) {
        const mergedBy = actor(pr.merged_by);
        const mergedAt = str(pr.merged_at);
        const prStats = stats(pr);
        if (prStats === null) throw new MalformedPayload('merged PR without size fields');
        // R2.7: a bot author earns nothing, but the human who merged its PR is credited.
        const credited = author.isBot && !mergedBy.isBot ? mergedBy : author;
        return [
          {
            kind: 'pr_merged',
            actor: credited,
            occurredAt: mergedAt,
            mergedAt,
            mergedBy,
            pr: { ...ref, stats: prStats },
          },
        ];
      }
      const closedAt = str(pr.closed_at);
      return [{ kind: 'pr_closed', actor: author, occurredAt: closedAt, closedAt, pr: ref }];
    }
    default:
      return [];
  }
}

const REVIEW_STATES: Readonly<Record<string, ReviewState>> = {
  approved: 'APPROVED',
  changes_requested: 'CHANGES_REQUESTED',
  commented: 'COMMENTED',
  dismissed: 'DISMISSED',
};

function pullRequestReview(payload: Json): GameEvent[] {
  if (payload.action !== 'submitted') return [];
  const review = obj(payload.review);
  const state = REVIEW_STATES[str(review.state).toLowerCase()];
  if (state === undefined) return [];
  const submittedAt = str(review.submitted_at);
  return [
    {
      kind: 'review_submitted',
      actor: actor(review.user),
      occurredAt: submittedAt,
      state,
      submittedAt,
      pr: prRef(payload, obj(payload.pull_request)),
    },
  ];
}

function pullRequestReviewComment(payload: Json): GameEvent[] {
  if (payload.action !== 'created') return [];
  const comment = obj(payload.comment);
  return [
    {
      kind: 'review_comment',
      actor: actor(comment.user),
      occurredAt: str(comment.created_at),
      pr: prRef(payload, obj(payload.pull_request)),
    },
  ];
}

const INSTALLATION_ACTIONS: ReadonlySet<string> = new Set<InstallationAction>([
  'created',
  'deleted',
  'suspend',
  'unsuspend',
  'new_permissions_accepted',
]);

function isInstallationAction(action: unknown): action is InstallationAction {
  return typeof action === 'string' && INSTALLATION_ACTIONS.has(action);
}

function installation(payload: Json): GameEvent[] {
  const action = payload.action;
  if (!isInstallationAction(action)) return [];
  const inst = obj(payload.installation);
  return [
    {
      kind: 'installation',
      action,
      installationId: num(inst.id),
      accountId: num(obj(inst.account).id),
      repoIds: ids(payload.repositories),
    },
  ];
}

function installationRepositories(payload: Json): GameEvent[] {
  const action = payload.action;
  if (action !== 'added' && action !== 'removed') return [];
  const inst = obj(payload.installation);
  return [
    {
      kind: 'installation_repositories',
      action,
      installationId: num(inst.id),
      accountId: num(obj(inst.account).id),
      repoIdsAdded: ids(payload.repositories_added),
      repoIdsRemoved: ids(payload.repositories_removed),
    },
  ];
}

/**
 * Turn one GitHub webhook delivery (event name from `X-GitHub-Event`, parsed body)
 * into zero or more GameEvents carrying only the allowed metadata. Unknown events,
 * ignored actions and malformed payloads yield [].
 */
export function normalize(eventName: string, payload: unknown): GameEvent[] {
  if (!isJson(payload)) return [];
  try {
    switch (eventName) {
      case 'pull_request':
        return pullRequest(payload);
      case 'pull_request_review':
        return pullRequestReview(payload);
      case 'pull_request_review_comment':
        return pullRequestReviewComment(payload);
      case 'installation':
        return installation(payload);
      case 'installation_repositories':
        return installationRepositories(payload);
      default:
        return [];
    }
  } catch (error) {
    if (error instanceof MalformedPayload) return [];
    throw error;
  }
}
