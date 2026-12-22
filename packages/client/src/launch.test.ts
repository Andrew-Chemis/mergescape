/**
 * The launch pass on the screens a new player and an organization administrator meet: the landing page
 * (F-07, F-65), Town's install panel and watching state (F-04, F-05, F-08, F-42), and the notice when the
 * game cannot be reached during play (F-56).
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './lib/api';
import type { Api } from './lib/api';
import { createFixtureApi } from './lib/fixtures/api';
import { forbidNetwork, NOW, renderApp, textOf } from './test/helpers';

forbidNetwork();

const SIGN_IN = 'https://api.example/auth/login';
const installPanel = () =>
  screen.getByRole('region', { name: 'Install Mergescape on your repositories' });

describe('Landing says it is free and open source (F-07, F-65)', () => {
  it('says so, and links the code and the scoring rules', async () => {
    await renderApp({ api: null, signInHref: SIGN_IN });
    const free = screen.getByText(/Free and open source/).closest('p') as HTMLElement;
    expect(within(free).getByRole('link', { name: 'Read the code' }).getAttribute('href')).toBe(
      'https://github.com/Andrew-Chemis/mergescape',
    );
    expect(within(free).getByRole('link', { name: 'scoring rules' }).getAttribute('href')).toBe(
      'https://github.com/Andrew-Chemis/mergescape/blob/main/packages/shared/src/score.ts',
    );
    for (const link of within(free).getAllByRole('link')) {
      expect(link.getAttribute('rel')).toContain('noopener');
    }
  });

  it('sends an administrator to their page from the install step, and everyone to Help', async () => {
    await renderApp({ api: null, signInHref: SIGN_IN });
    const step = screen
      .getByRole('heading', { name: 'Install the App on your repositories' })
      .closest('li') as HTMLElement;
    expect(
      within(step).getByRole('link', { name: 'Send them this page' }).getAttribute('href'),
    ).toBe('#/admins');
    const small = screen.getByRole('region', { name: 'Our promise' });
    expect(within(small).getByRole('link', { name: 'Help' }).getAttribute('href')).toBe('#/help');
    expect(within(small).getByRole('link', { name: 'administrators' }).getAttribute('href')).toBe(
      '#/admins',
    );
  });
});

describe('Town: the install panel comes first (F-04)', () => {
  it('sits above every other panel and the scene', async () => {
    await renderApp({ variant: 'noinstall' });
    const panel = installPanel();
    const later = [
      screen.getByRole('region', { name: 'Expedition' }),
      screen.getByRole('region', { name: 'Satchel' }),
      screen.getByRole('region', { name: /This week's Run/ }),
      screen.getByRole('region', { name: /Level 1/ }),
      screen.getByRole('region', { name: 'Last kill' }),
      screen.getByRole('img', { name: /asleep|Your character/ }),
    ];
    for (const other of later) {
      expect(
        panel.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING,
        textOf(other).slice(0, 30),
      ).toBeTruthy();
    }
    // It is the first thing in the screen's body.
    expect(panel.parentElement?.firstElementChild).toBe(panel);
  });

  it('is gone once the App is installed', async () => {
    await renderApp();
    expect(
      screen.queryByRole('region', { name: 'Install Mergescape on your repositories' }),
    ).toBeNull();
  });

  it('sends an administrator to their page, and offers "Refresh from GitHub" with when to use it', async () => {
    await renderApp({ variant: 'noinstall', signInHref: SIGN_IN });
    const panel = within(installPanel());
    expect(
      panel.getByRole('link', { name: 'Send an administrator this page' }).getAttribute('href'),
    ).toBe('#/admins');
    expect(panel.getByRole('link', { name: 'Refresh from GitHub' }).getAttribute('href')).toBe(
      SIGN_IN,
    );
    const text = textOf(installPanel());
    expect(text).toContain('"Check again" only re-reads what Mergescape already knows');
    expect(text).toContain("organization's install");
  });

  it('offers no refresh link when the build has no sign-in', async () => {
    await renderApp({ variant: 'noinstall', signInHref: null });
    expect(within(installPanel()).queryByRole('link', { name: 'Refresh from GitHub' })).toBeNull();
  });
});

describe('Town: waiting for approval and a stale connection (F-08)', () => {
  it('says it is waiting for an administrator, and links the page that explains the App', async () => {
    await renderApp({ variant: 'noinstall', session: { setupAction: 'request' } });
    const panel = installPanel();
    const waiting = within(panel).getByText('Waiting for an administrator to approve.');
    expect(waiting.closest('[role="status"]')).not.toBeNull();
    expect(
      within(panel).getByRole('link', { name: 'Send them this page' }).getAttribute('href'),
    ).toBe('#/admins');
  });

  it('stops saying it once an installation shows up, and forgets it for the tab', async () => {
    window.sessionStorage.setItem('mergescape.setup', 'request');
    const base = createFixtureApi({ now: NOW, variant: 'noinstall' });
    const state = { approved: false };
    const full = createFixtureApi({ now: NOW });
    const api: Api = {
      ...base,
      async installations() {
        return state.approved ? full.installations() : base.installations();
      },
    };
    const { session } = await renderApp({ api, session: { setupAction: 'request' } });
    expect(screen.getByText('Waiting for an administrator to approve.')).toBeTruthy();
    state.approved = true;
    await fireEvent.click(screen.getByRole('button', { name: 'I installed it, check again' }));
    await waitFor(() => expect(session.setupAction).toBeNull());
    expect(screen.queryByText(/Waiting for an administrator/)).toBeNull();
    expect(window.sessionStorage.getItem('mergescape.setup')).toBeNull();
  });

  it('after setup_action=install asks a signed-in player to refresh, with the sign-in link', async () => {
    await renderApp({
      variant: 'noinstall',
      signInHref: SIGN_IN,
      session: { setupAction: 'install' },
    });
    expect(within(installPanel()).getByText('GitHub says the App is installed.')).toBeTruthy();
    expect(
      within(installPanel())
        .getAllByRole('link', { name: 'Refresh from GitHub' })[0]
        ?.getAttribute('href'),
    ).toBe(SIGN_IN);
  });

  it('after setup_action=install on a player who already has installs, says what to do without install words', async () => {
    await renderApp({ signInHref: SIGN_IN, session: { setupAction: 'install' } });
    const note = screen
      .getByText(/You just changed what is connected on GitHub/)
      .closest('[role="status"]');
    expect(note).not.toBeNull();
    expect(
      within(note as HTMLElement)
        .getByRole('link', { name: 'refresh from GitHub' })
        .getAttribute('href'),
    ).toBe(SIGN_IN);
  });
});

describe('Town: one notice at a time', () => {
  it('shows only the connection notice when work was dropped, with no install panel or setup lines beside it', async () => {
    await renderApp({
      variant: 'noinstall',
      signInHref: SIGN_IN,
      me: { accessStale: true },
      session: { setupAction: 'install' },
    });
    expect(screen.getByRole('heading', { name: 'Some of your work was not counted' })).toBeTruthy();
    expect(
      screen.queryByRole('region', { name: 'Install Mergescape on your repositories' }),
    ).toBeNull();
    expect(screen.queryByText(/GitHub says the App is installed/)).toBeNull();
    expect(screen.queryByText(/Waiting for an administrator/)).toBeNull();
  });

  it('does not say it is waiting for approval and in need of a refresh at once', async () => {
    await renderApp({
      variant: 'noinstall',
      me: { accessStale: true },
      session: { setupAction: 'request' },
    });
    expect(screen.queryByText(/Waiting for an administrator/)).toBeNull();
    expect(
      screen.getAllByRole('heading', { name: 'Some of your work was not counted' }),
    ).toHaveLength(1);
  });

  it('keeps the install panel, and no connection notice, when nothing was dropped', async () => {
    await renderApp({ variant: 'noinstall', me: { accessStale: false } });
    expect(installPanel()).toBeTruthy();
    expect(screen.queryByText('Some of your work was not counted')).toBeNull();
  });

  it('puts the unreachable notice beside the connection notice without contradicting it', async () => {
    const base = createFixtureApi({ now: NOW });
    let down = false;
    const { session } = await renderApp({
      me: { accessStale: true },
      api: {
        ...base,
        async me() {
          if (down) throw new ApiError(0, 'Could not reach the server.');
          return { ...(await base.me()), accessStale: true };
        },
      },
    });
    down = true;
    await session.refresh();
    await session.refresh();
    expect(await screen.findByText(/cannot be reached/)).toBeTruthy();
    expect(
      screen.getAllByRole('heading', { name: 'Some of your work was not counted' }),
    ).toHaveLength(1);
  });
});

describe('Town: the watching state (F-05, Requirement 10.6)', () => {
  it('keeps the sleeping line and adds that Mergescape is watching and what wakes the character', async () => {
    await renderApp({ variant: 'noevents' });
    expect(screen.getByText("Merge something. I'll wake up.")).toBeTruthy();
    const note = screen.getByText(/Mergescape is watching your repositories/);
    expect(textOf(note)).toContain(
      'Opening a pull request, reviewing one or merging one wakes your character',
    );
  });

  it('says nothing of watching once there are events, or before the App is installed', async () => {
    await renderApp();
    expect(screen.queryByText(/is watching your repositories/)).toBeNull();
    document.body.innerHTML = '';
    await renderApp({ variant: 'noinstall' });
    expect(screen.queryByText(/is watching your repositories/)).toBeNull();
  });
});

describe('the notice when the game cannot be reached (F-56)', () => {
  function flaky(error: () => ApiError = () => new ApiError(0, 'Could not reach the server.')) {
    const base = createFixtureApi({ now: NOW });
    const state = { down: false };
    const me = vi.fn(async () => {
      if (state.down) throw error();
      return base.me();
    });
    return { api: { ...base, me } as Api, state, me };
  }

  it('stays silent for one failed refresh and appears, non-blocking, after two', async () => {
    const { api, state } = flaky();
    const { session } = await renderApp({ api });
    state.down = true;
    await session.refresh();
    expect(screen.queryByText(/cannot be reached/)).toBeNull();
    await session.refresh();
    const notice = (await screen.findByText(/cannot be reached/)).closest(
      '[role="status"]',
    ) as HTMLElement;
    const words = textOf(notice);
    expect(words).toContain('Mergescape cannot be reached right now.');
    expect(words).toContain('What you see may be out of date.');
    expect(words).toContain('Your work on GitHub still counts.');
    // The screen under it is still there and still usable.
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Town');
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
  });

  it('"Try now" asks again at once, and the notice goes with the first success', async () => {
    const { api, state, me } = flaky();
    const { session } = await renderApp({ api });
    state.down = true;
    await session.refresh();
    await session.refresh();
    const tryNow = await screen.findByRole('button', { name: 'Try now' });
    const before = me.mock.calls.length;
    await fireEvent.click(tryNow);
    await waitFor(() => expect(me.mock.calls.length).toBe(before + 1));
    // Still down: the notice stays.
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Try now' }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    expect(screen.getByText(/cannot be reached/)).toBeTruthy();
    state.down = false;
    await fireEvent.click(screen.getByRole('button', { name: 'Try now' }));
    await waitFor(() => expect(screen.queryByText(/cannot be reached/)).toBeNull());
    expect(session.unreachable).toBe(false);
  });

  it('is not shown to a signed-out visitor, nor when the session ends with a 401', async () => {
    const { api, state } = flaky(() => new ApiError(401, 'no', 'unauthorized'));
    const { session } = await renderApp({ api, signInHref: SIGN_IN });
    state.down = true;
    await session.refresh();
    await session.refresh();
    expect(screen.queryByText(/cannot be reached/)).toBeNull();
    expect(screen.getByText('Your session ended. Sign in again to carry on.')).toBeTruthy();
  });
});

describe('the setup notices end only when a new installation appears (Requirement 10.17)', () => {
  const mine = { installationId: 11, accountId: 1, repoCount: 2, suspended: false };
  const theirs = { installationId: 22, accountId: 2, repoCount: 5, suspended: false };

  /** An api whose list of installations is whatever the test says it is now. */
  function listed(state: { list: (typeof mine)[] }): Api {
    const base = createFixtureApi({ now: NOW });
    return {
      ...base,
      async installations() {
        return { installations: [...state.list] };
      },
    };
  }

  it('keeps saying a request is waiting for someone who already has an install of their own', async () => {
    const state = { list: [mine] };
    const { session } = await renderApp({
      api: listed(state),
      session: { setupAction: 'request' },
    });
    const note = screen.getByText('Waiting for an administrator to approve.');
    expect(note.closest('[role="status"]')).not.toBeNull();
    // Reading the same list again changes nothing.
    await session.refresh();
    expect(session.setupAction).toBe('request');
    expect(screen.getByText('Waiting for an administrator to approve.')).toBeTruthy();
    // The new installation ends it, on Town and in the stored note.
    state.list = [mine, theirs];
    await session.refresh();
    await waitFor(() => expect(session.setupAction).toBeNull());
    expect(screen.queryByText(/Waiting for an administrator/)).toBeNull();
    expect(window.sessionStorage.getItem('mergescape.setup')).toBeNull();
  });

  it('says the same in Settings beside the list, and stops when the new installation shows up', async () => {
    const state = { list: [mine] };
    const { session } = await renderApp({
      hash: '#/settings',
      api: listed(state),
      session: { setupAction: 'request' },
    });
    const panel = screen.getByRole('region', { name: 'Installations' });
    expect(within(panel).getAllByText(/Installation/).length).toBeGreaterThan(0);
    expect(within(panel).getByText('Waiting for an administrator to approve.')).toBeTruthy();
    expect(within(panel).queryByText(/not installed anywhere/)).toBeNull();
    state.list = [mine, theirs];
    await session.refresh();
    await waitFor(() =>
      expect(within(panel).queryByText('Waiting for an administrator to approve.')).toBeNull(),
    );
  });

  it('clears the "needs a refresh" note on Town when an installation that was not there appears', async () => {
    const state = { list: [mine] };
    const { session } = await renderApp({
      api: listed(state),
      signInHref: SIGN_IN,
      session: { setupAction: 'install' },
    });
    expect(screen.getByText(/You just changed what is connected on GitHub/)).toBeTruthy();
    await session.refresh();
    expect(screen.getByText(/You just changed what is connected on GitHub/)).toBeTruthy();
    state.list = [theirs, mine];
    await session.refresh();
    await waitFor(() =>
      expect(screen.queryByText(/You just changed what is connected/)).toBeNull(),
    );
    expect(session.setupAction).toBeNull();
  });

  it('clears the "just installed" line in Settings the same way', async () => {
    const state = { list: [mine] };
    const { session } = await renderApp({
      hash: '#/settings',
      api: listed(state),
      signInHref: SIGN_IN,
      session: { setupAction: 'install' },
    });
    expect(screen.getByText(/GitHub says the App was just installed/)).toBeTruthy();
    state.list = [mine, theirs];
    await session.refresh();
    await waitFor(() =>
      expect(screen.queryByText(/GitHub says the App was just installed/)).toBeNull(),
    );
  });

  it('does not end on an installation that was already known, or on one that went away', async () => {
    const state = { list: [mine, theirs] };
    const { session } = await renderApp({
      api: listed(state),
      session: { setupAction: 'request', knownInstallations: [11, 22] },
    });
    state.list = [theirs];
    await session.refresh();
    state.list = [theirs, mine];
    await session.refresh();
    expect(session.setupAction).toBe('request');
  });

  it('uses the ids a reload remembered, so an installation approved while the page was closed counts', async () => {
    const state = { list: [mine, theirs] };
    const { session } = await renderApp({
      api: listed(state),
      session: { setupAction: 'request', knownInstallations: [11] },
    });
    expect(session.setupAction).toBeNull();
  });

  it('remembers the first list for a reload, as the ids the api gave and nothing else', async () => {
    window.sessionStorage.setItem('mergescape.setup', 'request');
    const state = { list: [mine] };
    await renderApp({ api: listed(state), session: { setupAction: 'request' } });
    expect(window.sessionStorage.getItem('mergescape.setup')).toBe('request:11');
  });
});

