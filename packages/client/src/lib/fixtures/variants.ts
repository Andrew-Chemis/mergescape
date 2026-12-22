/**
 * The names of the fixture variants (what each shows is in ./state.ts). They live apart from the fixture data
 * so that reading `?fixture=` does not pull that data into the entry chunk.
 */
export type FixtureVariant = 'active' | 'monday' | 'noevents' | 'noinstall' | 'day0';

export const FIXTURE_VARIANTS: readonly FixtureVariant[] = [
  'active',
  'monday',
  'noevents',
  'noinstall',
  'day0',
];
