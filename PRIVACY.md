# Privacy

_Last updated: 22 December 2026_

Mergescape is a free, open-source, single-player browser game run by an individual, the maintainer. This page says what the service stores about you, why, where, for how long, and what you can do about it. It is written to be read, not skimmed past. The client shows a shorter version of the same page at `#/privacy`, and the two are kept in step.

## In plain words

- We never read your code. Titles, comment text and diffs can arrive with GitHub's notifications; we drop them before anything is saved.
- We store counts and timestamps only.
- You can export or delete everything in one click.
- The App can't write to GitHub.
- Activity from people who haven't signed in is discarded. The one trace is their numeric id on a pull request that a player is on.
- Mergescape is a game, not a performance-review tool. There is no manager view.

## Who is responsible

Mergescape is run by one individual, Andrew Chemis, Washington State, United States, who decides what is stored and why. This page calls them the maintainer. There is no postal address. The client's Privacy page names the same person from one shared constant (`RESPONSIBLE_PERSON`), and a test checks that the two say the same.

## What is collected

Only numbers, ids and times. This is the complete list.

### About you

- Your **numeric GitHub id** and your **GitHub login**, learned once when you sign in. Nothing else from your GitHub profile: no name, no email address, no avatar.
- The **installation ids** of the Mergescape GitHub App installations you can see on GitHub, refreshed each time you sign in.
- The **game state** you earn: experience and level, the four skills, gold, Renown, Vocation, Charms, Pledges and Vouchers, the Bestiary (kill counts and first-seen times per monster), your weekly runs, supplies, expeditions, gear and Feats, and the counters that the scoring rules need (such as your weekly streak).
- Your **badge setting**: whether the public README badge may show you (off until you turn it on; see "The README badge").
- **A note about your connection** (`access_stale`): set when an event of yours was dropped because the installation was not in your list, and cleared the next time you sign in.
- **A summary of last week** (`last_week`): XP, acts cleared, the Boss and whether you beat it, merges and reviews, written when the week closes and replaced the next week.

### Pull requests

For a pull request that involves a signed-in player, exactly these fields (Requirement 3.1):

`installation_id`, `repo_id`, `repo_private`, `pr_number`, `author_id`, `opened_at`, `merged_at` or `closed_at`, `merged`, `merged_by_id`, `additions`, `deletions`, `changed_files`, `commits`, `review_round_count`, `sync_count`, `draft`, `base_ref_is_default`, and, for housekeeping, `ttl` (when the record is removed automatically) and `ref_ids` (the ids of the players who have a pointer to it).

`author_id` and `merged_by_id` are the numeric ids of whoever opened and merged the pull request, **even if that person has never signed in**, when a signed-in player is on the pull request (as author, merger or reviewer).

For each such pull request, each player it involves also gets a **pointer** in their own data: the repository id and pull request number (`repo_id`, `pr_number`), the reasons already explained in the Combat Log (`noted`) and `ttl`. Deleting your data uses the pointers to find the records your id is on.

### Reviews

For a review on such a pull request, exactly these fields (Requirement 3.2):

`pr_key`, `reviewer_id`, `reviewer_is_bot`, `state` (approved, changes requested or commented), `submitted_at`, `inline_comment_count`, and three lists of webhook delivery ids: `counted` (the inline comments counted), `counted_decisions` (the approvals and change requests that scored a place) and `counted_comments` (the same for comment-only reviews), and `ttl`.

The lists hold ids only. They keep the per-pull-request scoring limits exact and stop a repeated delivery from being counted twice.

### Combat Log

For each event that earned you something, one row: when it happened, what kind of event it was, the repository id and pull request number, the points, Power, Zone and level used, the XP and supplies you got, which monster it was in the game, the review state, the lines added and deleted, and the lines of the score breakdown. These lines are produced by the scorer from the numbers above. They contain no text from GitHub.

An event that earned you **nothing** leaves one row too, with zero XP and a reason: the pull request was a draft, you reached a limit, it was your own pull request, or the game could not see that you have access to the repository, so it did not count it. There is at most one such row for each reason on each pull request. The row is shown muted, and it counts toward nothing.

For a pull request in a private repository the Combat Log shows "PR #n in a private repo". No repository name is stored or fetched, public or private.

### Plumbing

- **Installations:** the installation id, the account id it belongs to (a number, which can be a person who has never signed in), the repository ids it covers, and whether it is suspended.
- **Webhook delivery ids**, so that a repeated delivery is not counted twice, kept for 7 days.
- **A fingerprint of each webhook body**: a SHA-256 hash, not the body, so that the same delivery sent again under a new id is not counted twice. Kept for 7 days.
- **A credit ledger** for each delivery: the week, the XP and the Combat Log row that each credited player's event earned, so that a retry does not score it twice. Kept for 7 days.
- **A one-time sign-in nonce**, so that the sign-in flow cannot be replayed.
- **Anonymous counters** such as how many deliveries were scored, dropped or repeated. They have no person attached.
- **Server logs** that record error names only, never a webhook payload, and refer to people by numeric id.

