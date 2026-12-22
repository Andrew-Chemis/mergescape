/**
 * Optimistic concurrency as the repository offers it. A read-modify-write holds the `version` (or the
 * existence) of what it read and writes conditionally on it; when another writer got in between, the write
 * is refused and the whole step starts again from a fresh read. `withVersionRetry` is that loop and
 * `versionedWrite` turns the profile's refusal into a value, so a step reads as "write, or go round again".
 *
 * The loop waits after a lost race. Writers that collided would otherwise all re-read and write again at once,
 * and only one of them can win each round: one GitHub review with 30 inline comments is 30 deliveries for one
 * player at the same moment. The wait is exponential backoff with full jitter (a random time between zero and
 * a ceiling that doubles up to a cap), which spreads the racers out instead of moving them in step. A step
 * that only has to go round again, because it made progress, says so with `AGAIN` and does not wait.
 */
import { VersionConflictError } from './db';

/** How hard one loop tries: its number of tries, and the ceiling of the wait after each lost race. */
export interface RetryBudget {
  attempts: number;
  /** Ceiling of the first wait, in milliseconds; it doubles with every race lost after it. */
  baseMs: number;
  /** No wait is longer than this. */
  capMs: number;
}

/**
 * The api paths and the run loops, where a collision is two or three requests: at most
 * 20 + 40 + 80 + 160 + 250 = 550 ms of waiting (800 ms in `writeProfile` of idempotent.ts, which also waits
 * before its last read of the profile).
 */
export const DEFAULT_BUDGET: RetryBudget = { attempts: 6, baseMs: 20, capMs: 250 };

/**
 * Scoring in the ingest Lambda, sized for a review with 30 inline comments: 31 simultaneous deliveries for
 * one player. 16 tries have at most
 * 15 waits, with ceilings 25 + 50 + 100 + 200 + 400 + 10 x 500 = 5,775 ms, so even the unluckiest delivery
 * waits under 6 s of the Lambda's 10 s (on average half that, the waits being uniform from zero). That is what
 * this code can absorb, and the function's reserved concurrency (40) leaves room for it: Lambda
 * throttles the deliveries above that before this code runs.
 */
export const SCORING_BUDGET: RetryBudget = { attempts: 16, baseMs: 25, capMs: 500 };

/** Where a loop gets its time and its jitter from (tests pass their own). */
export interface RetryClock {
  sleep(ms: number): Promise<void>;
  /** Uniform in [0, 1). */
  random(): number;
}

export const REAL_CLOCK: RetryClock = {
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  random: () => Math.random(),
};

/**
 * A clock that waits `totalMs` in all, however many loops share it. A delivery can run several loops (a merge
 * credits its author and every approver, one after the other), so the budgets alone do not bound its waiting.
 * Once the allowance is spent the loops still take their tries, without waiting in between.
 */
export function waitAllowance(totalMs: number, clock: RetryClock = REAL_CLOCK): RetryClock {
  let left = totalMs;
  return {
    sleep: (ms) => {
      const wait = Math.min(ms, left);
      left -= wait;
      return clock.sleep(wait);
    },
    random: () => clock.random(),
  };
}

/** What an attempt returns when it lost a race and should be run again from a fresh read, after a wait. */
export const RETRY = Symbol('retry');

/** What an attempt returns when it should run again at once: it counts as a try, with no wait before the next. */
export const AGAIN = Symbol('again');

/**
 * Run `attempt` until it settles (returns something other than `RETRY` or `AGAIN`), at most `budget.attempts`
 * times. It waits only between a try that returned `RETRY` and the next one, so not before the first try and
 * not after the last, and the ceiling of the wait grows with the races lost, not with the tries taken. Returns
 * `RETRY` when the tries run out, so the caller chooses between throwing and a typed answer.
 */
export async function withVersionRetry<T>(
  attempt: () => Promise<T | typeof RETRY | typeof AGAIN>,
  budget: RetryBudget = DEFAULT_BUDGET,
  clock: RetryClock = REAL_CLOCK,
): Promise<T | typeof RETRY> {
  const { attempts, baseMs, capMs } = budget;
  let outcome: T | typeof RETRY | typeof AGAIN = AGAIN;
  let lost = 0;
  for (let tried = 0; tried < attempts; tried += 1) {
    if (outcome === RETRY) {
      lost += 1;
      await clock.sleep(clock.random() * Math.min(capMs, baseMs * 2 ** (lost - 1)));
    }
    outcome = await attempt();
    if (outcome !== RETRY && outcome !== AGAIN) {
      return outcome;
    }
  }
  return RETRY;
}

/** Run a write guarded by the profile `version`: true when it applied, false when another writer got there first. */
export async function versionedWrite(write: () => Promise<unknown>): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (error) {
    if (error instanceof VersionConflictError) {
      return false;
    }
    throw error;
  }
}
