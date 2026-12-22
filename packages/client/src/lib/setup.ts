/**
 * What GitHub says when it sends the browser back after the App's install page. The App's "Setup URL" is
 * this site's address, so GitHub appends `?installation_id=<id>&setup_action=<action>`:
 *
 * - `install`: the App was installed. The player's list of installs is read at sign-in, so it is stale.
 * - `request`: the person asked an organization administrator to approve it. Nothing is installed yet.
 *
 * Only those two values are accepted. Both parameters are removed from the address on load, and the id is
 * never kept or trusted: the api learns about installs from GitHub's own webhooks and sign-in.
 */
export type SetupAction = 'install' | 'request';

/** Held in session storage, so it lasts as long as the tab and no longer. See the Cookies page. */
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

/** The request that is waiting for an administrator, if this tab remembers one. */
function remembered(): SetupAction | null {
  try {
    return tabStorage()?.getItem(SETUP_KEY) === 'request' ? 'request' : null;
  } catch {
    return null;
  }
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

/** The App is installed and visible to the player, so nothing is waiting any more. */
export function forgetSetupAction(): void {
  remember(null);
}
