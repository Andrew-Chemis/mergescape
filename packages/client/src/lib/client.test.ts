import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import App from '../App.svelte';
import { routeFromHash } from './route.js';
import { sampleTicker } from './sample.js';
import { SPRITES } from './sprite-data.js';
import { spriteSvg, tierForLevel } from './sprites.js';

describe('routeFromHash', () => {
  it.each([
    ['', 'landing'],
    ['#/', 'landing'],
    ['#/privacy', 'privacy'],
    ['#/terms?x=1', 'terms'],
    ['#/nope', 'landing'],
  ])('%s → %s', (hash, route) => expect(routeFromHash(hash)).toBe(route));
});

describe('sprites', () => {
  it('every sprite is 16×16', () => {
    for (const rows of Object.values(SPRITES)) {
      expect(rows).toHaveLength(16);
      for (const row of rows) expect(row).toHaveLength(16);
    }
  });

  it('renders crisp SVG at an integer scale', () => {
    const svg = spriteSvg('goblin', 2.6);
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain('width="48"');
  });

  it('palette-swaps the hero by gear tier', () => {
    expect(spriteSvg('hero', 1, 'rags')).not.toBe(spriteSvg('hero', 1, 'rune'));
    expect(tierForLevel(1)).toBe('rags');
    expect(tierForLevel(10)).toBe('leather');
    expect(tierForLevel(30)).toBe('iron');
    expect(tierForLevel(50)).toBe('mithril');
    expect(tierForLevel(70)).toBe('rune');
    expect(tierForLevel(90)).toBe('dragon');
    expect(tierForLevel(99)).toBe('cape');
  });
});

describe('sample ticker', () => {
  it('is computed from the scorer constants', () => {
    const lines = sampleTicker();
    expect(lines.at(-1)?.kind).toBe('xp');
    expect(lines.find((l) => l.kind === 'zone')?.label).toBe('Zone (level 23)');
  });
});

describe('App', () => {
  it('renders the landing page with the privacy promise', () => {
    render(App);
    expect(screen.getByRole('heading', { level: 1, name: 'Mergescape' })).toBeTruthy();
    expect(screen.getByText(/We never read your code/)).toBeTruthy();
  });

  it('renders the privacy page from its hash', () => {
    window.location.hash = '#/privacy';
    render(App);
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy' })).toBeTruthy();
    expect(screen.getByText(/not signed in to\s+Mergescape is discarded/)).toBeTruthy();
  });
});
