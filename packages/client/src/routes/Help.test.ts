/**
 * Help (`#/help`, F-54) and For administrators (`#/admins`, F-50): public screens whose claims are checked
 * against the code, the App manifest and PRIVACY.md, so they cannot drift from what is true.
 */
import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { CAPS, GAME_EVENT_KEYS } from '@mergescape/shared';
import ContactLine from '../lib/components/ContactLine.svelte';
import { DEFAULT_POLL_MS } from '../lib/session.svelte';
import {
  CONTACT_EMAIL,
  CONSTANTS_URL,
  NORMALIZE_URL,
  SCHEMA_URL,
  SCORER_URL,
} from '../lib/settings';
import { forbidNetwork, renderApp, textOf } from '../test/helpers';
import manifestJson from '../../../../docs/github-app-manifest.json?raw';
import privacyMd from '../../../../PRIVACY.md?raw';
import readmeMd from '../../../../README.md?raw';

forbidNetwork();

const manifest = JSON.parse(manifestJson) as {
  default_permissions: Record<string, string>;
  default_events: string[];
};
const region = (name: string) => screen.getByRole('region', { name });
const hrefs = (root: HTMLElement) =>
  within(root)
    .getAllByRole('link')
    .map((a) => a.getAttribute('href'));

describe('Help', () => {
  it('opens without signing in, with no rail and a way back to the start', async () => {
    await renderApp({ hash: '#/help', api: null, signInHref: 'https://api.example/auth/login' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Help');
    expect(document.title).toBe('Help · Mergescape');
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to the start' }).getAttribute('href')).toBe(
      '#/welcome',
    );
  });

  it('shows the rail with Settings marked when signed in, and goes back to Settings', async () => {
    await renderApp({ hash: '#/help' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(
      within(nav)
        .getByRole('link', { name: /Settings/ })
        .getAttribute('aria-current'),
    ).toBe('page');
    expect(screen.getByRole('link', { name: 'Back to Settings' }).getAttribute('href')).toBe(
      '#/settings',
    );
  });

  it('answers each question the brief names', async () => {
    await renderApp({ hash: '#/help' });
    for (const name of [
      'What earns XP, and what never does',
      'How long an event takes to show',
      'My work is not showing up',
      'The weekly run, Charms, Pledges, the Forge and Expeditions',
      'Putting the badge in a README',
      'Export and delete',
      'Report a bug',
    ]) {
      expect(region(name), name).toBeTruthy();
    }
    const missing = textOf(region('My work is not showing up'));
    for (const cause of [
      'not installed on that repository',
      'was not selected',
      'signed in after the work happened',
      "joined an organization's installation later",
      'Refresh from GitHub',
      'bot',
      'closed pull request',
      'cap',
      'administrator',
    ]) {
      expect(missing, cause).toContain(cause);
    }
  });

  it('matches the records: zero rows with a reason, badge off by default, gear drawn, export and delete as they now work', async () => {
    await renderApp({ hash: '#/help' });
    expect(textOf(region('My work is not showing up'))).toContain('muted row in the Combat Log');
    expect(textOf(region('Putting the badge in a README'))).toContain(
      'The badge is off until you turn it on',
    );
    expect(textOf(region('The weekly run, Charms, Pledges, the Forge and Expeditions'))).toContain(
      'drawn on your character',
    );
    const data = textOf(region('Export and delete'));
    expect(data).toContain('your id is on');
    expect(data).toContain('your id from every record we can find');
    expect(privacyMd).toContain('your id from every record we can find');
    // The records it cannot find are explained on the Privacy page, which Help links.
    expect(
      within(region('Export and delete'))
        .getByRole('link', { name: 'Privacy' })
        .getAttribute('href'),
    ).toBe('#/privacy');
    expect(textOf(region('Putting the badge in a README'))).toContain('Old Coin');
    expect(textOf(region('Putting the badge in a README'))).toContain(
      "login in the picture's title",
    );
    expect(textOf(region('Putting the badge in a README'))).not.toContain('and nothing else');
    expect(privacyMd).toContain('off until you turn it on');
  });

  it('links the published scorer and constants, and the repository, on GitHub', async () => {
    await renderApp({ hash: '#/help' });
    const xp = region('What earns XP, and what never does');
    expect(hrefs(xp)).toEqual([SCORER_URL, CONSTANTS_URL]);
    expect(SCORER_URL).toBe(
      'https://github.com/Andrew-Chemis/mergescape/blob/main/packages/shared/src/score.ts',
    );
    for (const link of within(xp).getAllByRole('link')) {
      expect(link.getAttribute('rel')).toContain('noopener');
      expect(link.getAttribute('target')).toBe('_blank');
    }
  });

  it('takes its numbers from the code, and quotes none that the scoring rules change', async () => {
    await renderApp({ hash: '#/help' });
    const page = textOf(screen.getByRole('main'));
    expect(page).toContain(`only the first ${CAPS.opensPerDay} opens a day`);
    expect(page).toContain(`every ${DEFAULT_POLL_MS / 1000} seconds`);
    // Targets, the Zone exponent and Region unlocks are tuned often: Help points at the scorer instead.
    expect(page).not.toMatch(/exponent|\bRenown \d|\b\d+%|\btarget of\b/i);
  });

  it('warns that issues are public, and points security reports somewhere private', async () => {
    await renderApp({ hash: '#/help' });
    const bug = region('Report a bug');
    expect(textOf(bug)).toContain('Issues there are public');
    expect(hrefs(bug)).toContain('https://github.com/Andrew-Chemis/mergescape/issues/new/choose');
    expect(hrefs(bug)).toContain(
      'https://github.com/Andrew-Chemis/mergescape/blob/main/SECURITY.md',
    );
  });

  it('shows the contact address as a mail link', async () => {
    await renderApp({ hash: '#/help' });
    expect(CONTACT_EMAIL).toBe('mergescape@andrewchemis.dev');
    expect(
      within(region('Report a bug'))
        .getByRole('link', { name: CONTACT_EMAIL as string })
        .getAttribute('href'),
    ).toBe(`mailto:${CONTACT_EMAIL}`);
  });

  it('links to the page for administrators', async () => {
    await renderApp({ hash: '#/help' });
    expect(hrefs(screen.getByRole('main'))).toContain('#/admins');
  });
});

describe('the contact line', () => {
  it('renders only when there is an address', () => {
    const { container, unmount } = render(ContactLine, { props: { email: '' } });
    expect(container.textContent).toBe('');
    unmount();
    const shown = render(ContactLine, { props: { email: 'team@example.test', lead: 'Write to' } });
    expect(shown.container.textContent).toBe('Write to team@example.test.');
    expect(shown.getByRole('link').getAttribute('href')).toBe('mailto:team@example.test');
  });
});

describe('For administrators', () => {
  it('opens without signing in and is reachable from Help, with a way back', async () => {
    await renderApp({ hash: '#/admins', api: null, signInHref: 'https://api.example/auth/login' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('For administrators');
    expect(document.title).toBe('For administrators · Mergescape');
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to the start' })).toBeTruthy();
  });

  it('names exactly the two permissions and the events of the App manifest', async () => {
    await renderApp({ hash: '#/admins' });
    const read = textOf(region('What the App can read'));
    expect(manifest.default_permissions).toEqual({ pull_requests: 'read', metadata: 'read' });
    expect(read).toContain('exactly two permissions');
    expect(read).toContain('Pull requests: Read');
    expect(read).toContain('Metadata: Read');
    expect(read).toContain('exactly three events');
    for (const event of [...manifest.default_events, 'installation', 'installation_repositories']) {
      expect(read, event).toContain(event);
    }
  });

  it('says honestly that Pull requests: Read could expose titles and comments, and that the code discards them', async () => {
    await renderApp({ hash: '#/admins' });
    const read = textOf(region('What the App can read'));
    expect(read).toContain('Pull requests: Read');
    expect(read).toMatch(/titles, descriptions and comment text/);
    // It also says the permission would allow reading diffs and commits, which Mergescape never requests.
    expect(read).toContain('files, diffs and commits of pull requests');
    expect(read).toContain('never requests any of that');
    expect(read).toContain('drops whatever arrives');
    // README.md says the same about the same code; the normaliser keeps none of those fields.
    expect(readmeMd).toContain('What `Pull requests: Read` can see, honestly.');
    for (const field of ['title', 'body', 'comment', 'login', 'path', 'diff', 'url', 'name']) {
      expect(GAME_EVENT_KEYS.has(field), field).toBe(false);
    }
  });

  it('says it cannot write and does not read code', async () => {
    await renderApp({ hash: '#/admins' });
    const cannot = textOf(region('What it cannot do'));
    expect(cannot).toContain('It cannot write');
    expect(cannot).toContain('cannot comment');
    expect(cannot).not.toMatch(/write access|can write/);
    expect(cannot).toContain('Contents');
    // Pull requests: Read allows diffs and commits, so it must not claim it cannot read them.
    expect(cannot).not.toMatch(/cannot read your code|cannot read .*commits/);
    expect(cannot).toContain('diffs and commits described above, which it never requests');
    expect(cannot).toContain('the rest of your repository');
  });

  it('gives the retention periods PRIVACY.md gives', async () => {
    await renderApp({ hash: '#/admins' });
    const stored = textOf(region('What is stored, and for how long'));
    for (const period of ['90 days', '7 days', '365 days']) {
      expect(stored, period).toContain(period);
      expect(privacyMd, period).toContain(period);
    }
    expect(stored).toContain('zero XP');
    expect(stored).toContain('A pointer');
    expect(stored).toContain('Repository names are never stored');
    expect(stored).toContain('numeric id');
    // The login, the webhook-body fingerprint and the credit ledger are on the list too.
    expect(stored).toContain('GitHub login');
    expect(stored).toContain('SHA-256');
    expect(stored).toContain('credit ledger');
  });

  it('says what is discarded, how to limit the App and how to remove it', async () => {
    await renderApp({ hash: '#/admins' });
    const discarded = textOf(region('What is discarded on arrival'));
    expect(discarded).toContain('titles and descriptions');
    // The people who have not signed in: the ids that are kept, named.
    expect(discarded).toContain('author');
    expect(discarded).toContain('whoever merged it');
    expect(discarded).toContain('each human reviewer');
    expect(discarded).toContain('numeric id of the account');
    expect(textOf(region('Limit it to chosen repositories'))).toContain('Only select repositories');
    const remove = textOf(region('Remove it'));
    expect(remove).toContain('Uninstall');
    expect(remove).toContain('not deleted by uninstalling');
    expect(remove).toContain('every record we can find');
    expect(
      within(region('Remove it')).getByRole('link', { name: 'Privacy' }).getAttribute('href'),
    ).toBe('#/privacy');
    expect(
      within(region('Remove it')).getByRole('link', { name: CONTACT_EMAIL as string }),
    ).toBeTruthy();
  });

  it('links the source, SECURITY.md, the discarding code, the field list and the Privacy page', async () => {
    await renderApp({ hash: '#/admins' });
    const links = hrefs(region('Check it yourself'));
    expect(links).toEqual([
      NORMALIZE_URL,
      SCHEMA_URL,
      'https://github.com/Andrew-Chemis/mergescape',
      'https://github.com/Andrew-Chemis/mergescape/blob/main/SECURITY.md',
      '#/privacy',
    ]);
  });
});
