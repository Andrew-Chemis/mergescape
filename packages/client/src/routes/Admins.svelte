<script lang="ts">
  import ContactLine from '../lib/components/ContactLine.svelte';
  import ExtLink from '../lib/components/ExtLink.svelte';
  import Frame from '../lib/components/Frame.svelte';
  import LegalSection from '../lib/components/LegalSection.svelte';
  import { NORMALIZE_URL, REPO_URL, SCHEMA_URL, SECURITY_URL } from '../lib/settings';

  interface Props {
    /** Where the back link goes: Settings for a signed-in player, the start page otherwise. */
    from?: 'settings' | 'landing';
  }

  let { from = 'landing' }: Props = $props();
</script>

<Frame title="For administrators">
  <!-- Keep this page in step with README.md ("What the App can see") and PRIVACY.md. -->
  <LegalSection id="short" title="The short version">
    <p>
      A colleague asked you to approve the Mergescape GitHub App. It is a free, open-source game
      that turns pull request activity into an idle RPG. Here is exactly what it can see and what it
      keeps.
    </p>
    <ul>
      <li>It has two read-only permissions and no write permission of any kind.</li>
      <li>It receives pull request events, and keeps counts, ids and timestamps from them.</li>
      <li>
        It discards titles, descriptions, comment text, file paths, diffs and names on arrival.
      </li>
      <li>You can limit it to chosen repositories, and remove it at any time.</li>
    </ul>
  </LegalSection>

  <LegalSection id="read" title="What the App can read">
    <p>The App asks for exactly two permissions:</p>
    <ul>
      <li>
        <b>Pull requests: Read.</b> It is what lets GitHub send the three pull request events.
      </li>
      <li><b>Metadata: Read.</b> GitHub requires it of every App.</li>
    </ul>
    <p>It subscribes to exactly three events:</p>
    <ul>
      <li><code>pull_request</code>: opened, ready for review, pushed to, closed or merged.</li>
      <li><code>pull_request_review</code>: a review was submitted.</li>
      <li><code>pull_request_review_comment</code>: an inline review comment was created.</li>
    </ul>
    <p>
      GitHub also tells every App when it is installed, removed, suspended or given different
      repositories (<code>installation</code> and <code>installation_repositories</code>). Those
      cannot be switched off.
    </p>
    <p>
      <b>To be honest about the permission:</b> <i>Pull requests: Read</i> is wide. GitHub's deliveries
      for these events carry pull request titles, descriptions and comment text, and a review comment
      carries the lines of code it was left on. The permission would also let an App read the files, diffs
      and commits of pull requests through GitHub's API. Mergescape never requests any of that, and it
      drops whatever arrives with a delivery before anything is scored or stored. A second guard refuses
      to write any field that is not on a short list. Both are public and tested. That is a promise about
      this code, which is why the code is open.
    </p>
  </LegalSection>

  <LegalSection id="cannot" title="What it cannot do">
    <ul>
      <li>
        It cannot write. It cannot comment, merge, push, approve, label, open issues or change a
        setting.
      </li>
      <li>
        It does not ask for Contents, Issues, Discussions or Members. Apart from the pull request
        diffs and commits described above, which it never requests, it cannot read the rest of your
        repository's code, your issues or the list of people in your organization.
      </li>
      <li>
        It does not use the App's own credentials to look at your repositories or pull requests. It
        uses them once an hour, to ask GitHub which event deliveries failed and to have those sent
        again.
      </li>
    </ul>
  </LegalSection>

  <LegalSection id="stored" title="What is stored, and for how long">
    <p>
      Only numbers, ids and times. These belong to people who have signed in to the game, with the
      exceptions named below:
    </p>
    <ul>
      <li>
        <b>A pull request:</b> the repository's numeric id and whether it is private, the pull request
        number, the author's and merger's numeric ids, when it was opened, merged or closed, whether it
        is a draft, lines added and deleted, files changed, commits and counts of review rounds and pushes.
        It is deleted automatically 365 days after the last event on the pull request at the latest, or
        sooner when a player deletes their data.
      </li>
      <li>
        <b>A review:</b> the reviewer's numeric id, the verdict, when, and how many inline comments. Kept
        and deleted with its pull request.
      </li>
      <li>
        <b>The installation:</b> its id, the account id it belongs to, the repository ids it covers and
        whether it is suspended. Kept until the App is removed, then deleted shortly afterwards.
      </li>
      <li>
        <b>The player:</b> their numeric GitHub id and their GitHub login, learned when they sign in,
        and the game state they earn. Kept until they delete it.
      </li>
      <li><b>A delivery's id:</b> so nothing is counted twice. Kept for 7 days.</li>
      <li>
        <b>A fingerprint of each delivery's body</b> (a SHA-256 hash, not the body itself), so that the
        same delivery sent again under a new id is not counted twice. Kept for 7 days.
      </li>
      <li>
        <b>A credit ledger</b> for each delivery: the week, the XP and the Combat Log row that each credited
        player's event earned, so that a retry does not score it twice. Kept for 7 days.
      </li>
      <li>
        <b>A pointer</b> in each player's own data to each pull request they are on (the repository id,
        the pull request number and the reasons already explained to them). It lets a player's deletion
        find the records their id is on. Same 365 days.
      </li>
      <li>
        <b>The game's own record of each scored event</b> (a Combat Log row), including a row with zero
        XP that says why an event earned nothing, such as a draft or a limit: kept for 90 days.
      </li>
    </ul>
    <p>
      Repository names are never stored, private or not. The game keeps the numeric id only. The
      <a href="#/privacy">Privacy</a> page has the full list.
    </p>
  </LegalSection>

  <LegalSection id="discarded" title="What is discarded on arrival">
    <ul>
      <li>
        Pull request titles and descriptions, comment text, file paths, diffs, branch names,
        repository names, logins and links. The code copies a short list of numbers, ids and times
        out of each delivery and drops everything else.
      </li>
      <li>
        Nearly everything about people who have not signed in to the game. Their activity earns
        nobody anything and creates no profile. There are three narrow exceptions, all of them
        numbers and never names. When a signed-in player is on a pull request, its record also keeps
        the numeric id of its author and of whoever merged it, and of each human reviewer with the
        verdict, time and comment count of their review, even if they never signed in; they go with
        the pull request record, 365 days after its last event at the latest. And an installation
        record keeps the numeric id of the account it belongs to, until the App is removed.
      </li>
      <li>Bot accounts earn nothing, and a bot's review is never recorded.</li>
      <li>Webhook payloads are never logged.</li>
    </ul>
    <p>
      The game is single player. Nobody can see another person's character, and there is no team
      view or manager view.
    </p>
  </LegalSection>

  <LegalSection id="limit" title="Limit it to chosen repositories">
    <p>
      On GitHub's install page choose <b>Only select repositories</b> and pick the ones you are happy
      with. You can change the choice later in the App's configuration. Repositories you do not select
      send nothing to Mergescape at all.
    </p>
  </LegalSection>

  <LegalSection id="remove" title="Remove it">
    <p>
      Uninstall the App from your account's or organization's settings on GitHub, under installed
      GitHub Apps. Its events stop counting at once, and the installation record is deleted shortly
      afterwards.
    </p>
    <p>
      What was already stored is not deleted by uninstalling. Each player can delete their own data
      in the game: their id comes off every record we can find, and a record nobody else is on is
      deleted. A few records cannot be found from the player's side, and keep an id until they
      expire: see <a href="#/privacy">Privacy</a>. Every pull request record is deleted
      automatically 365 days after its last event at the latest.
    </p>
    <ContactLine lead="If you need records removed sooner, email" />
  </LegalSection>

  <LegalSection id="check" title="Check it yourself">
    <ul>
      <li>
        The code that discards titles and comments:
        <ExtLink href={NORMALIZE_URL}>normalize.ts</ExtLink>.
      </li>
      <li>
        The list of fields the database will accept:
        <ExtLink href={SCHEMA_URL}>schema.ts</ExtLink>.
      </li>
      <li>The whole project: <ExtLink href={REPO_URL}>the repository</ExtLink> (MIT licence).</li>
      <li>
        Security reports, and how to make one privately:
        <ExtLink href={SECURITY_URL}>SECURITY.md</ExtLink>.
      </li>
      <li>
        Everything we keep about players, in plain words: the <a href="#/privacy">Privacy</a> page.
      </li>
    </ul>
  </LegalSection>

  <p class="foot dim">
    See also <a href="#/help">Help</a> and the <a href="#/terms">Terms</a>.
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
