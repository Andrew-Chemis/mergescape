/**
 * Content-Security-Policy for the built client (Requirement 12.6):
 *
 *   default-src 'self'; connect-src {api-origin}; img-src 'self' data: {badge-origin};
 *   font-src https://fonts.gstatic.com; style-src 'self' https://fonts.googleapis.com
 *
 * `connect-src` is the api origin from `VITE_API_ORIGIN` at build time (only `'self'` without one).
 * `img-src` gains exactly one origin, `VITE_BADGE_ORIGIN`, so Settings can show a live preview of the
 * player's README badge; without it the policy has no remote image source at all.
 * The policy goes into a `<meta>` tag, so it is injected into the built `index.html` only: the dev
 * server needs inline styles and a websocket that this policy would block.
 */
import type { Plugin } from 'vite';

/** The origin of an http(s) URL; throws on garbage, because a bad origin should fail the build. */
function originOf(name: string, raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${name} must be an http(s) URL, got "${raw}"`);
  }
  return url.origin;
}

/** The CSP string for a given api origin and badge origin (any URL; only its origin is used). */
export function buildCsp(apiOrigin: string | undefined, badgeOrigin?: string): string {
  const api = apiOrigin?.trim();
  const badge = badgeOrigin?.trim();
  return [
    "default-src 'self'",
    `connect-src ${api ? originOf('VITE_API_ORIGIN', api) : "'self'"}`,
    `img-src 'self' data:${badge ? ` ${originOf('VITE_BADGE_ORIGIN', badge)}` : ''}`,
    'font-src https://fonts.gstatic.com',
    "style-src 'self' https://fonts.googleapis.com",
  ].join('; ');
}

export function cspPlugin(apiOrigin: string | undefined, badgeOrigin?: string): Plugin {
  const policy = buildCsp(apiOrigin, badgeOrigin);
  return {
    name: 'mergescape-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;
        // Right after the charset declaration, before anything that loads a resource.
        return /<meta charset[^>]*>/i.test(html)
          ? html.replace(/(<meta charset[^>]*>)/i, `$1\n    ${meta}`)
          : html.replace('<head>', `<head>\n    ${meta}`);
      },
    },
  };
}
