<script lang="ts">
  import Sprite from '../lib/Sprite.svelte';
  import { sampleTicker } from '../lib/sample.js';

  const ticker = sampleTicker();
  const signInReady = false;
</script>

<section class="hero" aria-labelledby="title">
  <Sprite name="hero" scale={8} tier="rune" label="Your adventurer" />
  <div class="pitch">
    <p class="eyebrow">An idle RPG powered by your real code review work</p>
    <h1 id="title">Mergescape</h1>
    <p class="lede">
      The only way to gain XP is to open, review and merge real pull requests. Merge something at
      work and your adventurer walks into the Dungeon of Main and fights a Merge Goblin.
    </p>
    {#if signInReady}
      <a class="btn" href="/auth/login">Sign in with GitHub</a>
    {:else}
      <p class="soon">
        <span class="btn disabled" aria-disabled="true">Sign in with GitHub</span>
        <span>Opening soon. <a href="https://github.com/Andrew-Chemis/mergescape">Watch the repo</a> to hear first.</span>
      </p>
    {/if}
  </div>
</section>

<section aria-labelledby="how">
  <h2 id="how">How it works</h2>
  <ol class="steps">
    <li class="panel">
      <h3>1. Sign in</h3>
      <p>With GitHub. We keep your numeric user id and login, nothing else.</p>
    </li>
    <li class="panel">
      <h3>2. Install</h3>
      <p>Add the read-only App to the repos you want counted. You pick every repo.</p>
    </li>
    <li class="panel">
      <h3>3. Merge</h3>
      <p>Work as usual. Merges, reviews and comments arrive in seconds and turn into XP.</p>
    </li>
  </ol>
</section>

<section class="split" aria-labelledby="math">
  <div>
    <h2 id="math">Every number explained</h2>
    <p>
      XP is <strong>Points × Power × Zone</strong>. Points come from the event, Power from the
      Charms you collect, and Zone from your level, scaled the way Diablo II scales monsters. Levels
      1 to 99 follow Diablo II's exact experience table.
    </p>
    <div class="monsters" aria-label="Some of the monsters">
      <Sprite name="goblin" scale={4} label="Merge Goblin" />
      <Sprite name="imp" scale={4} label="Nitpick Imp" />
      <Sprite name="wraith" scale={4} label="Flaky Test Wraith" />
      <Sprite name="hydra" scale={4} label="Rebase Hydra" />
      <Sprite name="dragon" scale={4} label="Release Dragon" />
    </div>
  </div>
  <figure class="panel parch">
    <figcaption>Merged PR (+318 / −97, approved by a teammate)</figcaption>
    <dl class="score">
      {#each ticker as line (line.label)}
        <div class={`l ${line.kind}`}>
          <dt>{line.label}</dt>
          <dd class="num">{line.value}</dd>
        </div>
      {/each}
    </dl>
  </figure>
</section>

<section class="panel promise" aria-labelledby="promise">
  <h2 id="promise">The promise</h2>
  <p>
    We never read your code. We store counts and timestamps. You can export or delete everything in
    one click. The App can't write to GitHub.
  </p>
  <p><a href="#/privacy">Read the privacy page</a></p>
</section>
