# MergeScape gap analysis

Graded on 2026-12-22 against `main` at 3bc8cec and the live site.

## State since the grading

The rest of this page is the grading as it stood earlier that day. By the end of
2026-12-22 PRs 19 to 27 had merged and deployed, and all eight Harmful findings were
closed. The [launch tracker](../mergescape-launch/tasks.md) has the state of each item.

Still open:

- **Manual:** confirm the alert e-mail, set the App's Setup URL, set up the contact
  mailbox, and turn on private vulnerability reporting (F-53).
- **Build:** import of a downloaded file (F-67), an automated run through a real merge
  and review (part of F-61), and the concurrency cap (F-59).
- **After real play:** new content and a balance review (F-35, F-68).

## How it was graded

`press-release.md` describes launch day. `feature-list.md` was derived from that
release by a reader who had not seen the code. Each feature was then graded by
opening the code, and the Harmful and top-ranked verdicts were checked twice. No
test was run, and nothing was tried with a real GitHub event, because the GitHub App
does not exist yet.

- **Good:** present, reachable, and does what the feature says.
- **Weak:** present but short of it.
- **Missing:** not there.
- **Harmful:** a player sees something today that contradicts the release.
- **Effort:** S is under a day, M a few days, L a week or more.

## Tally

| Tier | Good | Weak | Missing | Total |
| --- | --- | --- | --- | --- |
| Launch-critical | 19 | 23 | 6 | 48 |
| Launch | 7 | 7 | 2 | 16 |
| Post-launch | 1 | 1 | 2 | 4 |
| Total | 27 | 31 | 10 | 68 |

The game itself is mostly built: the weekly run, expeditions, Feats and the shop all
grade Good, and scoring has one fix waiting to merge. The gaps are around it:
connecting to GitHub, telling the player what is happening, telling the operator when
it breaks, and legal and privacy pages a stranger could rely on.

## Harmful: wrong for players today

- **Deletion keeps more than it says (F-41).** `deleteUser` (`db.ts:1293`) keeps
  every pull request record that has another person on it, with the player's
  numeric id, permanently. It also misses the player's own records once their log
  rows expire after 90 days. Settings and Privacy describe part of this, under a
  button labelled "Delete everything".
- **The download is not everything (F-40).** The file covers the player's own
  partition only (`db.ts:1277`). Settings and Privacy say "everything we hold".
- **Privacy describes something that doesn't exist (F-48).** It says private
  repository names are "fetched from GitHub live" (`Privacy.svelte:69`). The access
  token is discarded at sign-in and nothing fetches names.
- **The Terms page shows a placeholder (F-49).** "[Governing law and venue: to be
  filled in by the maintainer before public launch.]" (`Terms.svelte:141`).
- **Connected players are told they are not (F-42).** Installs are read only at
  sign-in. A player added to an organization's install later sees "The App is not
  installed anywhere yet", and their work is dropped (`ingest.ts:183`). "Check
  again" re-reads the same stale list. Signing out and in fixes it, and nothing
  says so.
- **A missed week costs a streak (F-19).** The bonus grows to 500 points and falls
  back to 50 after one missed week (`runs.ts:150`). The design rules out streak
  punishment.
- **A rubber stamp earns full pay (F-15).** An instant approval with no comments
  earns the same 40 points as a careful one, and the Hot Potato Charm adds Power for
  approving small pull requests within two hours (`charms.ts:108`).
- **Targets do not ease after a week off (F-21).** After a week of exactly zero XP
  the limit that would lower targets is skipped (`run.ts:74`). The gameplay changes
  A approved on 2026-12-22 replace this calculation, so check this case there.

## Launch-critical gaps, ranked

Rejection risk comes first, then broken promises, then effort.

