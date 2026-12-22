/**
 * What GitHub says when it sends the browser back after the App's install page. The App's "Setup URL" is
 * this site's address, so GitHub appends `?installation_id=<id>&setup_action=<action>`:
 *
 * - `install`: the App was installed. The player's list of installs is read at sign-in, so it is stale.
 * - `request`: the person asked an organization administrator to approve it. Nothing is installed yet.
 *
 * Only those two values are accepted. Both parameters are removed from the address on load, and the id is
 * never kept or trusted: the api learns about installs from GitHub's own webhooks and sign-in.
 *
 * A waiting request also keeps the ids of the installations the player could see when they came back, so a
 * later page load can tell an installation that is new from one they already had. Those are the ids the
 * api itself returned, never the one on the address.
 */
export type SetupAction = 'install' | 'request';

/**
 * Held in session storage, so it lasts as long as the tab and no longer. See the Cookies page. The value is
 * `request`, or `request:` and the installation ids the player could see, separated by commas.
 */
export const SETUP_KEY = 'mergescape.setup';

const ACTIONS: readonly SetupAction[] = ['install', 'request'];

function tabStorage(): Storage | undefined {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

function remember(action: SetupAction | null): void {
  try {
    const storage = tabStorage();
    if (action === 'request') {
      storage?.setItem(SETUP_KEY, action);
    } else {
      storage?.removeItem(SETUP_KEY);
    }
  } catch {
    // Blocked storage: the state lasts until the page reloads, which is all that can be done.
  }
}

/** What this tab remembers: the waiting request, and the installation ids seen when it began (null: not yet). */
function stored(): { action: SetupAction; known: number[] | null } | null {
  try {
    const value = tabStorage()?.getItem(SETUP_KEY) ?? null;
    if (value === 'request') {
      return { action: 'request', known: null };
    }
    const match = /^request:(\d*(?:,\d+)*)$/.exec(value ?? '');
    if (match) {
      return { action: 'request', known: (match[1] ?? '').split(',').filter(Boolean).map(Number) };
    }
  } catch {
    // Blocked storage: nothing is remembered.
  }
  return null;
}

/** The request that is waiting for an administrator, if this tab remembers one. */
function remembered(): SetupAction | null {
  return stored()?.action ?? null;
}

/**
 * Reads and removes `setup_action` and `installation_id` from the address (keeping every other parameter,
 * such as `?fixture=1`, and the route), and returns what the player should be told: the action on the
 * address, else a request this tab remembered, else null. An install forgets an earlier request.
 */
export function consumeSetupAction(win: Window = window): SetupAction | null {
  const params = new URLSearchParams(win.location.search);
  const seen = params.has('setup_action') || params.has('installation_id');
  const wanted = params.get('setup_action');
  const action = ACTIONS.find((known) => known === wanted) ?? null;
  if (seen) {
    params.delete('setup_action');
    params.delete('installation_id');
    const rest = params.toString();
    win.history.replaceState(
      null,
      '',
      `${win.location.pathname}${rest ? `?${rest}` : ''}${win.location.hash}`,
    );
  }
  if (action !== null) {
    remember(action);
    return action;
  }
  return remembered();
}

/** The installation ids the player could see when they came back with a request, if this tab remembers them. */
export function rememberedInstallations(): number[] | null {
  return stored()?.known ?? null;
}

/** Keep the installation ids the player could see, so that a reload can still tell which one is new. */
export function rememberInstallations(ids: readonly number[]): void {
  try {
    if (stored() !== null) {
      tabStorage()?.setItem(SETUP_KEY, `request:${ids.join(',')}`);
    }
  } catch {
    // Blocked storage: the list lasts until the page reloads.
  }
}

/** The App is installed and visible to the player, so nothing is waiting any more. */
export function forgetSetupAction(): void {
  remember(null);
}
