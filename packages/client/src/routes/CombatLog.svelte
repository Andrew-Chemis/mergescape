<script lang="ts">
  import { apiOrigin, signInUrl } from '../lib/api';
  import Breakdown from '../lib/components/Breakdown.svelte';
  import Frame from '../lib/components/Frame.svelte';
  import Sprite from '../lib/components/Sprite.svelte';
  import Hero from '../lib/components/Hero.svelte';
  import { bareLook } from '../lib/hero';
  import {
    creditedSkills,
    formatDecimal,
    formatGain,
    formatInt,
    monsterLabel,
    relativeTime,
    summarize,
    suppliesText,
    ZERO_REASON_TEXT,
  } from '../lib/format';
  import type { Session } from '../lib/session.svelte';
  import { heroPaletteFor, MONSTER_SPRITE } from '../lib/sprites';
  import type { LogEntry } from '../lib/types';

  interface Props {
    session: Session;
  }

  let { session }: Props = $props();

  /** Where "Sign in again" goes for a row dropped for want of access; null on a build without a backend. */
  const refreshHref = signInUrl(apiOrigin());

  // Which rows are expanded. Several can be open at once.
  let open = $state<Record<string, boolean>>({});

  function toggle(id: string) {
    open[id] = !open[id];
  }

  function formula(entry: LogEntry): string {
    return `${formatInt(entry.points)} × ${formatDecimal(entry.power)} × ${formatDecimal(entry.zone)}`;
  }
</script>

<Frame title="Combat Log">
  {#if session.entries.length === 0}
    <section class="panel" aria-labelledby="empty-heading">
      <h2 id="empty-heading">Nothing logged yet</h2>
      <p>
        Every XP grant becomes one row here, with the Points × Power × Zone math behind it. Merge or
        review a pull request anywhere you have set Mergescape up, and the first row appears within
        seconds.
      </p>
    </section>
  {:else}
    <ul class="log">
      {#each session.entries as entry (entry.id)}
        {@const isOpen = open[entry.id] === true}
        {@const supplies = suppliesText(entry.supplies)}
        {#if entry.skip}
          <!-- An event that earned nothing: one muted line that says why. It has no math to open. -->
          <li class="logrow zero">
            <div class="head">
              <Hero look={bareLook(heroPaletteFor(entry.level))} scale={2} />
              <span class="t">
                {summarize(entry)}
                <small>{relativeTime(entry.at, session.now)}</small>
                <small class="why">
                  {ZERO_REASON_TEXT[entry.skip]}
                  {#if entry.skip === 'no_access' && refreshHref}
                    <a href={refreshHref}>Sign in again to refresh it.</a>
                  {/if}
                </small>
              </span>
              <span class="x num">No XP</span>
            </div>
          </li>
        {:else}
          <li class="logrow" class:open={isOpen}>
            <button
              type="button"
              class="head"
              aria-expanded={isOpen}
              aria-controls="detail-{entry.id}"
              onclick={() => toggle(entry.id)}
            >
              {#if entry.monster}
                <Sprite name={MONSTER_SPRITE[entry.monster]} scale={2} />
              {:else}
                <Hero look={bareLook(heroPaletteFor(entry.level))} scale={2} />
              {/if}
              <span class="t">
                {summarize(entry)}
                <small>{monsterLabel(entry)} &middot; {relativeTime(entry.at, session.now)}</small>
                <small class="num">{formula(entry)}</small>
              </span>
              <span class="x num">
                {formatGain(entry.xp)}
                <small
                  >{creditedSkills(entry)
                    .map((skill) => skill.label)
                    .join(' · ')}</small
                >
              </span>
            </button>
            {#if isOpen}
              <div class="detail" id="detail-{entry.id}">
                <Breakdown {entry} label="Score breakdown for {summarize(entry)}" />
                {#if supplies}
                  <p class="supplies num">{supplies}</p>
                {/if}
              </div>
            {/if}
          </li>
        {/if}
      {/each}
    </ul>

    <div class="more">
      {#if session.nextCursor !== null}
        <button
          type="button"
          class="btn"
          disabled={session.loadingMore}
          onclick={() => void session.loadMore()}
        >
          {session.loadingMore ? 'Loading…' : 'Load older entries'}
        </button>
      {:else}
        <p class="dim">That is everything so far.</p>
      {/if}
      {#if session.loadMoreError}
        <p class="error" role="alert">{session.loadMoreError}</p>
      {/if}
    </div>
  {/if}
</Frame>

<style>
  .log {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 4px;
  }

  .logrow {
    background: var(--row);
    border: 2px solid #000;
    min-width: 0;
  }

  .logrow.open {
    background: var(--row-open);
    border-color: var(--gold);
  }

  .head {
    display: grid;
    grid-template-columns: 36px 1fr auto;
    gap: 10px;
    align-items: center;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .zero {
    background: transparent;
    border-color: var(--wood);
  }

  .zero .head {
    cursor: default;
    color: var(--fg-dim);
  }

  .zero .x {
    color: var(--fg-dim);
    font-weight: 400;
  }

  .zero .why {
    margin-top: 2px;
  }

  .head:hover {
    background: rgba(255, 255, 255, 0.04);
  }

  .t {
    font-size: 13px;
    min-width: 0;
  }

  small {
    display: block;
    color: var(--fg-dim);
    font-size: 11px;
  }

  small.num {
    font-family: var(--mono);
  }

  .x {
    color: var(--xp);
    font-weight: 600;
    text-align: right;
    white-space: nowrap;
  }

  .x small {
    font-weight: 400;
  }

  .detail {
    padding: 4px 10px 10px;
  }

  .supplies {
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--fg-dim);
  }

  .more {
    display: grid;
    justify-items: center;
    gap: 8px;
    padding-top: 4px;
  }

  .error {
    color: var(--mult);
  }
</style>
