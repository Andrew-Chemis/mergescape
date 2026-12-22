/**
 * Privacy and Terms: static pages with the text Requirement 13.3 asks for and the plain-words promise of
 * design.md section 10, reachable from Landing and Settings, and readable without signing in.
 */
import { screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { MOGUL_DISCLAIMER } from '@mergescape/shared';
import { LEGAL_UPDATED, PROMISES, RESPONSIBLE_PERSON } from '../lib/promises';
import { CONTACT_EMAIL } from '../lib/settings';
import { forbidNetwork, renderApp, textOf } from '../test/helpers';
import cookiesMd from '../../../../COOKIES.md?raw';
import privacyMd from '../../../../PRIVACY.md?raw';
import readmeMd from '../../../../README.md?raw';
import securityMd from '../../../../SECURITY.md?raw';
import termsMd from '../../../../TERMS.md?raw';

forbidNetwork();

describe('Privacy', () => {
  it('states the five things Requirement 13.3 requires, in plain language', async () => {
    await renderApp({ hash: '#/privacy' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Privacy');
    expect(document.title).toBe('Privacy · Mergescape');
    const plain = screen.getByRole('region', { name: 'In plain words' });
    const items = within(plain)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items).toEqual([...PROMISES]);

    const text = textOf(plain);
    // no code is read
    expect(text).toContain('We never read your code');
    // counts and timestamps only
    expect(text).toContain('We store counts and timestamps only');
    // export and delete are available
    expect(text).toContain('export or delete everything in one click');
    // activity from people who have not signed in is discarded
    expect(text).toContain("Activity from people who haven't signed in is discarded");
    // not a performance-review tool
    expect(text).toContain('not a performance-review tool');
  });

  it('uses the plain-words promise from the design, word for word', () => {
    expect(PROMISES.slice(0, 4).join(' ')).toBe(
      "We never read your code. Titles, comment text and diffs can arrive with GitHub's notifications; we drop them before anything is saved. We store counts and timestamps only. You can export or delete everything in one click. The App can't write to GitHub.",
    );
  });

  it('lists what is stored and what never is, and the other parties', async () => {
    await renderApp({ hash: '#/privacy' });
    expect(textOf(screen.getByRole('region', { name: 'What we store' }))).toContain(
      'numeric GitHub id',
    );
    const never = textOf(screen.getByRole('region', { name: 'What we never store' }));
    for (const word of ['Code, diffs', 'comment', 'access token', 'email', 'repositories']) {
      expect(never).toContain(word);
    }
    expect(textOf(screen.getByRole('region', { name: 'Cookies and other parties' }))).toContain(
      'Google Fonts',
    );
    expect(textOf(screen.getByRole('region', { name: "People who haven't signed in" }))).toContain(
      'dropped before it is saved',
    );
  });

  it('points at Settings for export and delete', async () => {
    await renderApp({ hash: '#/privacy' });
    const controls = screen.getByRole('region', { name: 'Your controls' });
    const links = within(controls).getAllByRole('link', { name: 'Settings' });
    expect(links.length).toBeGreaterThan(0);
    expect(links[0]?.getAttribute('href')).toBe('#/settings');
  });

  it('opens without signing in, with no navigation rail and a way back to the start', async () => {
    await renderApp({ hash: '#/privacy', api: null, signInHref: 'https://api.example/auth/login' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Privacy');
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to the start' }).getAttribute('href')).toBe(
      '#/welcome',
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('shows the navigation with Settings marked when signed in, and goes back to Settings', async () => {
    await renderApp({ hash: '#/privacy' });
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
});

describe('Terms', () => {
  it('says what the game is, that nothing is for sale, and carries the satire line', async () => {
    await renderApp({ hash: '#/terms' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Terms');
    expect(document.title).toBe('Terms · Mergescape');
    expect(textOf(screen.getByRole('region', { name: 'What Mergescape is' }))).toContain(
      'Gold is earned by shipping and can never be bought',
    );
    expect(textOf(screen.getByRole('region', { name: 'Not a performance tool' }))).toContain(
      'There is no manager view',
    );
    expect(textOf(screen.getByRole('region', { name: 'Not affiliated, and satire' }))).toContain(
      MOGUL_DISCLAIMER,
    );
  });

  it('opens without signing in', async () => {
    await renderApp({ hash: '#/terms', api: null, signInHref: null });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Terms');
    expect(screen.getByRole('link', { name: 'Back to the start' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
  });
});

describe('links to the legal pages', () => {
  it('Landing links to all three', async () => {
    await renderApp({ api: null, signInHref: 'https://api.example/auth/login' });
    const promise = screen.getByRole('region', { name: 'Our promise' });
    expect(within(promise).getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe(
      '#/privacy',
    );
    expect(within(promise).getByRole('link', { name: 'Terms' }).getAttribute('href')).toBe(
      '#/terms',
    );
    expect(within(promise).getByRole('link', { name: 'Cookies' }).getAttribute('href')).toBe(
      '#/cookies',
    );
  });

  it('Landing and Privacy show the same promise sentences', async () => {
    await renderApp({ api: null, signInHref: 'https://api.example/auth/login' });
    const landing = within(screen.getByRole('region', { name: 'Our promise' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(landing).toEqual([...PROMISES]);
  });

  it('Settings links to all three, to Help and the administrator page, the source and the scoring rules', async () => {
    await renderApp({ hash: '#/settings' });
    const legal = screen.getByRole('region', { name: 'The small print' });
    expect(
      within(legal)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual([
      '#/privacy',
      '#/terms',
      '#/cookies',
      '#/help',
      '#/admins',
      'https://github.com/Andrew-Chemis/mergescape',
      'https://github.com/Andrew-Chemis/mergescape/blob/main/packages/shared/src/score.ts',
      `mailto:${CONTACT_EMAIL}`,
    ]);
  });
});

describe('Privacy, Terms and Cookies say the same as PRIVACY.md, TERMS.md and COOKIES.md', () => {
  const pageText = () => textOf(screen.getByRole('main'));

  it('carry the same last-updated date', () => {
    for (const [name, doc] of Object.entries({ privacyMd, termsMd, cookiesMd })) {
      expect(doc, name).toContain(`_Last updated: ${LEGAL_UPDATED}_`);
    }
  });

  it('PRIVACY.md repeats the plain-words promise word for word', () => {
    for (const promise of PROMISES) {
      expect(privacyMd).toContain(promise);
    }
  });

  it('Privacy and PRIVACY.md give the same retention periods, region and badge facts', async () => {
    await renderApp({ hash: '#/privacy' });
    const page = pageText();
    for (const fact of [
      '90 days',
      '7 days',
      '10 minutes',
      '14 days',
      '6 hours',
      'us-east-1',
      'Google Fonts',
      'noren',
      'opt-in',
      'documented here first',
      'Cookies',
      'unranked',
    ]) {
      expect(page, `page: ${fact}`).toContain(fact);
      expect(privacyMd, `PRIVACY.md: ${fact}`).toContain(fact);
    }
  });

  it('name the responsible person from one constant, with no postal address', async () => {
    await renderApp({ hash: '#/privacy' });
    expect(RESPONSIBLE_PERSON).toBe('Andrew Chemis, Washington State, United States');
    expect(textOf(screen.getByRole('region', { name: 'Who is responsible' }))).toContain(
      RESPONSIBLE_PERSON,
    );
    expect(privacyMd).toContain(RESPONSIBLE_PERSON);
  });

  it('give the legal reasons, the place of processing and the right to complain', async () => {
    await renderApp({ hash: '#/privacy' });
    const page = pageText();
    for (const fact of [
      'Performing the service you asked for',
      'Legitimate interest',
      'processed in the United States',
      'standard data processing terms',
      'data protection authority',
      '365 days',
      'off until you turn it on',
      'at the very moment you deleted',
    ]) {
      expect(page.toLowerCase(), `page: ${fact}`).toContain(fact.toLowerCase());
      expect(privacyMd.toLowerCase(), `PRIVACY.md: ${fact}`).toContain(fact.toLowerCase());
    }
    // The old claims are gone from both: no live fetch of repository names, no deletion by "only yours".
    expect(page).not.toMatch(/fetched from GitHub live/i);
    expect(privacyMd).not.toMatch(/fetched from GitHub live/i);
    expect(page.toLowerCase()).not.toContain('lawyer');
    expect(privacyMd.toLowerCase()).not.toContain('reviewed by a lawyer');
  });

  it('both date the Future analytics section', async () => {
    await renderApp({ hash: '#/privacy' });
    expect(pageText()).toContain('Stated on 9 November 2026');
    expect(privacyMd).toContain('Stated on 9 November 2026');
  });

  it('both name every stored field of Requirement 3.1 and 3.2', async () => {
    await renderApp({ hash: '#/privacy' });
    // The page words them; the Markdown lists the exact names.
    for (const field of [
      'installation_id',
      'repo_id',
      'repo_private',
      'pr_number',
      'author_id',
      'opened_at',
      'merged_at',
      'closed_at',
      'merged_by_id',
      'additions',
      'deletions',
      'changed_files',
      'commits',
      'review_round_count',
      'sync_count',
      'draft',
      'base_ref_is_default',
      'pr_key',
      'reviewer_id',
      'reviewer_is_bot',
      'submitted_at',
      'inline_comment_count',
    ]) {
      expect(privacyMd, field).toContain(field);
    }
  });

  it('say that people who have not signed in are discarded, and name every number kept about them', async () => {
    await renderApp({ hash: '#/privacy' });
    expect(pageText()).toContain('dropped before it is saved');
    expect(privacyMd).toContain("Activity from people who haven't signed in is discarded");
    const others = textOf(screen.getByRole('region', { name: "People who haven't signed in" }));
    const mdOthers = privacyMd.slice(privacyMd.indexOf("## People who haven't signed in"));
    for (const [where, text] of [
      ['Privacy', others],
      ['PRIVACY.md', mdOthers],
    ] as const) {
      // The reviewer, and the author and merger of the pull request, and the installation's account.
      expect(text, where).toMatch(/exceptions/);
      expect(text, where).toMatch(/author/);
      expect(text, where).toMatch(/merged it|merger/);
      expect(text, where).toMatch(/reviewer/);
      expect(text, where).toMatch(/account/);
    }
    // The promise says so too, on Landing and in PRIVACY.md.
    expect(PROMISES.join(' ')).toContain('The one trace is their numeric id on a pull request');
    // The legal reasons name them, not only reviewers.
    const reasons = textOf(screen.getByRole('region', { name: 'Our legal reasons' }));
    expect(reasons).toContain('the author, the merger and each reviewer');
    expect(privacyMd).toContain('the author, the merger and each reviewer');
  });

  it('list the body fingerprint and the credit ledger (7 days) and the login among the stored data', async () => {
    await renderApp({ hash: '#/privacy' });
    const stored = textOf(screen.getByRole('region', { name: 'What we store' }));
    for (const [where, text] of [
      ['Privacy', stored],
      ['PRIVACY.md', privacyMd],
    ] as const) {
      expect(text, where).toContain('SHA-256');
      expect(text, where).toMatch(/credit ledger/);
      expect(text, where).toContain('GitHub login');
    }
    const kept = textOf(screen.getByRole('region', { name: 'How long we keep it' }));
    expect(kept).toContain('Webhook delivery ids, body fingerprints and the credit ledger');
    expect(privacyMd).toContain('Webhook delivery ids, body fingerprints and the credit ledger');
  });

  it('say the App can read pull request diffs and commits in principle, and never asks for them', async () => {
    await renderApp({ hash: '#/privacy' });
    const never = textOf(screen.getByRole('region', { name: 'What we never store' }));
    for (const text of [never, privacyMd]) {
      expect(text).toContain('diffs and commits');
      expect(text).toContain('never asks for them');
    }
    for (const doc of [readmeMd, securityMd]) {
      expect(doc).toMatch(/diffs and commits|diffs, commits/);
    }
  });

  it('Terms and TERMS.md agree on the age, the as-is terms, the satire line and the governing law', async () => {
    await renderApp({ hash: '#/terms' });
    const page = pageText();
    for (const fact of [
      MOGUL_DISCLAIMER,
      '13',
      '16',
      'uptime',
      'Export',
      'not a performance',
      'There is no manager view',
      'laws of the State of Washington',
      'state and federal courts',
      'mandatory consumer rights',
    ]) {
      const wanted = fact.toLowerCase();
      expect(page.toLowerCase(), `page: ${fact}`).toContain(wanted);
      expect(termsMd.toLowerCase(), `TERMS.md: ${fact}`).toContain(wanted);
    }
    // No placeholder is left to fill in, in either place.
    expect(page).not.toMatch(/\[governing law|to be filled in/i);
    expect(termsMd).not.toMatch(/\[governing law|to be filled in/i);
  });

  it('Cookies and COOKIES.md list the same keys and say that no cookies are set', async () => {
    await renderApp({ hash: '#/cookies' });
    const page = pageText();
    for (const key of [
      'mergescape.token',
      'mergescape.mogulSeen',
      'mergescape.lastWeekSeen',
      'mergescape.consent',
      'mergescape.setup',
    ]) {
      expect(page, key).toContain(key);
      expect(cookiesMd, key).toContain(key);
    }
    expect(page).toContain('Mergescape sets no tracking cookies.');
    expect(cookiesMd).toContain('**Mergescape sets no tracking cookies.**');
    expect(page).toContain('one strictly necessary cookie');
    expect(cookiesMd).toContain('one strictly necessary cookie');
    for (const fact of [
      'Clear local data',
      'Sign out',
      'GitHub',
      'Analytics are not yet enabled',
      'opt-in',
    ]) {
      expect(page, `page: ${fact}`).toContain(fact);
    }
    expect(cookiesMd).toContain('**no analytics today**');
  });

  it('the three documents point at each other', () => {
    expect(privacyMd).toContain('COOKIES.md');
    expect(privacyMd).toContain('TERMS.md');
    expect(termsMd).toContain('PRIVACY.md');
    expect(cookiesMd).toContain('PRIVACY.md');
  });
});

describe('the contact address', () => {
  it('is shown on Privacy and Terms as a mail link, and written in PRIVACY.md, TERMS.md and SECURITY.md', async () => {
    for (const hash of ['#/privacy', '#/terms']) {
      const view = await renderApp({ hash });
      const link = within(screen.getByRole('region', { name: 'Contact' })).getByRole('link', {
        name: CONTACT_EMAIL as string,
      });
      expect(link.getAttribute('href'), hash).toBe(`mailto:${CONTACT_EMAIL}`);
      view.unmount();
    }
    for (const [name, doc] of Object.entries({ privacyMd, termsMd, securityMd })) {
      expect(doc, name).toContain(`[${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL})`);
    }
  });

  it('SECURITY.md keeps private reporting as the first route and says never to use a public issue', () => {
    expect(securityMd.indexOf('private vulnerability reporting')).toBeLessThan(
      securityMd.indexOf(CONTACT_EMAIL as string),
    );
    expect(securityMd).toContain('Do not put the details of a vulnerability in a public issue.');
  });
});

describe('the session-storage word', () => {
  it('Privacy, PRIVACY.md, the Cookies page and COOKIES.md all say it lives in session storage until the tab closes', async () => {
    for (const hash of ['#/privacy', '#/cookies']) {
      const view = await renderApp({ hash });
      expect(textOf(screen.getByRole('main')), hash).toContain('session storage');
      view.unmount();
    }
    expect(privacyMd).toContain('lives in session storage until you close the tab');
    expect(cookiesMd).toContain(
      'one short note in session storage, which goes when you close the tab',
    );
  });
});
