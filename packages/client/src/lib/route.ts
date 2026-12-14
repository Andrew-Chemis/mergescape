export type Route = 'landing' | 'privacy' | 'terms';

/** Hash routes keep GitHub Pages happy: every path serves index.html. */
export function routeFromHash(hash: string): Route {
  const path = hash.replace(/^#\/?/, '').split(/[?#]/)[0];
  if (path === 'privacy') return 'privacy';
  if (path === 'terms') return 'terms';
  return 'landing';
}
