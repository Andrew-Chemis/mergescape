<script lang="ts">
  import { utcDay } from '@mergescape/shared';
  import { TOKEN_KEY } from '../lib/api';
  import Frame from '../lib/components/Frame.svelte';
  import LegalSection from '../lib/components/LegalSection.svelte';
  import Switch from '../lib/components/Switch.svelte';
  import { clearLocalData, consent, CONSENT_KEY, pageControls } from '../lib/consent';
  import { LAST_WEEK_KEY } from '../lib/lastweek';
  import { LEGAL_UPDATED } from '../lib/promises';
  import { REVEAL_KEY } from '../lib/reveal';
  import { forgetSetupAction, SETUP_KEY } from '../lib/setup';

  interface Props {
    /** Where the back link goes: Settings for a signed-in player, the start page otherwise. */
    from?: 'settings' | 'landing';
  }

  let { from = 'landing' }: Props = $props();

  /** Everything this app keeps in the browser: four in local storage, one in session storage. COOKIES.md lists the same five. */
  const STORED = [
    {
      key: TOKEN_KEY,
      what: 'Your sign-in token: a signed session token that names your numeric GitHub id and expires after 7 days.',
      why: "It keeps you signed in. It is sent only to Mergescape's own server, in a request header.",
      removed:
        'Sign out, Clear local data, or automatically when the server turns it down (for example when it has expired).',
    },
    {
      key: REVEAL_KEY,
      what: 'The number of the week for which the Mogul reveal last played, for example 2026-46.',
      why: 'So that reloading the page does not replay the reveal.',
      removed: 'Clear local data.',
    },
    {
      key: LAST_WEEK_KEY,
      what: 'The number of the last week whose summary you dismissed on Town, for example 2026-W46.',
      why: 'So that the summary does not come back when you reload the page. The next week has its own.',
      removed: 'Clear local data.',
    },
    {
      key: CONSENT_KEY,
      what: 'Your choices: analytics on or off and when you changed it, and whether sound is on.',
      why: 'To remember what you chose. It is written only when you use a switch: the analytics switch below, or the sound switch in Settings.',
      removed: 'Clear local data.',
    },
    {
      key: SETUP_KEY,
      what: 'Session storage, not local storage: the word "request" and the numeric ids of the App installations you could see when you came back from GitHub, kept only while you wait for an administrator to approve the App.',
      why: 'So that reloading the page, or signing in, still says you are waiting, and can tell an installation that is new from one you already had.',
      removed:
        'Closing the tab, Sign out, Clear local data, or automatically once the App is installed and you can see it.',
    },
  ] as const;

  // --- Analytics choice ---------------------------------------------------------------------------
  let saveFailed = $state(false);

  function chooseAnalytics(event: Event & { currentTarget: HTMLInputElement }) {
    saveFailed = !consent.setAnalytics(event.currentTarget.checked);
  }

  const changedOn = $derived.by(() => {
    const stamp = $consent.updatedAt;
    const at = stamp === null ? Number.NaN : new Date(stamp).getTime();
    return Number.isNaN(at) ? null : utcDay(at);
  });

  const choiceText = $derived(
    changedOn === null
      ? 'You have not made a choice, so analytics are off.'
      : `Your choice is analytics ${$consent.analytics ? 'on' : 'off'}, set on ${changedOn}.`,
  );

  // --- Clear local data ---------------------------------------------------------------------------
  let cleared = $state<string | null>(null);

  function clearData() {
    const removed = clearLocalData();
    forgetSetupAction();
    consent.reset();
    saveFailed = false;
    cleared =
      removed.length === 0
        ? 'Nothing was stored on this device. Reloading the page.'
        : `Removed ${removed.length} ${removed.length === 1 ? 'item' : 'items'} from this device. Reloading the page.`;
    pageControls.reload();
  }
</script>

