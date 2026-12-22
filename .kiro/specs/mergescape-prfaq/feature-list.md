# MergeScape feature list

This list was derived only from the customer-facing sections of `press-release.md`
(the release and the Customer FAQ) and the Constraints in `intent.md`. No code,
spec or issue was read, and the Internal FAQ's status table did not affect which
features appear or how they rank. Features the release needs but does not name are
marked "implied". **Launch-critical** means that GitHub, a privacy regulator or a
cautious administrator would reject the product without it, or a release promise
breaks. **Launch** means promised or strongly expected on launch day.
**Post-launch** means worth building after the first release.

XP means experience points.

## Sign-in and onboarding

| ID | Feature | What the user gets | Tier | Source |
| --- | --- | --- | --- | --- |
| F-01 | Public website at a stable address | A working, secure site at an address that can be shared | Launch-critical | "Available today at the MergeScape website" |
| F-02 | GitHub sign-in | An account from an existing GitHub login, with no invite | Launch-critical | "to anyone with a GitHub account" |
| F-03 | App install with repository choice | Only the repositories they pick are connected | Launch-critical | "Install the MergeScape GitHub App on the repositories you choose" |
| F-04 | One next step in Town | A new player sees that installing the App comes next | Launch-critical | "tells you the one thing to do next" |
| F-05 | Watching state after install | Confirmation that the game is listening, and what will wake the character | Launch | "says it is watching and what will wake your character" |
| F-06 | First-event sequence | The first merge or review gives a kill, a free Charm and a first expedition | Launch-critical | "The first one you land starts everything" |
| F-07 | Signed-out landing page | A visitor learns what the game does, costs and reads before signing in | Launch | implied: strangers need an explanation before granting access |
| F-08 | Waiting-for-approval state | A player whose organization must approve the install sees that it is pending | Launch | implied: administrator approval can delay the first event |

## Scoring and the Combat Log

| ID | Feature | What the user gets | Tier | Source |
| --- | --- | --- | --- | --- |
| F-09 | Scoring of merges and reviews | Each merged pull request or submitted review becomes a fight and XP | Launch-critical | "your character fights the matching monster" |
| F-10 | Live update on the open page | The fight appears within seconds, without a reload | Launch-critical | "within seconds, while the page is open" |
| F-11 | Catch-up on return | Work done while the tab was closed is credited and shown | Launch-critical | "waiting when you return" |
| F-12 | Full sum for every XP number | Any Combat Log line opens to show points, Power and Zone | Launch-critical | "you see the whole sum" |
| F-13 | Size bonus that levels off | A huge change earns little more than a solid ordinary one | Launch-critical | "A size bonus levels off" |
| F-14 | Fair pay for collaboration | Approved merges beat lone merges, and reviews pay close to authoring | Launch-critical | "Reviewing pays close to authoring" |
| F-15 | Limits on low-value activity | Daily and per-review limits apply, and rubber stamps and bots earn nothing | Launch-critical | "daily and per-review limits apply" |
| F-16 | Explained zero or reduced scores | A player sees why an event earned less than expected, or nothing | Launch | "Any player can explain any XP number they see" |
| F-17 | Each event scored once | Repeated GitHub deliveries never change the total twice | Launch-critical | implied: duplicate events would make the shown sums wrong |
| F-18 | Start from the join date | Everyone begins at level 1, with no earlier activity scored | Launch-critical | "Everyone starts at level 1" |
| F-19 | No penalties or decay | Closing a pull request or being absent never removes anything | Launch-critical | "Nothing decays, expires, or punishes absence" |

## The weekly run

