import { mount } from 'svelte';
import './lib/theme.css';
import App from './App.svelte';
import { apiOrigin, clearToken, consumeSignInHash, signInUrl } from './lib/api';
import { resolveBoot } from './lib/boot';
import type { Boot } from './lib/boot';
import { describeSignInProblem } from './lib/errors';
import { Session } from './lib/session.svelte';
import { consumeSetupAction, forgetSetupAction, rememberedInstallations } from './lib/setup';
import { armSound } from './lib/sound';

const target = document.getElementById('app');
if (!target) {
  throw new Error('Mount point #app not found');
}

// Coming back from GitHub sign-in the api puts the session token (or the reason there is none) in the URL
// fragment; store the token or keep the reason for Landing, and clear the fragment before the router reads it.
const handOff = consumeSignInHash();

// Coming back from GitHub's install page the address carries `?setup_action=install` or `=request` (and the
// installation id). Read the action, remember a request for this tab, and clear both from the address.
const setupAction = consumeSetupAction();
const knownInstallations = rememberedInstallations();

// Sound is opt-in and needs a gesture: listen for the first touch of the page. Nothing audio is created
// here, and nothing at all while the player has not turned sound on in Settings.
armSound();

const origin = apiOrigin();

function start(target: HTMLElement, boot: Boot, signInNotice: string | undefined): void {
  const session = new Session(boot.api, {
    pollMs: boot.pollMs,
    onUnauthorized: clearToken,
    setupAction,
    knownInstallations,
  });

  mount(App, {
    target,
    props: {
      session,
      signInHref: signInUrl(origin),
      ...(signInNotice !== undefined ? { signInNotice } : {}),
      ...(boot.mode === 'live'
        ? {
            onSignOut: () => {
              clearToken();
              forgetSetupAction();
              window.location.reload();
            },
          }
        : {}),
    },
  });
}

// Not a top-level await: the fixture chunk imports from this one, so this one must finish evaluating for that
// chunk to run.
void resolveBoot(window.location.search, origin).then(
  (boot) => {
    start(target, boot, handOff.problem ? describeSignInProblem(handOff.problem) : undefined);
  },
  // Only the demo data is loaded on the way, so that is what did not arrive: say so on Landing.
  () => {
    start(
      target,
      { mode: 'signed-out', api: null, pollMs: 0 },
      'The demo data did not load. Reload the page to try again.',
    );
  },
);