## What is never collected

- Code, diffs, file paths, pull request titles or descriptions, and the text of any comment. GitHub's notifications can carry some of these (a review comment carries the lines of code it was left on), so our code keeps a short list of allowed numbers and drops the rest before anything is saved. A runtime check and a test fail if anything else is ever written. The App's permission to read pull requests would also let it fetch a pull request's files, diffs and commits from GitHub; Mergescape never asks for them.
- Your GitHub access token. Signing in uses it once to learn who you are, then discards it, so there is nothing stored that could be used to reach your account.
- Your email address, your real name or your avatar.
- The names of repositories, private or public. Only a repository's numeric id and whether it is private are stored. The game never asks GitHub for a repository name.
- Payment details. There is nothing to buy, and no payment of any kind.
- Your location, your IP address (beyond the ordinary short-lived records that GitHub and AWS keep for any web request, see "Third parties"), or any fingerprint of your device.

## Why we collect it

To credit the right person, work out the score and show you the Combat Log, run your weekly run, and draw the README badge. That is all. We do not sell data, share it for advertising or use it to profile anyone.

## Our legal reasons

Where the law asks for a reason to process personal data, ours are these.

- **Performing the service you asked for.** When you sign in you ask for a game that follows your pull requests. Storing your game state, scoring your events and showing your Combat Log and badge is that service.
- **Legitimate interest.** First, the numeric ids of people who have not signed in (the author, the merger and each reviewer of a pull request that a player is on, and the account an installation belongs to): some rules need to know that a review or a merge happened. It is a number and not a name, it is removed after 365 days, and it affects the reviewer little. Second, security and running the service: error logs, anonymous counters and the checks that stop a repeated delivery or sign-in.
- If you object to either, say so through the contact options below, and the record can be removed.

## Where it lives

- **AWS**, in the US East (N. Virginia, `us-east-1`) region by default. The game state, events and pull request records are in a DynamoDB table, the code runs on AWS Lambda, secrets are in AWS Systems Manager Parameter Store, and the badge is served through Amazon CloudFront.

## Where it is processed

Your data is processed in the United States, on Amazon Web Services. If you live elsewhere, that is a transfer out of your country. It relies on the standard data processing terms Amazon Web Services offers its customers. Mergescape does not claim any certification or approval of its own for transfers.

- **GitHub Pages** serves the web page itself. It holds no personal data.
- **Your browser** holds a few small items in local storage (see "Cookies and local storage").

## How long we keep it

| What                                                             | How long                                                                                                                         |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Raw events (Combat Log rows, including rows that explain a zero) | 90 days, then deleted automatically                                                                                              |
| Your profile and weekly run state ("aggregates")                 | Until you delete them                                                                                                            |
| Pull request records, their reviews and your pointers to them    | 365 days after the last event on the pull request, then deleted automatically; or sooner, when you delete everything (see below) |
| Installation records                                             | Until the App is uninstalled, then removed shortly afterwards                                                                    |
| Webhook delivery ids, body fingerprints and the credit ledger    | 7 days; delivery ids noted on a pull request record stay as long as that record does                                             |
| Sign-in nonces                                                   | 10 minutes                                                                                                                       |
| Sign-in sessions                                                 | 7 days, then you sign in again                                                                                                   |
| Server logs                                                      | 14 days, errors only                                                                                                             |
| The public badge                                                 | Up to 6 hours in caches after a change                                                                                           |

Automatic deletion is done by the database's expiry feature, which can run some hours or a couple of days after the time shown.

## People who haven't signed in

If the App is installed on a shared repository, GitHub tells the service about everyone's pull requests. **Activity from people who haven't signed in is discarded**: it earns nobody anything, it creates no profile and no Combat Log row, and nothing is kept about it except an anonymous count that something was dropped.

There are narrow exceptions, because some rules (the party bonus, solo-kill halving and the Riposte) need to know that a review or a merge happened. They are all numbers, never names:

- When a signed-in player is the author, the merger or a reviewer of a pull request, the shared record of that pull request also keeps the **numeric id of its author and of whoever merged it**, even if they have never signed in.
- It also notes each **human** review on it: the reviewer's numeric id, the verdict, the time and the number of inline comments, even if that reviewer has never signed in. Reviews by bots are never recorded.
- An installation record keeps the **numeric id of the account** it belongs to, until the App is removed.

The ids on a pull request record are deleted together with it, 365 days after the last event on the pull request at the latest.

If you sign in later and delete your data, your id is taken off every record we can find through your pointers and your Combat Log. A record from before you first signed in, with nothing of yours pointing at it, can keep your id until it expires, 365 days after its last event at the latest. The same goes for an event that was being processed at the very moment you deleted: it can leave your id, and a small note of the pull request it was on, until then.