| Rank | IDs | Feature | Verdict | Effort | Why it ranks here |
| --- | --- | --- | --- | --- | --- |
| 1 | F-02, F-45, F-03 | Register the GitHub App | Weak | S | Nobody can sign in or play until A does this |
| 2 | F-61 | Prove it with a real merge and review | Missing | M | Every Good verdict on scoring is untested on the live site |
| 3 | F-09 | Score every event in a burst | Weak | S | One review with 10 inline comments can lose some of its score. Merge the scan's fix |
| 4 | F-41, F-40, F-48 | True deletion, download and privacy wording | Weak | M | Legal exposure from the first stranger who signs in |
| 5 | F-58 | Alerts when it breaks | Missing | M | A would learn of a failure by noticing nothing happened |
| 6 | F-57 | Recover missed events | Missing | M | An outage loses work for good, and the release says it doesn't |
| 7 | F-42 | Correct connection status, and refresh without signing in again | Weak | M | A player with a working setup is told it is broken |
| 8 | F-06 | Free Charm on the first event | Weak | S | Promised by the release and the game design, never built |
| 9 | F-19, F-15, F-21 | Streak, rubber stamps, targets after a week off | Weak | S | Rules that contradict the game's own principles |
| 10 | F-37 | Badge ready to paste | Missing | S | The badge works and players can't find it |
| 11 | F-54, F-55 | Help page and private contact | Missing, Weak | M | The only contact is an unlinked public issue |
| 12 | F-50 | Page for an administrator | Missing | M | Company repositories need an administrator to agree |
| 13 | F-56 | Notice when the game is unreachable during play | Weak | S | Players see old data with no warning |
| 14 | F-14 | Pay for reviewing | Weak | M | An approval pays about a fifth of an approved merge |
| 15 | F-10 | Fights appear within seconds | Weak | S | It can take about 35 seconds |
| 16 | F-04, F-52, F-62, F-65 | Install prompt placement, badge default, phone check, source link | Weak | S | Small, each touching a promise |
| 17 | F-24, F-30 | Boss rules on time, gear drawn on the character | Weak | S, M | The first is in the approved gameplay changes. The second can be reworded |

Good and launch-critical: F-01, F-11, F-12, F-13, F-17, F-18, F-20, F-22, F-23, F-26, F-27, F-28, F-31, F-36, F-38, F-43, F-46, F-47, F-51.

## What to work on next

**Wave 1: A can play, and it is safe to leave running.** Ranks 1 to 3 and 5 to 9, plus
backups (F-60, S). Rank 1 comes first and needs A. Point-in-time recovery costs a
few cents a month at this size (estimate).

**Wave 2: a stranger can use it.** Ranks 4 and 10 to 13, the source link and badge
default from 16, the Terms placeholder (F-49), private security reports (F-53),
the waiting-for-approval state (F-08), and the landing page saying it is free
(F-07). Do this wave before sharing the address with anyone.

**Wave 3: it plays better.** Ranks 14 and 15, the rest of 16, reasons for zero scores
(F-16), a summary of last week (F-25), an equip prompt in the Forge (F-29), the
watching message (F-05), and more visible differences between characters (F-34).

**After launch.** New content (F-35), import (F-67), and a balance review once there
is real play (F-68).

### From the codebase scan

The scan of 2026-12-22 ran the code, which this grading did not. Its findings are
reported here as it gave them.