| ID | Feature | What the user gets | Tier | Source |
| --- | --- | --- | --- | --- |
| F-20 | Three-act week | Work carries the player through Scout, Raid and Boss | Launch-critical | "three acts, Scout, Raid and Boss" |
| F-21 | Personal targets | Targets follow the player's own recent weeks and drop after a quiet one | Launch-critical | "targets set from your own recent weeks" |
| F-22 | First-week targets | A new player with no history can reach the Boss act in a normal week | Launch-critical | "A normal first week reaches one" |
| F-23 | Gold and act shop | Clearing an act pays gold to spend on Charms, packs and vouchers | Launch-critical | "Clearing an act pays gold and opens a shop" |
| F-24 | Moguls with rule changes | A parody boss changes how the week scores, and the sum shows it | Launch-critical | "a rule that changes how that week scores" |
| F-25 | Clear week boundary | The player sees when the week ends and what happened in the last one | Launch | implied: a weekly run needs a visible start and end |

## Character and daily visit

| ID | Feature | What the user gets | Tier | Source |
| --- | --- | --- | --- | --- |
| F-26 | Supplies from work | Real work earns supplies, with the amount and source shown | Launch-critical | "Your work also earns supplies" |
| F-27 | Expeditions | The character leaves for four hours to two days and returns with loot | Launch-critical | "an expedition for four hours to two days" |
| F-28 | Loot that waits | Finished expeditions stay unopened as long as the player likes | Launch-critical | "Loot waits as long as you like" |
| F-29 | Forge and gear | Materials become gear that the player can equip | Launch-critical | "Turn materials into gear at the Forge" |
| F-30 | Gear drawn on the character | Equipped gear appears on the pixel-art character | Launch-critical | "see it on your character" |
| F-31 | Feats, including hidden ones | Milestones for good work, with some left to discover | Launch-critical | "hidden ones are there to be found" |
| F-32 | Something to set in motion each visit | Town shows an available action, or says what is under way | Launch | "every visit ends with something set in motion" |
| F-33 | Two-minute visit | Collecting loot, choosing and starting the next expedition takes little time | Launch | "Two minutes a day is a full visit" |
| F-34 | Build variety | Choices lead players with the same work to different characters | Launch | "visibly different characters" |
| F-35 | More content after the first month | New Charms, gear, Feats and Moguls for continuing players | Post-launch | implied: a fixed set runs out for regular players |

## Badge

| ID | Feature | What the user gets | Tier | Source |
| --- | --- | --- | --- | --- |
| F-36 | Profile badge | An image with level, title, Moguls beaten and up to three Feats | Launch-critical | "A badge for your GitHub profile" |
| F-37 | Badge ready to paste | Settings shows a preview and text to copy into a GitHub profile | Launch-critical | "Settings gives you the badge ready to paste" |
| F-38 | Badge switch | The player controls whether the badge is public and is told its state | Launch-critical | "a switch to turn it off" |
| F-39 | Choice of Feats on the badge | The player picks which Feats appear | Post-launch | implied: "up to three" suggests a selection |

## Settings and account lifecycle

| ID | Feature | What the user gets | Tier | Source |
| --- | --- | --- | --- | --- |
| F-40 | Data download | A file with everything held about the player, on request | Launch-critical | "download or delete everything it holds about you" |
| F-41 | Account deletion | All held data is removed, after a clear confirmation | Launch-critical | "download or delete everything it holds about you" |
| F-42 | Connected repositories and diagnosis | A list of what is connected, and what to do about a missing repository | Launch-critical | "what to do about a missing one" |
| F-43 | Uninstall and access changes | Removing the App or a repository stops collection and updates Settings | Launch-critical | implied: consent to read a repository can be withdrawn |
| F-44 | Sign-out and session expiry | A player can sign out, and an expired session leads back to sign-in | Launch | implied: people use shared and work computers |

## Privacy, trust and security

