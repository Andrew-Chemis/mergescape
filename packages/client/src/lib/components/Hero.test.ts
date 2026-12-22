/** The one hero component: drawn at a whole-pixel scale, named when it is not decoration. */
import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { bareLook } from '../hero';
import Hero from './Hero.svelte';

const full = {
  ...bareLook('iron'),
  cape: '#3a78d8',
  weapon: 'weapon-iron',
  trinket: 'trinket-iron',
  pet: 'owl',
  vocation: 'Smith',
};

describe('Hero', () => {
  it('is hidden from assistive technology without a label', () => {
    const { container } = render(Hero, { look: bareLook('rags') });
    const svg = container.querySelector('svg') as SVGElement;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('role')).toBeNull();
  });

  it('says what is worn when it has a label', () => {
    const { getByRole } = render(Hero, { look: full, label: 'Your character: Iron Blade' });
    expect(getByRole('img', { name: 'Your character: Iron Blade' })).toBeTruthy();
  });

  it('draws at a whole-pixel scale, wider with a pet, and with closed eyes asleep', () => {
    const bare = render(Hero, { look: bareLook('iron'), scale: 3.4 }).container.querySelector(
      'svg',
    )!;
    expect(bare.getAttribute('width')).toBe('48');
    expect(bare.getAttribute('viewBox')).toBe('0 0 16 16');
    expect(bare.getAttribute('shape-rendering')).toBe('crispEdges');
    const petted = render(Hero, { look: full, scale: 5 }).container.querySelector('svg')!;
    expect(petted.getAttribute('width')).toBe('120');
    expect(petted.getAttribute('height')).toBe('80');
    const awake = render(Hero, { look: full }).container.innerHTML;
    const asleep = render(Hero, { look: full, asleep: true }).container.innerHTML;
    expect(asleep).not.toBe(awake);
  });
});
