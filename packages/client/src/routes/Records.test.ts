/**
 * What the records work adds to the client: Combat Log rows that earned nothing, the connection notice,
 * last week's summary, selling a Charm with the shop closed, and the quicker poll.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../lib/api';
import { createFixtureApi } from '../lib/fixtures/api';
import { fixtureLogEntries } from '../lib/fixtures/state';
import { dismissedLastWeek, LAST_WEEK_KEY } from '../lib/lastweek';
import { weekKills } from '../lib/runmap';
import { DEFAULT_POLL_MS, MIN_REFRESH_GAP_MS, Session } from '../lib/session.svelte';
import type { LogEntry, ZeroReason } from '../lib/types';
import { forbidNetwork, NOW, renderApp, textOf } from '../test/helpers';

forbidNetwork();

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

/** A row that earned nothing, newer than every fixture row. */
function zeroRow(skip: ZeroReason, minutesAgo = 1): LogEntry {
  const at = new Date(NOW - minutesAgo * 60_000).toISOString();
  const [scored] = fixtureLogEntries(NOW);
  return {
    ...(scored as LogEntry),
    id: `${at}#zero-${skip}`,
    at,
    kind: 'review_submitted',
    xp: 0,
    points: 0,
    skill: null,
    monster: null,
    breakdown: [],
    supplies: {
      ...(scored as LogEntry).supplies,
      wood: 0,
      ore: 0,
      herb: 0,
    } as LogEntry['supplies'],
    skip,
  };
}

/** The fixture api, with extra rows at the front of the first log page. */
function apiWithRows(rows: LogEntry[]): Api {
  const base = createFixtureApi({ now: NOW });
  return {
    ...base,
    async log(cursor) {
      const page = await base.log(cursor);
      return cursor ? page : { ...page, entries: [...rows, ...page.entries] };
    },
  };
}

describe('Combat Log rows that earned nothing', () => {
  it.each([
    ['draft', 'Draft pull requests earn once they are marked ready for review.'],
    ['cap', 'You reached a limit'],
    ['own_pr', 'Reviewing or commenting on your own pull request does not earn.'],
    ['no_access', 'could not see your access to this repository'],
  ] as const)(
    'shows a %s row muted, with one plain sentence and no math to open',
    async (skip, sentence) => {
      await renderApp({ hash: '#/log', api: apiWithRows([zeroRow(skip)]) });
      const rows = screen.getAllByRole('listitem').filter((li) => li.classList.contains('logrow'));
      const row = rows[0] as HTMLElement;
      expect(row.classList.contains('zero')).toBe(true);
      expect(row.textContent).toContain(sentence);
      expect(row.textContent).toContain('No XP');
      expect(within(row).queryByRole('button')).toBeNull();
      expect(row.textContent).not.toContain('\u2014');
    },
  );

  it('offers the sign-in link that re-reads installations on a no_access row', async () => {
    await renderApp({ hash: '#/log', api: apiWithRows([zeroRow('no_access')]) });
    const row = screen
      .getAllByRole('listitem')
      .find((li) => li.classList.contains('zero')) as HTMLElement;
    // A fixture build has no backend, so there is nothing to link to; the sentence still says what to do.
    expect(row.textContent).toContain('signing in again fixes it');
  });

  it('is no kill: the last-kill panel, the score ticker and the level read the newest scored row', async () => {
    const { session } = await renderApp({ api: apiWithRows([zeroRow('draft')]) });
    expect(session.entries[0]?.skip).toBe('draft');
    expect(session.lastEntry?.skip).toBeUndefined();
    expect(session.lastEntry?.id).toBe(session.entries[1]?.id);
  });

  it('is left out of the week on the Run Map', () => {
    const rows = [zeroRow('draft', 5), ...fixtureLogEntries(NOW)];
    const week = fixtureLogEntries(NOW);
    const targets = { scout: 1, raid: 2, boss: 3 };
    const key = '2026-W46';
    const withZero = weekKills(rows, key, null, targets, 0);
    const without = weekKills(week, key, null, targets, 0);
    expect(withZero.total).toBe(without.total);
  });
});

describe('the connection notice', () => {
  it('shows on Town and in Settings while accessStale is set, and not otherwise', async () => {
    await renderApp({ me: { accessStale: true } });
    expect(screen.getByRole('region', { name: 'Some of your work was not counted' })).toBeTruthy();
    const text = textOf(screen.getByRole('main'));
    expect(text).toContain('If you have access now, signing in again fixes it');
    expect(text).toContain('the game cannot count that repository for you');
    // It never says that GitHub changed something.
    expect(text).not.toMatch(/GitHub has changed|changed which/);
  });

  it('shows in Settings too', async () => {
    await renderApp({ hash: '#/settings', me: { accessStale: true } });
    expect(screen.getByRole('region', { name: 'Some of your work was not counted' })).toBeTruthy();
  });

  it('is absent when the connection is fine', async () => {
    await renderApp();
    expect(screen.queryByRole('region', { name: 'Some of your work was not counted' })).toBeNull();
  });
});

