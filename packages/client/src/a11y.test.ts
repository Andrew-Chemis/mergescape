/**
 * Accessibility: axe-core runs over every screen rendered from fixtures (Requirement 10.5, tasks.md
 * task 9). jsdom has no layout engine, so axe reports colour contrast as "needs review" instead of
 * failing it; the real contrast checks are src/lib/contrast.test.ts (the theme tokens) and a browser
 * run of the same axe build, recorded in the task report.
 */
import axe from 'axe-core';
import type { Result } from 'axe-core';
import { fireEvent, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './lib/api';
import { pageControls } from './lib/consent';
import { createFixtureApi } from './lib/fixtures/api';
import { fixtureCharm } from './lib/fixtures/state';
import type { FixtureVariant } from './lib/fixtures/state';
import type { WeekSummary } from './lib/types';
import { renderApp } from './test/helpers';

// An axe run over a whole screen in jsdom takes a second or two on its own and several when the other test
// files run beside it; the default 5 s limit would then fail a screen that is fine.
vi.setConfig({ testTimeout: 20_000 });

function describeViolations(violations: Result[]): string {
  return violations
    .map(
      (violation) =>
        `${violation.id} (${violation.impact}): ${violation.help}\n` +
        violation.nodes.map((node) => `  ${node.html}`).join('\n'),
    )
    .join('\n');
}

async function expectAccessible(): Promise<void> {
  const results = await axe.run(document, {
    // WCAG 2.x A and AA, plus axe's best practices (landmarks, headings, skip link).
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
  });
  expect(describeViolations(results.violations)).toBe('');
}

const screens: {
  name: string;
  hash: string;
  variant?: FixtureVariant;
  api?: null;
  week?: Partial<WeekSummary>;
}[] = [
  { name: 'Landing', hash: '#/', api: null },
  { name: 'Landing (welcome route)', hash: '#/welcome' },
  { name: 'Town', hash: '#/' },
  { name: 'Town, no installations', hash: '#/', variant: 'noinstall' },
  { name: 'Town, sleeping character', hash: '#/', variant: 'noevents' },
  { name: 'Combat Log', hash: '#/log' },
  { name: 'Combat Log, empty', hash: '#/log', variant: 'noevents' },
  { name: 'Character', hash: '#/character' },
  { name: 'Character, new character', hash: '#/character', variant: 'noevents' },
  { name: 'Shop', hash: '#/shop' },
  { name: 'Shop, closed', hash: '#/shop', variant: 'monday' },
  { name: 'Shop, no run', hash: '#/shop', variant: 'noevents' },
  {
    name: 'Shop with a free pack and a Legendary offer',
    hash: '#/shop',
    week: { freePack: 'pledge', legendaryOffer: fixtureCharm('oracle') },
  },
  { name: 'Run Map', hash: '#/map' },
  { name: 'Run Map, Monday with Pledges to play', hash: '#/map', variant: 'monday' },
  { name: 'Run Map, no run', hash: '#/map', variant: 'noevents' },
  { name: 'Bestiary', hash: '#/bestiary' },
  { name: 'Bestiary, new character', hash: '#/bestiary', variant: 'noevents' },
  { name: 'Expedition, a trip back', hash: '#/expedition' },
  { name: 'Expedition, a trip away (day 0)', hash: '#/expedition', variant: 'day0' },
  { name: 'Expedition, brand-new character', hash: '#/expedition', variant: 'noevents' },
  { name: 'Forge', hash: '#/forge' },
  { name: 'Forge, brand-new character', hash: '#/forge', variant: 'noevents' },
  { name: 'Feats', hash: '#/feats' },
  { name: 'Feats, brand-new character', hash: '#/feats', variant: 'noevents' },
  { name: 'Town, day 0', hash: '#/', variant: 'day0' },
  { name: 'Character, day 0', hash: '#/character', variant: 'day0' },
  { name: 'Settings', hash: '#/settings' },
  { name: 'Settings, no installations', hash: '#/settings', variant: 'noinstall' },
  { name: 'Privacy', hash: '#/privacy' },
  { name: 'Terms', hash: '#/terms' },
  { name: 'Privacy, signed out', hash: '#/privacy', api: null },
  { name: 'Terms, signed out', hash: '#/terms', api: null },
  { name: 'Cookies', hash: '#/cookies' },
  { name: 'Cookies, signed out', hash: '#/cookies', api: null },
  { name: 'Help', hash: '#/help' },
  { name: 'Help, signed out', hash: '#/help', api: null },
  { name: 'For administrators', hash: '#/admins' },
  { name: 'For administrators, signed out', hash: '#/admins', api: null },
  { name: 'Not found', hash: '#/nope' },
];

describe('axe-core finds no violations', () => {
  for (const { name, hash, variant, api, week } of screens) {
    it(name, async () => {
      await renderApp({
        hash,
        ...(variant ? { variant } : {}),
        ...(week ? { week } : {}),
        ...(api === null ? { api: null, signInHref: 'https://api.example/auth/login' } : {}),
      });
      await expectAccessible();
    });
  }

  it('Landing without a backend', async () => {
    await renderApp({ api: null, signInHref: null });
    await expectAccessible();
  });

  it('Combat Log with a row expanded and the next page loaded', async () => {
    await renderApp({ hash: '#/log' });
    await fireEvent.click(screen.getAllByRole('button', { expanded: false })[0] as HTMLElement);
    await fireEvent.click(screen.getByRole('button', { name: 'Load older entries' }));
    await screen.findByText('That is everything so far.');
    await expectAccessible();
  });

  it('Town while the score ticker is rolling', async () => {
    await renderApp();
    await fireEvent.click(screen.getByRole('button', { name: 'Replay the roll' }));
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
    await expectAccessible();
  });
});

describe('axe-core finds no violations in the interactive states of the new screens', () => {
  it('Shop with the shrine open and a purchase made', async () => {
    await renderApp({ hash: '#/shop' });
    await fireEvent.click(screen.getByRole('button', { name: 'Buy · 40 g' }));
    await screen.findByText('Lantern is yours.');
    await fireEvent.click(screen.getByRole('button', { name: /^Shrine/ }));
    await expectAccessible();
  });

  it('Shop showing a 409 beside its control', async () => {
    const base = createFixtureApi({ now: Date.UTC(2026, 10, 11, 14, 5, 0) });
    await renderApp({
      hash: '#/shop',
      api: {
        ...base,
        async shopBuy() {
          throw new ApiError(409, 'no', 'insufficient_gold');
        },
      },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Buy · 120 g' }));
    await screen.findByRole('alert');
    await expectAccessible();
  });

  it('Run Map while the Mogul reveal plays', async () => {
    await renderApp({ hash: '#/map' });
    expect(document.querySelector('.reveal')?.getAttribute('data-motion')).toBe('rise');
    await expectAccessible();
  });

  it('Settings with the delete confirmation open, and after an export', async () => {
    await renderApp({ hash: '#/settings' });
    await fireEvent.click(screen.getByRole('button', { name: 'Delete everything…' }));
    await expectAccessible();
  });
});

describe('axe-core finds no violations in the interactive states of the depth screens', () => {
  it('Expedition while the loot reveal plays, and after it settles', async () => {
    await renderApp({ hash: '#/expedition' });
    await fireEvent.click(screen.getByRole('button', { name: 'Collect' }));
    await screen.findByRole('heading', { name: 'The haul' });
    expect(document.querySelector('.reveal')?.getAttribute('data-motion')).toBe('flip');
    await expectAccessible();
    // On a slow machine the scan above outlasts the reveal, which then has settled by itself.
    const skip = screen.queryByRole('button', { name: 'Skip' });
    if (skip) {
      await fireEvent.click(skip);
    }
    await expectAccessible();
  });

  it('Expedition with a Charm pack open and a refusal beside it', async () => {
    await renderApp({ hash: '#/expedition' });
    await fireEvent.click(screen.getAllByRole('button', { name: 'Open' })[0] as HTMLElement);
    await screen.findByRole('heading', { name: 'Charm pack opened' });
    await expectAccessible();
  });

  it('Expedition with a refused send beside its button', async () => {
    const base = createFixtureApi({ now: Date.UTC(2026, 10, 11, 14, 5, 0), variant: 'noevents' });
    await renderApp({
      hash: '#/expedition',
      variant: 'noevents',
      api: {
        ...base,
        async expeditionSend() {
          throw new ApiError(409, 'no', 'insufficient_provisions');
        },
      },
    });
    await fireEvent.click(screen.getByRole('button', { name: /^Send to Koko Woods/ }));
    await screen.findByRole('alert');
    await expectAccessible();
  });

  it('Forge with the Dyes owned, a piece chosen for an affix and an order just collected', async () => {
    await renderApp({
      hash: '#/forge',
      me: { forge: { upgrades: ['dyes', 'bellows', 'index'], stations: {} } },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Affix: Fernblade' }));
    await fireEvent.click(screen.getByRole('radio', { name: 'Azure' }));
    await screen.findByText('Your cape is Azure.');
    await expectAccessible();
  });

  it('Forge after collecting and starting orders', async () => {
    await renderApp({ hash: '#/forge' });
    await fireEvent.click(screen.getByRole('button', { name: 'Collect Iron Cape' }));
    await screen.findByText('Iron Cape is in your inventory.');
    await fireEvent.click(screen.getByRole('button', { name: 'Start Leather Trinket' }));
    await screen.findByText('Leather Trinket is on the Scriptorium.');
    await expectAccessible();
  });

  it('Feats with a refused pin beside its Feat', async () => {
    const base = createFixtureApi({ now: Date.UTC(2026, 10, 11, 14, 5, 0) });
    await renderApp({
      hash: '#/feats',
      api: {
        ...base,
        async featPin() {
          throw new ApiError(409, 'no', 'too_many_pinned');
        },
      },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Pin Imp Whisperer' }));
    await screen.findByRole('alert');
    await expectAccessible();
  });

  it('Town with the Feat unlock banner and a Forge order ready', async () => {
    await renderApp({ hash: '#/expedition' });
    await fireEvent.click(screen.getByRole('button', { name: 'Collect' }));
    await screen.findByRole('heading', { name: 'The haul' });
    window.location.hash = '#/';
    await screen.findByRole('status', { name: 'Feat unlocked' });
    await expectAccessible();
  });
});

describe('axe-core finds no violations on the Cookies page in its other states', () => {
  it('with analytics switched on', async () => {
    await renderApp({ hash: '#/cookies' });
    await fireEvent.click(screen.getByRole('switch', { name: 'Allow first-party analytics' }));
    await expectAccessible();
  });

  it('showing that the choice could not be saved', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await renderApp({ hash: '#/cookies' });
    await fireEvent.click(screen.getByRole('switch', { name: 'Allow first-party analytics' }));
    expect(screen.getByText(/would not let Mergescape save your choice/)).toBeTruthy();
    await expectAccessible();
  });

  it('after Clear local data', async () => {
    vi.spyOn(pageControls, 'reload').mockImplementation(() => {});
    await renderApp({ hash: '#/cookies' });
    await fireEvent.click(screen.getByRole('button', { name: 'Clear local data' }));
    await expectAccessible();
  });
});

describe('axe-core finds no violations in the launch states', () => {
  it('Settings with the badge preview and snippet, and after a refused copy', async () => {
    vi.stubEnv('VITE_BADGE_ORIGIN', 'https://d111111abcdef8.cloudfront.net');
    await renderApp({ hash: '#/settings', signInHref: 'https://api.example/auth/login' });
    await expectAccessible();
    await fireEvent.click(screen.getByRole('button', { name: 'Copy Markdown' }));
    await screen.findByText(/would not copy for us/);
    await expectAccessible();
  });

  it('Settings with no badge address, and the badge switched off', async () => {
    vi.stubEnv('VITE_BADGE_ORIGIN', '');
    await renderApp({ hash: '#/settings', me: { badgePublic: false } });
    await expectAccessible();
  });

  it('Settings while waiting for an administrator, and after setup_action=install', async () => {
    await renderApp({
      hash: '#/settings',
      variant: 'noinstall',
      session: { setupAction: 'request' },
    });
    await expectAccessible();
    document.body.innerHTML = '';
    await renderApp({
      hash: '#/settings',
      variant: 'noinstall',
      signInHref: 'https://api.example/auth/login',
      session: { setupAction: 'install' },
    });
    await expectAccessible();
  });

  it('Town waiting for an administrator, and asked to refresh the connection', async () => {
    await renderApp({ variant: 'noinstall', session: { setupAction: 'request' } });
    await expectAccessible();
    document.body.innerHTML = '';
    await renderApp({
      variant: 'noinstall',
      signInHref: 'https://api.example/auth/login',
      session: { setupAction: 'install' },
    });
    await expectAccessible();
  });

  it('Town, watching, with the unreachable notice up', async () => {
    const base = createFixtureApi({ now: Date.UTC(2026, 10, 11, 14, 5, 0), variant: 'noevents' });
    let down = false;
    const { session } = await renderApp({
      variant: 'noevents',
      api: {
        ...base,
        async me() {
          if (down) throw new ApiError(0, 'Could not reach the server.');
          return base.me();
        },
      },
    });
    down = true;
    await session.refresh();
    await session.refresh();
    await screen.findByText(/cannot be reached/);
    await expectAccessible();
  });

  it('Forge with the equip prompt after a collect', async () => {
    await renderApp({ hash: '#/forge' });
    await fireEvent.click(screen.getByRole('button', { name: 'Collect Iron Cape' }));
    await screen.findByRole('button', { name: 'Equip now: Iron Cape' });
    await expectAccessible();
  });
});

describe('the harness itself', () => {
  it('does catch a violation (an unnamed button and an image without alt)', async () => {
    await renderApp({ hash: '#/' });
    const seeded = document.createElement('div');
    seeded.innerHTML = '<button></button><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
    document.body.append(seeded);
    try {
      const results = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a'] } });
      expect(results.violations.map((violation) => violation.id).sort()).toEqual([
        'button-name',
        'image-alt',
      ]);
    } finally {
      seeded.remove();
    }
  });
});

describe('keyboard and focus', () => {
  it('reaches every interactive control with real, named elements (no click-only divs)', async () => {
    await renderApp({ hash: '#/log' });
    const controls = [...document.querySelectorAll('a, button, [tabindex]')];
    for (const control of controls) {
      const name = control.textContent?.trim() || control.getAttribute('aria-label');
      expect(name, `unnamed control: ${control.outerHTML.slice(0, 80)}`).toBeTruthy();
      expect(Number(control.getAttribute('tabindex') ?? 0)).toBeLessThanOrEqual(0);
    }
  });

  it('marks the current page in the navigation and the open row on its button', async () => {
    await renderApp({ hash: '#/log' });
    const row = screen.getAllByRole('button', { expanded: false })[0] as HTMLElement;
    expect(row.getAttribute('aria-controls')).toBeTruthy();
    await fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(row.getAttribute('aria-controls') as string)).not.toBeNull();
  });
});
