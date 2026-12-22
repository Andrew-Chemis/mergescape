/**
 * The plain-words privacy promise (design.md section 10) with the five statements Requirement 13.3
 * requires: no code is read, counts and timestamps only, export and delete are available, activity from
 * people who have not signed in is discarded, and the game is not a performance-review tool. Landing and
 * the Privacy page show these same sentences, so they cannot drift apart.
 */
export const PROMISES: readonly string[] = [
  "We never read your code. Titles, comment text and diffs can arrive with GitHub's notifications; we drop them before anything is saved.",
  'We store counts and timestamps only.',
  'You can export or delete everything in one click.',
  "The App can't write to GitHub.",
  "Activity from people who haven't signed in is discarded. The one trace is their numeric id on a pull request that a player is on.",
  'Mergescape is a game, not a performance-review tool. There is no manager view.',
];

/** When the Privacy, Terms and Cookies text last changed. */
export const LEGAL_UPDATED = '22 December 2026';

/**
 * Who is responsible for the service and for the data in it: an individual, named here once. The Privacy
 * page shows this text and PRIVACY.md repeats it word for word (Legal.test.ts checks), so a change here
 * is a change to both. There is no postal address.
 */
export const RESPONSIBLE_PERSON = 'Andrew Chemis, Washington State, United States';