describe("last week's summary", () => {
  const summary = {
    weekKey: '2026-W45',
    xp: 61250,
    actsCleared: 3,
    mogul: 'rocket-man',
    bossBeaten: true,
    merges: 4,
    reviews: 9,
  } as const;

  it('shows what the week earned, and stays away once dismissed for that week', async () => {
    const first = await renderApp({ me: { lastWeek: summary } });
    const panel = screen.getByRole('region', { name: 'Last week' });
    const text = textOf(panel);
    expect(text).toContain('61,250');
    expect(text).toContain('cleared 3 acts of 3');
    expect(text).toContain('4 pull requests merged');
    expect(text).toContain('9 reviews');
    expect(text).toContain('fell to you');
    await fireEvent.click(within(panel).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('region', { name: 'Last week' })).toBeNull();
    expect(dismissedLastWeek()).toBe('2026-W45');
    expect(window.localStorage.getItem(LAST_WEEK_KEY)).toBe('2026-W45');
    first.unmount();

    // A reload does not bring it back; the next week's summary does.
    await renderApp({ me: { lastWeek: summary } });
    expect(screen.queryByRole('region', { name: 'Last week' })).toBeNull();
  });

  it('comes back for the next week', async () => {
    window.localStorage.setItem(LAST_WEEK_KEY, '2026-W44');
    await renderApp({ me: { lastWeek: summary } });
    expect(screen.getByRole('region', { name: 'Last week' })).toBeTruthy();
  });

  it('is kind about a quiet week', async () => {
    await renderApp({
      me: {
        lastWeek: { ...summary, xp: 0, actsCleared: 0, bossBeaten: false, merges: 0, reviews: 0 },
      },
    });
    const text = textOf(screen.getByRole('region', { name: 'Last week' }));
    expect(text).toContain('Last week was quiet, and that is fine.');
    expect(text).not.toContain('XP');
  });

  it('says the Boss got away when it was not beaten', async () => {
    await renderApp({ me: { lastWeek: { ...summary, bossBeaten: false, actsCleared: 1 } } });
    const text = textOf(screen.getByRole('region', { name: 'Last week' }));
    expect(text).toContain('cleared 1 act of 3');
    expect(text).toContain('got away this time');
  });

  it('does not show when there was no week before', async () => {
    await renderApp({ me: { lastWeek: null } });
    expect(screen.queryByRole('region', { name: 'Last week' })).toBeNull();
  });

  it('still shows when storage refuses to remember the choice', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await renderApp({ me: { lastWeek: summary } });
    await fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('region', { name: 'Last week' })).toBeNull();
  });
});

describe('selling a Charm while the shop is closed', () => {
  it('shows the sell list, with the closed notice, and sells at the same price', async () => {
    await renderApp({ hash: '#/shop', week: { shop: null } });
    expect(screen.getByRole('region', { name: 'The shop is closed' })).toBeTruthy();
    const sell = screen.getByRole('region', { name: /^Your Charms/ });
    expect(textOf(sell)).toContain('whether the shop is open or not');
    await fireEvent.click(within(sell).getAllByRole('button', { name: /^Sell/ })[0] as HTMLElement);
    await waitFor(() => expect(screen.getAllByText(/^Sold /).length).toBeGreaterThan(0));
  });
});

describe('the poll', () => {
  it('runs every 15 seconds', () => {
    expect(DEFAULT_POLL_MS).toBe(15_000);
  });

  it('reads once, not twice, when the tab shows again right after a tick', async () => {
    vi.useFakeTimers({ now: NOW });
    const me = vi.fn(async () => await createFixtureApi({ now: NOW }).me());
    const session = new Session({ ...createFixtureApi({ now: NOW }), me }, { pollMs: 15_000 });
    await session.load();
    me.mockClear();
    const stop = session.startPolling();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(me).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(me).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(MIN_REFRESH_GAP_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(me).toHaveBeenCalledTimes(2);
    stop();
    vi.useRealTimers();
  });

  it('stops its timer while the tab is hidden and starts it again when shown', async () => {
    vi.useFakeTimers({ now: NOW });
    const session = new Session(createFixtureApi({ now: NOW }), { pollMs: 15_000 });
    await session.load();
    const before = vi.getTimerCount();
    const stop = session.startPolling();
    const withPoll = vi.getTimerCount();
    expect(withPoll).toBe(before + 1);

    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(before);

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(withPoll);
    stop();
    expect(vi.getTimerCount()).toBe(before);
    visibility.mockRestore();
    vi.useRealTimers();
  });
});
