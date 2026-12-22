<script lang="ts">
  import { formatInt } from '../format';
  import { dismissedLastWeek, dismissLastWeek } from '../lastweek';
  import { mogulName } from '../names';
  import type { LastWeekSummary } from '../types';

  interface Props {
    summary: LastWeekSummary;
  }

  let { summary }: Props = $props();

  /** The week dismissed on this device when the panel opened, and the one just dismissed. */
  let dismissed = $state(dismissedLastWeek());
  const shown = $derived(dismissed !== summary.weekKey);
  const quiet = $derived(summary.xp === 0 && summary.merges === 0 && summary.reviews === 0);
  const acts = $derived(summary.actsCleared === 1 ? '1 act' : `${summary.actsCleared} acts`);

  function dismiss() {
    dismissLastWeek(summary.weekKey);
    dismissed = summary.weekKey;
  }
</script>

{#if shown}
  <section class="panel parch" aria-labelledby="last-week-heading">
    <h2 id="last-week-heading">Last week</h2>
    {#if quiet}
      <p>
        Last week was quiet, and that is fine. A new week starts fresh, and your character will be
        here when you have something to ship.
      </p>
    {:else}
      <p>
        You earned <b class="num">{formatInt(summary.xp)}</b> XP and cleared {acts} of 3.
        {mogulName(summary.mogul)}
        {summary.bossBeaten ? 'fell to you.' : 'got away this time.'}
      </p>
      <p class="dim">
        {summary.merges === 1 ? '1 pull request merged' : `${summary.merges} pull requests merged`}
        and {summary.reviews === 1 ? '1 review' : `${summary.reviews} reviews`}.
      </p>
    {/if}
    <p class="row">
      <button type="button" class="btn small" onclick={dismiss}>Got it</button>
    </p>
  </section>
{/if}

<style>
  p + p {
    margin-top: 6px;
  }
</style>
