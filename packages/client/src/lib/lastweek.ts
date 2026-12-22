/**
 * The summary of last week on Town (`MeResponse.lastWeek`) stays until the player dismisses it. The week
 * they dismissed is remembered in localStorage so a reload does not bring the panel back; it comes back for
 * the next week's summary, which names another week. Every storage access is guarded: private windows and
 * blocked site data throw, and then the panel simply shows each time the page loads.
 */

export const LAST_WEEK_KEY = 'mergescape.lastWeekSeen';

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** The week key of the summary the player last dismissed, or null. */
export function dismissedLastWeek(
  store: Pick<Storage, 'getItem'> | undefined = storage(),
): string | null {
  try {
    return store?.getItem(LAST_WEEK_KEY) ?? null;
  } catch {
    return null;
  }
}

/** Remember that the summary of this week was dismissed. Returns false when storage refused. */
export function dismissLastWeek(
  weekKey: string,
  store: Pick<Storage, 'setItem'> | undefined = storage(),
): boolean {
  try {
    store?.setItem(LAST_WEEK_KEY, weekKey);
    return store !== undefined;
  } catch {
    return false;
  }
}
