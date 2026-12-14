<script lang="ts">
  import { routeFromHash, type Route } from './lib/route.js';
  import Landing from './pages/Landing.svelte';
  import Privacy from './pages/Privacy.svelte';
  import Terms from './pages/Terms.svelte';

  let route: Route = $state(routeFromHash(window.location.hash));

  $effect(() => {
    const onHash = () => {
      route = routeFromHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });
</script>

<a class="skip" href="#main">Skip to content</a>
<header class="top wrap">
  <a class="brand" href="#/">Mergescape</a>
  <nav aria-label="Site">
    <a href="#/privacy">Privacy</a>
    <a href="#/terms">Terms</a>
    <a href="https://github.com/Andrew-Chemis/mergescape">Source</a>
  </nav>
</header>
<main id="main" class="wrap">
  {#if route === 'privacy'}
    <Privacy />
  {:else if route === 'terms'}
    <Terms />
  {:else}
    <Landing />
  {/if}
</main>
<footer class="wrap foot">
  <p>
    Mergescape is open source (MIT). Bosses are parody archetypes, not real people. Not a
    performance-review tool.
  </p>
</footer>
