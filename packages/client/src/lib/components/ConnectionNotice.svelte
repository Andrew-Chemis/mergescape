<script lang="ts">
  import { apiOrigin, signInUrl } from '../api';

  /**
   * Said on Town and in Settings while `MeResponse.accessStale` is set: work was not counted because the
   * game could not see the player's access to its repository. GitHub lists only the installations a player has
   * been given access to, and the game reads that list when they sign in, so signing in again helps only when
   * they have access now. It must not claim that anything changed on GitHub.
   */
  const refreshHref = signInUrl(apiOrigin());
</script>

<section class="panel notice" aria-labelledby="connection-heading">
  <h2 id="connection-heading">Some of your work was not counted</h2>
  <p>
    The game could not see that you have access to a repository where you did some recent work. It
    reads that from GitHub when you sign in, and GitHub lists only the installations you have been
    given access to.
  </p>
  <p>
    If you have access now, signing in again fixes it, and work from then on counts. If you do not,
    for example because you only contributed to a public repository, the game cannot count that
    repository for you.
  </p>
  {#if refreshHref}
    <p class="row">
      <a class="btn small primary" href={refreshHref}>Sign in again</a>
    </p>
  {:else}
    <p class="dim">Sign out and sign in again to read the list afresh.</p>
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
