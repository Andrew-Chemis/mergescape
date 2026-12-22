<script lang="ts">
  import { CAPS } from '@mergescape/shared';
  import ContactLine from '../lib/components/ContactLine.svelte';
  import ExtLink from '../lib/components/ExtLink.svelte';
  import Frame from '../lib/components/Frame.svelte';
  import LegalSection from '../lib/components/LegalSection.svelte';
  import { DEFAULT_POLL_MS } from '../lib/session.svelte';
  import { CONSTANTS_URL, ISSUES_URL, REPO_URL, SCORER_URL, SECURITY_URL } from '../lib/settings';

  interface Props {
    /** Where the back link goes: Settings for a signed-in player, the start page otherwise. */
    from?: 'settings' | 'landing';
  }

  let { from = 'landing' }: Props = $props();

  const pollSeconds = DEFAULT_POLL_MS / 1000;
</script>

<Frame title="Help">
  <!-- Every claim here is checked against the code or design.md; scoring numbers are left to the scorer. -->
  <LegalSection id="xp" title="What earns XP, and what never does">
    <p>
      Your character grows only from real work on GitHub that the App is told about. Merging your
      own pull requests and reviewing other people's are the two main earners. Opening a pull
      request, leaving inline review comments, the first scored event of each UTC day and a weekly
      streak add smaller amounts.
    </p>
    <p>Things that never earn XP:</p>
    <ul>
      <li>Closing a pull request without merging it. It earns nothing and costs nothing.</li>
      <li>Reviewing or commenting on your own pull request.</li>
      <li>
        Anything done by a bot account. A bot's pull request that you merge counts as your merge.
      </li>
      <li>Work in a repository the App is not installed on.</li>
      <li>
        Work that happened before you signed in. Mergescape does not read history, so earlier work
        is never counted.
      </li>
    </ul>
    <p>
      Some work is capped so that volume cannot be farmed: only the first {CAPS.opensPerDay} opens a day
      earn points, and each reviewer's reviews and inline comments on one pull request stop paying after
      a few. Every scored event shows its full working in the Combat Log.
    </p>
    <p>
      The rules are public and meant to be argued with: read the
      <ExtLink href={SCORER_URL}>scorer</ExtLink> and its
      <ExtLink href={CONSTANTS_URL}>constants</ExtLink> on GitHub.
    </p>
  </LegalSection>

  <LegalSection id="delay" title="How long an event takes to show">
    <p>
      GitHub usually sends the App an event within seconds. This page asks the server for news every {pollSeconds}
      seconds while it is open and visible, and again as soon as you come back to the tab. So a merge
      usually shows up within about a minute. If it does not, see the next answer.
    </p>
  </LegalSection>

  <LegalSection id="missing" title="My work is not showing up">
    <p>
      Work that was seen but earned nothing still leaves a muted row in the Combat Log with one
      sentence of reason: a draft, a limit reached, your own pull request, or a connection that
      needs a refresh. Look there first. If there is no row at all, check these in order:
    </p>
    <ul>
      <li>
        <b>The App is not installed on that repository.</b> Settings lists where it is installed. Add
        it from the install link there.
      </li>
      <li>
        <b>The repository was not selected.</b> If you chose "only select repositories" when you installed
        it, add this one on GitHub, under the App's configuration.
      </li>
      <li>
        <b>You signed in after the work happened.</b> Only work that happens after the App is installed
        and you are signed in counts. Nothing is counted back in time.
      </li>
      <li>
        <b>You joined an organization's installation later.</b> Mergescape reads where the App is
        installed when you sign in. Use <b>Refresh from GitHub</b> in Settings, or sign out and sign in
        again, and the new repositories are picked up. Town says so itself when it sees work that was
        dropped for this reason.
      </li>
      <li>
        <b>An administrator has not approved it yet.</b> If you asked for approval, nothing is
        installed until they say yes. The <a href="#/admins">page for administrators</a> is written to
        send them.
      </li>
      <li>
        <b>It was done by a bot, or it is a closed pull request that was not merged.</b> Neither earns
        XP.
      </li>
      <li><b>A cap was reached.</b> See the first answer.</li>
    </ul>
  </LegalSection>

  <LegalSection id="terms" title="The weekly run, Charms, Pledges, the Forge and Expeditions">
    <ul>
      <li>
        <b>The weekly run.</b> Each week, from Monday 00:00 UTC, you face three acts: Scout, Raid and
        Boss. Each has an XP target based on your own recent weeks. Clearing an act pays gold and opens
        the shop. Missing one costs nothing.
      </li>
      <li>
        <b>Charms.</b> Collectable passives you buy with gold or win. A few can be held at once, and each
        adds Power to certain kinds of work.
      </li>
      <li>
        <b>Pledges.</b> Weekly contracts you play from a hand of cards. Meet the contract and you get
        the bonus. Miss it and nothing happens.
      </li>
      <li>
        <b>Expeditions.</b> Send your character out for a few hours or a few days. It comes back with
        loot, and the shortest trip is always free. Scoring never pauses while it is away.
      </li>
      <li>
        <b>The Forge.</b> Three stations turn the supplies your work drops into gear, over real time.
        A finished piece waits for you. Collect it, then equip it, and it is drawn on your character.
      </li>
    </ul>
  </LegalSection>

  <LegalSection id="badge" title="Putting the badge in a README">
    <p>
      Settings has a README badge section with a preview and a snippet you can copy into your
      README. The badge is off until you turn it on, and while it is off it reads "unranked", like a
      login that has never played. Turned on, it shows your level, Vocation and Renown, the Feats
      you pinned and the Old Coin if you found it, and your GitHub login in the picture's title.
      Pictures are kept in caches, so a change can take up to 6 hours to show.
    </p>
  </LegalSection>

  <LegalSection id="data" title="Export and delete">
    <p>
      Settings has <b>Export JSON</b> and <b>Delete everything</b>. Export downloads your own data
      and the pull request records your id is on (anyone else's id shows as "someone else"). Delete
      removes your character and your id from every record we can find, and cannot be undone. The
      <a href="#/privacy">Privacy</a> page says which records those are and what can be left.
    </p>
  </LegalSection>

  <LegalSection id="bug" title="Report a bug">
    <p>
      Open an issue on <ExtLink href={ISSUES_URL}>GitHub</ExtLink>. Issues there are public, so
      leave out tokens, private repository names, code and personal details. A report about security
      should not be public: follow the private route in
      <ExtLink href={SECURITY_URL}>SECURITY.md</ExtLink>.
    </p>
    <ContactLine lead="For anything that should not be public, email" />
  </LegalSection>

  <p class="foot dim">
    Mergescape is free and open source:
    <ExtLink href={REPO_URL}>read the code</ExtLink>. See also the
    <a href="#/admins">page for administrators</a>, the <a href="#/privacy">Privacy</a> page and the
    <a href="#/terms">Terms</a>.
    {#if from === 'settings'}
      <a class="back" href="#/settings">Back to Settings</a>
    {:else}
      <a class="back" href="#/welcome">Back to the start</a>
    {/if}
  </p>
</Frame>

<style>
  .foot {
    margin: 0;
    font-size: 13px;
  }

  .foot .back {
    margin-left: 8px;
  }
</style>