| Finding | State |
| --- | --- |
| Webhooks arriving together fail on the profile lock: 4 of 10 lost, 22 of 30 (F-09) | Fixed in [PR 19](https://github.com/Andrew-Chemis/mergescape/pull/19), not merged |
| The inline comment and Ink limits leak in those bursts (F-15) | Fixed in [PR 19](https://github.com/Andrew-Chemis/mergescape/pull/19), not merged |
| The free Raid pack offers an upgraded Pledge in 367 of 1,000 seeds (F-23) | Fixed in [PR 19](https://github.com/Andrew-Chemis/mergescape/pull/19), not merged |
| `ingest` is capped at 10 at a time, so a larger burst is expected to be throttled and lost (F-57, F-59) | Open, untested on AWS |
| If a review is handled before its inline comments, Charms and Pledges that count comments miss them (F-15) | Open, GitHub's order unconfirmed |
| Two reviews by one person handled at the same instant can both pass the limit (F-15) | Open, unlikely |
| At 5 write units, two 31-webhook review bursts within a couple of minutes could be throttled and lost (F-57, F-59) | Open, an estimate, untested on AWS |

The cap of 10 is already live: today's deploy ran with it on and found nothing to
change. AWS only accepts a cap that leaves 100 unreserved, so the account's quota is
probably well above 10. Raising the cap, as the scan suggests, and resending failed deliveries (rank 6) both
address the fourth finding, and the resend also covers the last one. Do the resend first, because it also covers outages.

### Cheaper to change the release than the code

- "Within seconds": say "within half a minute".
- "See it on your character": say gear changes the character's colors and cape.
- "It pays nothing for rubber-stamping": no code can tell a careful silent approval
  from a careless one. Say a review with comments earns more, and make Hot Potato
  require one comment.
- "Delete everything it holds about you": say that a pull request record shared with a
  teammate stays, holding only an account number.

### Questions carried from the intent

- **A only, or public on day one?** Wave 1 is enough for A. The site is already
  reachable by anyone, so finish wave 2 before giving out the address.
- **Which privacy law?** Wave 2 assumes visitors from the EU and UK. A lawyer has not
  reviewed any of this.

### Repository upkeep

- Close PR 4. It is an older version of what is now on `main`.
- All eight open Dependabot pull requests fail CI. They were opened before `main`
  was repaired in PR 9, so rebasing may fix most of them (not tested).
- `SPEC.md` says it matches `design.md` and no longer does. Tasks 5, 11 and 12 quote
  counts the code has passed.

## Manual operator actions

1. Register the GitHub App and store its secrets.
2. Install it on two or three repositories, then merge and review something.
3. Choose the governing law for the Terms.
4. Choose a contact address or form that isn't a public issue.
5. Turn on private vulnerability reporting in the repository settings.
6. Get the Privacy and Terms pages reviewed before sharing the site widely.
7. Play for a week and record what felt wrong. This is task 10 of the main spec.

## Full verdicts

| ID | Feature | Tier | Verdict | Effort | Gap |
| --- | --- | --- | --- | --- | --- |
| F-01 | Public website at a stable address | Launch-critical | Good |  |  |
| F-02 | GitHub sign-in | Launch-critical | Weak | S | Sign-in is built and deployed, but the live sign-in link returns `server_error`, and no public GitHub App exists at the expected address |
| F-03 | App install with repository choice | Launch-critical | Weak | S | GitHub's own repository picker works. The App settings send nobody back to the game after installing (`docs/github-app-manifest.json`) |
| F-04 | One next step in Town | Launch-critical | Weak | S | The install panel sits below three others (`Town.svelte:130`), so it is easy to miss on a phone |
| F-05 | Watching state after install | Launch | Weak | S | The sleeping character says "Merge something", and never says it is watching or that a review also wakes it (`Town.svelte:84`) |
| F-06 | First-event sequence | Launch-critical | Weak | S | The first kill and first expedition work (`ingest.ts:589`). The free Charm is not granted anywhere |
| F-07 | Signed-out landing page | Launch | Weak | S | The landing page never says the game is free or open source (`Landing.svelte`) |
| F-08 | Waiting-for-approval state | Launch | Missing | M | No waiting-for-approval state. Approval links the administrator, not the player who asked (`ingest.ts:751`) |
| F-09 | Scoring of merges and reviews | Launch-critical | Weak | S | Scoring works, but events arriving together fail on a lock and are lost: 4 of 10 in the scan's simulation. A fix is written, not merged |
| F-10 | Live update on the open page | Launch-critical | Weak | S | The page checks every 30 seconds (`session.svelte.ts:96`), so a fight can take about 35 seconds to appear |
| F-11 | Catch-up on return | Launch-critical | Good |  |  |
| F-12 | Full sum for every XP number | Launch-critical | Good |  |  |
| F-13 | Size bonus that levels off | Launch-critical | Good |  |  |
| F-14 | Fair pay for collaboration | Launch-critical | Weak | M | Approval pays 2.4 times a lone merge. An approving review is 40 points, against 183 for an approved 100-line merge (`constants.ts`, `score.ts:200`) |
| F-15 | Limits on low-value activity | Launch-critical | Weak | S | Harmful: an instant approval with no comments earns full pay, and Hot Potato adds Power for speed (`charms.ts:108`) |
| F-16 | Explained zero or reduced scores | Launch | Weak | M | Reduced scores are explained. An event that scores zero writes no row, so the player never learns why (`ingest.ts:348`) |
| F-17 | Each event scored once | Launch-critical | Good |  |  |
| F-18 | Start from the join date | Launch-critical | Good |  |  |
| F-19 | No penalties or decay | Launch-critical | Weak | S | Harmful: a missed week resets the weekly streak, cutting its bonus from up to 500 points to 50 (`runs.ts:150`) |
| F-20 | Three-act week | Launch-critical | Good |  |  |
| F-21 | Personal targets | Launch-critical | Weak | S | Harmful: after a week of zero XP the 2x cap switches off, so targets barely move (`run.ts:74`). The approved gameplay changes rework targets |
| F-22 | First-week targets | Launch-critical | Good |  |  |
| F-23 | Gold and act shop | Launch-critical | Good |  |  |
| F-24 | Moguls with rule changes | Launch-critical | Weak | S | Four of six Mogul rules apply only Friday to Sunday, often after the Boss is beaten. The approved gameplay changes fix this |
| F-25 | Clear week boundary | Launch | Weak | M | Days left are shown. There is no summary of last week |
| F-26 | Supplies from work | Launch-critical | Good |  |  |
| F-27 | Expeditions | Launch-critical | Good |  |  |
| F-28 | Loot that waits | Launch-critical | Good |  |  |
| F-29 | Forge and gear | Launch-critical | Weak | S | Crafting works from recipe to equip. Nothing on the Forge page says a finished piece still has to be equipped |
| F-30 | Gear drawn on the character | Launch-critical | Weak | M | Gear recolors one fixed character and adds a cape (`depth.ts:314`). Weapons, trinkets and pets are never drawn on it |
| F-31 | Feats, including hidden ones | Launch-critical | Good |  |  |
| F-32 | Something to set in motion each visit | Launch | Good |  |  |
| F-33 | Two-minute visit | Launch | Good |  | A loot Charm pack can be stuck until the next act clear when Charm slots are full, because selling shows only while the shop is open (`Shop.svelte:242`) |
| F-34 | Build variety | Launch | Weak | M | Builds differ in text and icons. The character itself differs only by color and cape |
| F-35 | More content after the first month | Post-launch | Missing | L | No new content is planned as tasks. The gameplay review found little new to choose after about week 8 |
| F-36 | Profile badge | Launch-critical | Good |  |  |
| F-37 | Badge ready to paste | Launch-critical | Missing | S | Settings has the switch, with no badge address, preview or copy button (`Settings.svelte:200`) |
| F-38 | Badge switch | Launch-critical | Good |  |  |
| F-39 | Choice of Feats on the badge | Post-launch | Good |  |  |
| F-40 | Data download | Launch-critical | Weak | S | Harmful: Settings and Privacy say the file holds everything. It leaves out pull request records that carry the player's id (`db.ts:1277`) |
| F-41 | Account deletion | Launch-critical | Weak | M | Harmful: pull request records with another person on them survive for good, as do sole-owner records older than 90 days (`db.ts:1293`) |
| F-42 | Connected repositories and diagnosis | Launch-critical | Weak | M | Harmful: someone added to an organization's install after signing in is told the App is not installed, and earns nothing until they sign in again (`ingest.ts:183`, `Settings.svelte:180`) |
| F-43 | Uninstall and access changes | Launch-critical | Good |  |  |
| F-44 | Sign-out and session expiry | Launch | Good |  |  |
| F-45 | Two read-only permissions | Launch-critical | Weak | S | The settings file asks for exactly two read permissions. The App itself is not registered under the expected name |
| F-46 | Text discarded on arrival | Launch-critical | Good |  |  |
| F-47 | Consent before analytics | Launch-critical | Good |  |  |
| F-48 | Privacy notice | Launch-critical | Weak | S | Harmful: says private repository names are fetched live, which nothing does (`Privacy.svelte:69`). It also names no responsible person, legal basis, transfer basis or right to complain |
| F-49 | Terms of use | Launch | Weak | S | Harmful: the live page shows "[Governing law and venue: to be filled in by the maintainer]" (`Terms.svelte:141`) |
| F-50 | Page for an administrator | Launch-critical | Missing | M | Searched the client for administrator, admin and org owner: nothing |
| F-51 | Verified GitHub events | Launch-critical | Good |  |  |
| F-52 | Private player data | Launch-critical | Weak | S | Player data is private. The badge is on by default, so anyone who knows a login can look up a level (`db.ts:377`) |
| F-53 | Security contact | Launch | Weak | S | `SECURITY.md` sends reports to GitHub's private reporting, which is switched off |
| F-54 | Help page | Launch-critical | Missing | M | No help route in `router.ts` |
| F-55 | A way to reach a person | Launch-critical | Weak | S | The only contact is a public issue or the maintainer's profile, with no link to either |
| F-56 | Notice when the game is unreachable | Launch-critical | Weak | S | A failed first load is explained. Failures during play are silent (`session.svelte.ts`, `#quiet`) |
| F-57 | Recovery of missed events | Launch-critical | Missing | M | GitHub does not resend failed deliveries, and no code asks it to. The scan's lost bursts make this matter in ordinary use |
| F-58 | Failure alerts for the operator | Launch-critical | Missing | M | No alarm on errors, throttling or a failed Monday rollover. Only budget emails exist (`mergescape-stack.ts:304`) |
| F-59 | Cost limits and cost alerts | Launch | Good |  | The concurrency cap is on in the live stack, which may itself drop bursts (see the scan table). PR 15 makes it the default |
| F-60 | Backup and restore | Launch | Missing | S | No backup or point-in-time recovery (`mergescape-stack.ts:79`) |
| F-61 | Launch check with real events | Launch-critical | Missing | M | No end-to-end or post-deploy test, and no real event has been scored yet |
| F-62 | Current desktop and phone browsers | Launch-critical | Weak | S | Built for phone width, never checked in a real phone-sized browser |
| F-63 | Accessible play | Launch | Good |  |  |
| F-64 | Checked game content | Launch | Good |  |  |
| F-65 | Open source and scoring rules | Launch-critical | Weak | S | The license and scorer are public. The site links to neither |
| F-66 | Guide to running a copy | Launch | Good |  |  |
| F-67 | Import of a downloaded file | Post-launch | Missing | M | No import |
| F-68 | Balance review from real play | Post-launch | Weak | M | A scoring proposal form exists. There is no real play to learn from yet |