## Your rights and controls

- **Export.** **Settings** has an **Export JSON** button that downloads everything we hold under your player as one JSON file: your own data, and the pull request records your id is on, with the shared facts, your own reviews and comment counts, and "someone else" in place of anyone else's id.
- **Delete.** **Settings** has **Delete everything**: it removes your character and your id from every record we can find (see "People who haven't signed in" for what cannot be found). A record nobody else is on is deleted. One that others are on keeps its facts for them, with your id replaced by a neutral value that matches nobody, and your reviews and comment records removed. It cannot be undone, and your next sign-in starts again at level 1.
- **Complain.** You have the right to complain to a data protection authority, for example the one where you live or work. Please tell us first if you can, so we can put it right.
- **Uninstall.** Removing the App on GitHub stops its events counting at once. Delete your data as well if you want the records gone.
- **Sign out and clear this device.** Settings has **Sign out**, and the Cookies page has **Clear local data**.
- **Other rights.** Depending on where you live you may have further rights, such as to access, correct or object. Export and Delete cover most of them directly. For anything else, open an issue (see "Contact").

## Third parties

- **GitHub** is where you sign in, where the webhooks come from, and where the page is hosted (GitHub Pages). GitHub's own privacy statement applies to what it does.
- **Amazon Web Services** hosts the service, as described above. AWS and CloudFront keep ordinary request records (such as IP addresses) for operating the network. We do not use them to identify anyone.
- **Google Fonts** supplies the three typefaces the page uses. Your browser fetches them directly from Google, so Google sees your IP address and browser details when it does. Nothing else is loaded from anywhere else.
- **No analytics today.** There are no ads, no analytics and no trackers in Mergescape, and nothing is sent to an analytics provider.

## Cookies and local storage

Mergescape sets **no tracking cookies**; the only cookie is a strictly necessary one the server sets for ten minutes while you sign in. It keeps four small items in your browser's local storage on this device: your sign-in token, the week for which the Mogul reveal last played, the last week's summary you dismissed, and your choices (analytics and sound). While you wait for an administrator to approve the App, one more short note (the word `request` and the numeric ids of the installations you could see) lives in session storage until you close the tab. The exact list, how to clear them, and what GitHub's own cookies do while you sign in are on the Cookies page (`#/cookies` in the client, and [COOKIES.md](COOKIES.md)).

## Future analytics

_Stated on 9 November 2026._ Nothing described in this section exists yet.

The maintainer intends to add first-party, privacy-respecting analytics later, using a package called **noren**. If that happens:

- it will be **opt-in**: off by default, and nothing is measured until you switch it on;
- it will be **documented here first**: this page, with a new "Last updated" date, will say what is measured, why, where it goes and for how long, before any analytics code is released;
- it will be **controllable from the Cookies page** (`#/cookies`), where you can switch it off again at any time, and your choice is kept on your device under `mergescape.consent`;
- it will be **first-party only**: no ad networks, no third-party analytics providers and no cross-site tracking.

Until this section is replaced by a description of a real feature, there is no analytics.

## Not a performance tool

Mergescape is a game you play for yourself. Nobody else can see your character, there is no team dashboard and no manager view, and none is planned. Please do not use it to judge anyone's work. See the [Terms](TERMS.md).

## The README badge

If you put the Mergescape badge in a README, it is a **public image**: anyone who knows your GitHub login can request it and see your level, Vocation and Renown, the small icons of the (up to three) Feats you chose to pin, and the Old Coin if you found it. Your GitHub login is in the picture's title, which a screen reader announces. It shows nothing else.

**It is off until you turn it on.** The switch "Show my badge publicly" in Settings is off until you turn it on. Off, the address shows the neutral "unranked" badge that a login nobody has used gets, so it does not even show that you play. Turn it on and it shows what is described above; turn it off again and it goes back. The neutral badge is cached for 5 minutes by Mergescape's own servers, but places that have already loaded a picture, such as GitHub's own image cache, can keep it for up to 6 hours, so after you turn the badge on an older copy can show for up to 6 hours. The choice is stored with your profile as `badge_public`, and the public badge reads it together with the fields above. After you delete your data the badge also shows the neutral "unranked" badge.

## Contact

Open an issue in the repository, email [mergescape@andrewchemis.dev](mailto:mergescape@andrewchemis.dev), or reach the maintainer through the contact options on their GitHub profile (`Andrew-Chemis`). Please do not put personal data in a public issue. For a security problem, follow [SECURITY.md](SECURITY.md).

## Changes

When this page changes, the "Last updated" date at the top changes with it, the change is in the history of this file, and for a material change the maintainer will also post a notice in the repository. The client's Privacy page is kept in step with this file.
