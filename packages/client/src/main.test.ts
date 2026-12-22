/**
 * The entry point, end to end against a stubbed api: what the page does with the fragment the sign-in
 * redirect leaves in the address bar. The api sends `#token=<jwt>` on success and `#error=<code>` when
 * sign-in fails; the router must never read either as a path.
 */
import { screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readToken, TOKEN_KEY } from './lib/api';
import { fixtureInstallations, fixtureLogEntries, fixtureMe } from './lib/fixtures/state';
import { NOW } from './test/helpers';

const TOKEN = 'aaa.bbb.ccc';
const API = 'https://api.example';

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** The three reads the app makes on load, answered from the fixtures. */
const stubbedApi = () =>
  vi.fn(async (input: string | URL | Request) => {
    const path = new URL(String(input)).pathname;
    if (path === '/me') return json(fixtureMe(NOW));
    if (path === '/log') return json({ entries: fixtureLogEntries(NOW), nextCursor: null });
    if (path === '/installations') return json(fixtureInstallations());
    throw new Error(`unexpected request to ${path}`);
  });

async function boot(hash: string): Promise<void> {
  window.history.replaceState(null, '', `/${hash}`);
  vi.resetModules();
  await import('./main');
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  vi.stubEnv('VITE_API_ORIGIN', API);
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllEnvs();
});

describe('when sign-in did not work', () => {
  it.each([
    ['access_denied', /sign-in was cancelled/],
    ['invalid_state', /expired or was already used/],
    ['invalid_request', /could not read/],
    ['github_unavailable', /GitHub did not answer/],
    ['auth_failed', /could not confirm who you are/],
    ['server_error', /went wrong on our side/],
  ])(
    '#error=%s shows a notice on Landing and leaves the address bar clean',
    async (code, words) => {
      vi.stubGlobal('fetch', stubbedApi());
      await boot(`#error=${code}`);
      expect((await screen.findByRole('status')).textContent).toMatch(words);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Mergescape');
      expect(screen.getByRole('link', { name: 'Sign in with GitHub' }).getAttribute('href')).toBe(
        `${API}/auth/login`,
      );
      expect(window.location.hash).toBe('');
      expect(readToken()).toBeNull();
    },
  );

  it('an #error= code nobody knows still gets a notice, not the text it carried', async () => {
    vi.stubGlobal('fetch', stubbedApi());
    await boot('#error=<img src=x>');
    expect((await screen.findByRole('status')).textContent).toBe(
      'Sign-in did not finish. Try signing in again.',
    );
    expect(document.querySelector('img')).toBeNull();
  });

  it('says so when the browser will not keep the token, instead of looping through sign-in', async () => {
    vi.stubGlobal('fetch', stubbedApi());
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await boot(`#token=${TOKEN}`);
    expect((await screen.findByRole('status')).textContent).toContain('blocks site storage');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Mergescape');
    expect(window.location.hash).toBe('');
  });
});

describe('when the player is already signed in', () => {
  it('a failed sign-in attempt does not turn into a "not found" page', async () => {
    window.localStorage.setItem(TOKEN_KEY, TOKEN);
    const fetchFn = stubbedApi();
    vi.stubGlobal('fetch', fetchFn);
    await boot('#error=access_denied');
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Town'));
    expect(screen.queryByText(/Nothing lives at/)).toBeNull();
    expect(window.location.hash).toBe('');
    expect(readToken()).toBe(TOKEN);
  });

  it('a good sign-in stores the token and opens the game on the first load', async () => {
    const fetchFn = stubbedApi();
    vi.stubGlobal('fetch', fetchFn);
    await boot(`#token=${TOKEN}`);
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Town'));
    expect(readToken()).toBe(TOKEN);
    expect(window.location.hash).toBe('');
    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${TOKEN}`);
  });
});

describe('when the page runs on demo data', () => {
  afterEach(() => {
    vi.doUnmock('./lib/fixtures/api');
  });

  it('?fixture=1 opens Town without asking the api', async () => {
    const fetchFn = stubbedApi();
    vi.stubGlobal('fetch', fetchFn);
    await boot('?fixture=1');
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Town'));
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('says so on Landing when the demo data cannot be loaded', async () => {
    vi.doMock('./lib/fixtures/api', () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    await boot('?fixture=1');
    expect((await screen.findByRole('status')).textContent).toContain('demo data did not load');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Mergescape');
  });
});

describe('when GitHub sends the player back from the App install page (F-08)', () => {
  const town = () =>
    waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Town'));

  it('setup_action=request shows the waiting state, cleans the address and remembers it for the tab', async () => {
    vi.stubGlobal('fetch', stubbedApi());
    await boot('?fixture=noinstall&installation_id=424242&setup_action=request#/');
    await town();
    const status = await screen.findByText('Waiting for an administrator to approve.');
    expect(status.closest('[role="status"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Send them this page' }).getAttribute('href')).toBe(
      '#/admins',
    );
    // The address keeps the demo variant and the route, and loses both parameters.
    expect(window.location.search).toBe('?fixture=noinstall');
    expect(window.location.hash).toBe('#/');
    expect(document.body.textContent).not.toContain('424242');
    // The word, then the installation ids the api showed when the player came back (none yet).
    expect(window.sessionStorage.getItem('mergescape.setup')).toBe('request:');
    // A reload in the same tab, with a clean address, still says so.
    document.body.innerHTML = '<div id="app"></div>';
    await boot('?fixture=noinstall#/');
    await screen.findByText('Waiting for an administrator to approve.');
  });

  it('setup_action=install tells the player to refresh, with the sign-in link', async () => {
    vi.stubGlobal('fetch', stubbedApi());
    await boot('?fixture=noinstall&installation_id=7&setup_action=install#/');
    await town();
    expect(await screen.findByText('GitHub says the App is installed.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Refresh from GitHub' }).getAttribute('href')).toBe(
      `${API}/auth/login`,
    );
    expect(window.location.search).toBe('?fixture=noinstall');
    expect(window.sessionStorage.getItem('mergescape.setup')).toBeNull();
  });

  it('ignores any other value, and still cleans the address', async () => {
    vi.stubGlobal('fetch', stubbedApi());
    await boot('?fixture=noinstall&installation_id=7&setup_action=update#/');
    await town();
    expect(screen.queryByText(/Waiting for an administrator/)).toBeNull();
    expect(screen.queryByText(/GitHub says the App is installed/)).toBeNull();
    expect(window.location.search).toBe('?fixture=noinstall');
  });

  it('shows nothing about waiting once the character has an installation', async () => {
    vi.stubGlobal('fetch', stubbedApi());
    await boot('?fixture=1&setup_action=request#/');
    await town();
    expect(screen.queryByText(/Waiting for an administrator/)).toBeNull();
  });
});