<Frame title="Cookies">
  <LegalSection id="plain" title="In plain words">
    <ul>
      <li><b>Mergescape sets no tracking cookies.</b></li>
      <li>
        It keeps four small items in your browser's local storage on this device. While you wait for
        an administrator to approve the App it also keeps one short note in session storage, which
        goes when you close the tab. Nothing else.
      </li>
      <li>
        While you sign in, the game's server sets one strictly necessary cookie on its own address
        for at most ten minutes, to tie the sign-in that comes back from GitHub to the browser that
        started it. It holds a random token and nothing about you, and it is cleared when the
        sign-in finishes.
      </li>
      <li>There are no analytics today. Nothing about your visit is measured.</li>
    </ul>
  </LegalSection>

  <LegalSection id="stored" title="What is stored on this device">
    <p>
      Local storage is a small store that only this site can read. Unlike cookies, its contents are
      not sent along with every request. These are exactly the keys Mergescape uses: the first four
      in local storage, the last in session storage.
    </p>
    <ul class="keys">
      {#each STORED as item (item.key)}
        <li>
          <b><code>{item.key}</code></b>
          <span>{item.what}</span>
          <span class="dim"><b>Why:</b> {item.why}</span>
          <span class="dim"><b>Removed by:</b> {item.removed}</span>
        </li>
      {/each}
    </ul>
    <p class="dim">
      All five are needed for the game to work or record a choice you made, so there is no cookie
      banner. Nothing else is written to local storage, session storage, IndexedDB or cookies by
      this page; the only cookie is the ten-minute sign-in one above, set by the server.
    </p>
  </LegalSection>

  <LegalSection id="clear" title="Clear local data">
    <ul>
      <li>
        <b>Settings, then Sign out</b> removes the sign-in token and the waiting note and reloads the
        page. It leaves the other three local items alone.
      </li>
      <li>
        <b>The button below</b> removes every item whose key starts with <code>mergescape.</code>,
        including the token, and reloads the page. You are signed out afterwards.
      </li>
      <li>Your browser's own settings for site data will also clear them.</li>
    </ul>
    <p class="dim">
      This changes only this browser. Your character and your records on the server stay as they
      were. To delete those, use <b>Delete everything</b> in <a href="#/settings">Settings</a>.
    </p>
    <p class="row">
      <button type="button" class="btn" onclick={clearData}>Clear local data</button>
    </p>
    <div aria-live="polite">
      {#if cleared}
        <p class="ok">{cleared}</p>
      {/if}
    </div>
  </LegalSection>

  <LegalSection id="github" title="GitHub's own cookies">
    <p>
      When you sign in, your browser goes to github.com, and GitHub sets its own cookies there under
      its own privacy statement. Mergescape cannot see, read or control them. You manage them in
      your browser's settings, and your GitHub account settings show which Apps you have authorised,
      including this one.
    </p>
  </LegalSection>

  <LegalSection id="analytics" title="Analytics choice">
    <p>
      <b>Analytics are not yet enabled.</b> Mergescape does not measure anything about your visit
      today, whatever this switch says. The maintainer intends to add first-party,
      privacy-respecting analytics later. When that happens it will be opt-in, so it will be off
      unless you switch it on, and the
      <a href="#/privacy">Privacy</a> page will describe it first.
    </p>
    <p class="dim">
      The switch is already here so that your choice is in place before any analytics exists. It is
      off by default. Changing it saves your choice on this device and does nothing else yet,
      because nothing reads it.
    </p>
    <div class="choice">
      <Switch
        id="analytics-switch"
        checked={$consent.analytics}
        label="Allow first-party analytics"
        describedBy="analytics-status"
        onchange={chooseAnalytics}
      />
      <div id="analytics-status" aria-live="polite">
        <p class="dim">{choiceText}</p>
        {#if saveFailed}
          <p class="error">
            This browser would not let Mergescape save your choice, so it only lasts until you leave
            this page.
          </p>
        {/if}
      </div>
    </div>
  </LegalSection>

  <LegalSection id="sound" title="The sound choice">
    <p>
      Mergescape can play a few short chimes for the big moments: a level-up, a Feat unlocking, a
      Mogul arriving, loot, a purchase, an act clear and the character coming home.
      <b>Sound is off by default.</b> Only you switch it on, with the sound switch in
      <a href="#/settings">Settings</a>, and it stays off even if your device asks for reduced
      motion until you do.
    </p>
    <p class="dim">
      The chimes are made in your browser as it plays them: there are no audio files and nothing is
      downloaded or sent anywhere. Your choice is saved on this device in
      <code>mergescape.consent</code>. Browsers only start sound after you have clicked, tapped or
      pressed a key on the page, so nothing plays before that, and with sound off the page does not
      even create an audio object. Clear local data resets it to off.
    </p>
  </LegalSection>

  <p class="foot dim">
    Last updated {LEGAL_UPDATED}. See also the <a href="#/privacy">Privacy</a> page.
    {#if from === 'settings'}
      <a class="back" href="#/settings">Back to Settings</a>
    {:else}
      <a class="back" href="#/welcome">Back to the start</a>
    {/if}
  </p>
</Frame>

<style>
  :global(.panel) ul + p,
  :global(.panel) p + .row,
  :global(.panel) p + .choice,
  :global(.panel) .row + div {
    margin-top: 8px;
  }

  :global(.panel) ul.keys {
    list-style: none;
    padding-left: 0;
    margin-top: 8px;
    gap: 8px;
  }

  .keys li {
    display: grid;
    gap: 2px;
    padding: 8px 10px;
    border: 2px solid #000;
    background: var(--row);
    font-size: 13.5px;
  }

  code {
    font-family: var(--mono);
    font-size: 0.92em;
    color: var(--gold);
  }

  .choice {
    display: grid;
    gap: 6px;
  }

  .foot {
    margin: 0;
    font-size: 13px;
  }

  .foot .back {
    margin-left: 8px;
  }
</style>