describe('"Try now" joins a refresh that is already running (F-56)', () => {
  it('waits for the read in flight, says it is trying, and does not start a second read', async () => {
    const base = createFixtureApi({ now: NOW });
    const state = { down: false, hold: null as null | { fail: () => void } };
    const me = vi.fn(async () => {
      if (state.hold) {
        await new Promise<void>((resolve) => (state.hold = { fail: resolve }));
        throw new ApiError(0, 'Could not reach the server.');
      }
      if (state.down) throw new ApiError(0, 'Could not reach the server.');
      return base.me();
    });
    const { session } = await renderApp({ api: { ...base, me } as Api });
    state.down = true;
    await session.refresh();
    await session.refresh();
    const tryNow = await screen.findByRole('button', { name: 'Try now' });
    // A poll's read is in the air when the player presses the button.
    state.hold = { fail: () => {} };
    const poll = session.refresh();
    const before = me.mock.calls.length;
    await fireEvent.click(tryNow);
    const trying = await screen.findByRole('button', { name: 'Trying…' });
    expect((trying as HTMLButtonElement).disabled).toBe(true);
    // The button is still waiting: the joined read has not ended.
    expect(screen.getByRole('button', { name: 'Trying…' })).toBeTruthy();
    state.hold.fail();
    await poll;
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try now' })).toBeTruthy());
    // One read answered both: the click did not start another.
    expect(me.mock.calls.length).toBe(before);
    expect(session.unreachable).toBe(true);
  });
});
