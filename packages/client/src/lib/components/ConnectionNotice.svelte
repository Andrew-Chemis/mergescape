<script lang="ts">
  import { apiOrigin, signInUrl } from '../api';

  /**
   * Said on Town and in Settings while `MeResponse.accessStale` is set: work was not counted because the list
   * of installations read at the last sign-in is out of date. Signing in again reads it afresh.
   */
  const refreshHref = signInUrl(apiOrigin());
</script>

<section class="panel notice" aria-labelledby="connection-heading">
  <h2 id="connection-heading">Your connection needs a refresh</h2>
  <p>
    Some of your recent work was not counted, because GitHub has changed which installations you can
    see since you last signed in. Signing in again reads them afresh. Work done from then on counts.
  </p>
  {#if refreshHref}
    <p class="row">
      <a class="btn small primary" href={refreshHref}>Sign in again to refresh</a>
    </p>
  {:else}
    <p class="dim">Sign out and sign in again to refresh it.</p>
  {/if}
</section>

<style>
  .notice {
    border-color: var(--gold);
  }

  p + p {
    margin-top: 8px;
  }
</style>
