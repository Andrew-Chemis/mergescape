/** Small helpers for the Settings screen: the file name of an export and the player's timezone. */
import { utcDay, weekStartUtc } from '@mergescape/shared';

/** `mergescape-octo-dev-2026-11-11.json`; the login is already safe for a file name on GitHub. */
export function exportFileName(login: string, at: Date): string {
  const safe = login.replace(/[^A-Za-z0-9._-]/g, '_');
  return `mergescape-${safe}-${utcDay(at.getTime())}.json`;
}

export interface TimezoneInfo {
  /** IANA name such as `Europe/London`, or `your local time` when the browser will not say. */
  name: string;
  /** `UTC+01:00`. */
  offset: string;
  /** When Monday 00:00 UTC lands for this player, e.g. `Sun 4:00 PM`. */
  mondayLocal: string;
}

/** `UTC+05:30` for a `Date.getTimezoneOffset()` value (minutes behind UTC, so -330). */
export function formatOffset(offsetMinutes: number): string {
  const ahead = -offsetMinutes;
  const sign = ahead < 0 ? '-' : '+';
  const abs = Math.abs(ahead);
  const hours = String(Math.floor(abs / 60)).padStart(2, '0');
  const minutes = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hours}:${minutes}`;
}

/** The player's timezone, for the line that explains the game runs on UTC. */
export function timezoneInfo(now: Date = new Date()): TimezoneInfo {
  let name = 'your local time';
  try {
    name = Intl.DateTimeFormat().resolvedOptions().timeZone || name;
  } catch {
    // Keep the generic name.
  }
  // This week's Monday 00:00 UTC, shown in the player's own zone (so daylight saving is the current one).
  const monday = new Date(weekStartUtc(now.getTime()));
  const mondayLocal = monday.toLocaleString('en-US', {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  return { name, offset: formatOffset(now.getTimezoneOffset()), mondayLocal };
}

/**
 * The address people can write to, shown on Help, For administrators, Privacy, Terms and Settings. It is
 * one constant so that changing it is one edit; set it to `undefined` to hide every mention of it.
 */
export const CONTACT_EMAIL: string | undefined = 'mergescape@andrewchemis.dev';

/** Where the code, the scorer, the constants and the issue tracker live. All public. */
export const REPO_URL = 'https://github.com/Andrew-Chemis/mergescape';
export const SCORER_URL = `${REPO_URL}/blob/main/packages/shared/src/score.ts`;
export const CONSTANTS_URL = `${REPO_URL}/blob/main/packages/shared/src/constants.ts`;
export const NORMALIZE_URL = `${REPO_URL}/blob/main/packages/shared/src/normalize.ts`;
export const SCHEMA_URL = `${REPO_URL}/blob/main/packages/backend/src/schema.ts`;
export const SECURITY_URL = `${REPO_URL}/blob/main/SECURITY.md`;
export const ISSUES_URL = `${REPO_URL}/issues/new/choose`;

/**
 * The Markdown a player pastes into a README: the badge image, linking back to this site. The login is
 * lowercased, as the badge address is. Null when this build has no badge origin to point at.
 */
export function badgeMarkdown(
  login: string,
  badgeOrigin: string | null,
  siteAddress: string,
): string | null {
  const image = badgeUrl(login, badgeOrigin);
  return image === null ? null : `[![Mergescape](${image})](${siteAddress})`;
}

/** `<badge origin>/badge/<login>.svg`, or null without a badge origin. */
export function badgeUrl(login: string, badgeOrigin: string | null): string | null {
  return badgeOrigin === null
    ? null
    : `${badgeOrigin}/badge/${encodeURIComponent(login.toLowerCase())}.svg`;
}

/** This site's own address without the route, the query or a trailing `index.html`. */
export function siteAddress(
  location: Pick<Location, 'origin' | 'pathname'> = window.location,
): string {
  return `${location.origin}${location.pathname.replace(/index\.html$/, '')}`;
}