| ID | Feature | What the user gets | Tier | Source |
| --- | --- | --- | --- | --- |
| F-45 | Two read-only permissions | GitHub shows only pull requests and basic repository details | Launch-critical | "two read permissions, pull requests and basic repository details" |
| F-46 | Text discarded on arrival | Code, titles and comment text are never stored or logged | Launch-critical | "MergeScape discards that on arrival" |
| F-47 | Consent before analytics | Nothing is measured until the player agrees, and they can change their mind | Launch-critical | "Analytics stay off until the player consents" |
| F-48 | Privacy notice | A plain page on what is held, why, for how long, and the player's rights | Launch-critical | implied: European Union and United Kingdom visitors are assumed |
| F-49 | Terms of use | Short terms for a free service offered without a guarantee | Launch | implied: expected of a public site with accounts |
| F-50 | Page for an administrator | A plain page to send, covering permissions, stored data and removal | Launch-critical | "gives you a plain page to send them" |
| F-51 | Verified GitHub events | Forged events cannot add XP or change an account | Launch-critical | implied: a public event address can receive false data |
| F-52 | Private player data | No one can read another player's character, repositories or log | Launch-critical | "Nothing else about you is public" |
| F-53 | Security contact | A private way to report a vulnerability | Launch | implied: administrators look for one before approving an App |

## Help and reliability

| ID | Feature | What the user gets | Tier | Source |
| --- | --- | --- | --- | --- |
| F-54 | Help page | Answers to common questions, including why work is not counting | Launch-critical | "A help page answers common questions" |
| F-55 | A way to reach a person | A contact route that does not require posting private details in public | Launch-critical | "gives you a way to reach a person" |
| F-56 | Notice when the game is unreachable | A clear message at first load and during play, cleared on recovery | Launch-critical | "tells you when the game cannot be reached" |
| F-57 | Recovery of missed events | Work done during a short outage is credited without the player asking | Launch-critical | "still credited afterwards" |
| F-58 | Failure alerts for the operator | The operator hears about failures before players report them | Launch-critical | "A hears about it when it breaks" |
| F-59 | Cost limits and cost alerts | The free service stays affordable, even under abuse | Launch | "as close to free as possible" |
| F-60 | Backup and restore | A fault does not erase a character | Launch | implied: "Nothing is lost" fails if stored data is lost |
| F-61 | Launch check with real events | Sign-in, install, merge and review are proven on the live site | Launch-critical | "sees a real merge become XP" |

## Access, content and openness

| ID | Feature | What the user gets | Tier | Source |
| --- | --- | --- | --- | --- |
| F-62 | Current desktop and phone browsers | Every screen works at phone width and by touch | Launch-critical | "any current desktop or phone browser" |
| F-63 | Accessible play | Keyboard use, readable contrast, text labels and reduced motion | Launch | implied: a public site should not exclude disabled players |
| F-64 | Checked game content | Item, Feat and Mogul text matches its effect, with no real names or poker terms | Launch | "parody archetypes and never use real names" |
| F-65 | Open source and scoring rules | The code under the MIT license, with the exact rules easy to find | Launch-critical | "including the exact scoring rules" |
| F-66 | Guide to running a copy | Steps to run MergeScape in another person's own account | Launch | "anyone can run their own copy" |
| F-67 | Import of a downloaded file | A player can move a character to another copy of the game | Post-launch | implied: makes the download useful after a shutdown |
| F-68 | Balance review from real play | Targets and rewards are adjusted using consented or volunteered data | Post-launch | implied: first-week targets are estimates until people play |

## Deliberately excluded

- Leaderboards, guilds and any ranking against other players.
- Manager or team views, and any use as a performance measure.
- Notifications, email and mobile apps.
- Purchases, subscriptions, advertising or other revenue.
- Scoring of activity from before the character existed.
- Streaks, expiring rewards, decay or penalties for absence.
- Write access to GitHub, and storage of code, titles or comment text.
- Public profiles or any public surface other than the badge.
- An invite gate or a marketing campaign.

## Count per tier

| Tier | Count |
| --- | --- |
| Launch-critical | 48 |
| Launch | 16 |
| Post-launch | 4 |
| Total | 68 |
