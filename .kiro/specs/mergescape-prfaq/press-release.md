# MergeScape turns your pull requests into an RPG

**Developers who already open, review and merge pull requests every day get a
pixel-art character that grows from that work, with no extra typing, no fee and
no access to their code.**

*Launch day.* Reviewing a teammate's pull request takes half an hour and leaves
nothing behind for the person who did it. MergeScape, live today in the browser,
gives that half hour a result: a fight won, experience gained, and something new
to decide. Players sign in with GitHub, choose which repositories count, and go
back to work.

## The problem

Most of a developer's week goes into work nobody sees. A careful review that
catches a bug looks the same afterwards as an approval clicked in five seconds.
Contribution graphs count commits and ignore reviews. The dashboards that do
measure reviews belong to managers and make people nervous. Games that promise to
make work fun mostly ask for more of it: another tab to click, a streak to
protect, a ranking to climb.

## How it works

**Your real work is the only way to play.** Install the MergeScape GitHub App on
the repositories you choose. When you merge a pull request or submit a review,
your character fights the matching monster within seconds, while the page is
open. The first one you land starts everything: your first kill, a free Charm,
and your character's first expedition. Work done while the tab is closed is
waiting when you return.

**Every number shows its working.** Open any line in the Combat Log and you see
the whole sum: points for what you did, multiplied by the Power your character
has built, multiplied by a Zone that rises with your level. A size bonus levels
off, so a huge generated change earns little more than a solid ordinary one.
Merging with a teammate's approval pays more than merging alone. Reviewing pays
close to authoring.

**Each week is a run with a boss at the end.** Your work carries you through three
acts, Scout, Raid and Boss, against targets set from your own recent weeks.
Clearing an act pays gold and opens a shop where you choose Charms, packs and
vouchers that shape your character. The week ends with a Mogul, a parody tech
boss with a rule that changes how that week scores. A normal first week reaches
one. Miss a week and nothing is lost.

**Two minutes a day is a full visit.** Your work also earns supplies. Spend them to
send your character on an expedition for four hours to two days, and open the loot
when they return. Turn materials into gear at the Forge and see it on your
character. Loot waits as long as you like. Feats mark the work you are proud of,
such as fifty small approved merges or a hundred thorough reviews, and hidden ones
are there to be found. After a month, two people who do the same work will have
visibly different characters.

**Show it if you want to.** A badge for your GitHub profile shows your level, your
title, how many Moguls you have beaten and up to three Feats. Settings gives you
the badge ready to paste, and a switch to turn it off. Nothing else about you is
public.

## What MergeScape will not do

MergeScape never sees your code. Its GitHub App can read pull requests and cannot
change anything. The game keeps counts and timestamps, and never keeps code,
titles or comment text. It has no leaderboard, no manager view, no notifications,
no streak to lose and nothing to buy. It pays nothing for rubber-stamping and
takes nothing away when you close a pull request. It measures nothing about how you
use the site unless you agree first. You can download or delete everything it
holds about you from Settings, at any time.

## Price

MergeScape is free, and nothing in it is for sale. The source is open under the
MIT license, including the exact scoring rules, and anyone can run their own copy.

## What people say

"I wanted the half of my job that disappears to leave a mark," said the developer
who built MergeScape. "It had to do that without asking for one more minute or
reading one line of code."

"I reviewed eleven pull requests this week, and for once I can see it. My character
has a new cape and I know exactly which review paid for it." *(Illustrative quote,
not a real customer.)*

## Availability

Available today at the MergeScape website, in any current desktop or phone browser,
to anyone with a GitHub account.

## Customer FAQ

**Can it read my company's code?** No. The App asks GitHub for two read permissions,
pull requests and basic repository details. GitHub shows you both before you
install. A pull request notification does carry text such as its title, and
MergeScape discards that on arrival. An organization may require an administrator
to approve the install, and the site gives you a plain page to send them.

**What happens after I sign in?** You land in Town, which tells you the one thing to
do next: install the App. Once you have, it says it is watching and what will wake
your character. If your work is not counting, Settings shows which repositories are
connected and what to do about a missing one.

**Does it count work from before I joined?** No. Everyone starts at level 1 with the
work they do from that day.

**Can I cheat?** You could make pointless pull requests, but the size bonus levels
off, daily and per-review limits apply, merging alone pays half, and bots earn
nothing. Nobody else is ranked against you.

**Will my manager see this?** Not from us. There is no team view. Only the badge is
public, and you can turn it off.

**What if I go on holiday?** Nothing is lost. Your next targets drop to match a quiet
week, and any finished expedition waits.

**What if it breaks, or I need help?** The site tells you when the game cannot be
reached, and work done during a short outage is still credited afterwards. A help
page answers common questions and gives you a way to reach a person.

**What if you shut it down?** Your data can be downloaded as a file, and the source is
open.

## Internal FAQ

**Who is this for?** Developers who use GitHub pull requests with at least one other
person, starting with A. Solo maintainers can play but earn less per merge.

**Why these constraints?** People install this on company repositories, so the
permissions and the stored data have to be boring enough to approve. One person runs
it, so it has to cost about nothing and need no care.

**How does it make money?** It doesn't, and it isn't meant to. Cost control replaces
revenue as the risk.

**What exists today?**

| Area | Today |
| --- | --- |
| Live website | Built: live at mergescape.dev since 2026-12-22 |
| Sign-in, install, repository choice | Partial: deployed, but the GitHub App is not registered, so sign-in fails |
| Live scoring of merges and reviews | Built, not yet tried with a real event |
| Combat Log with the full sum | Built |
| First-event onboarding | Partial: the first fight and expedition happen, the free Charm was never built |
| Weekly run, shop, Moguls | Built, though a missed week resets the streak bonus |
| Supplies, expeditions, Forge, gear, Feats | Built, though gear only recolors the character and adds a cape |
| Badge | Partial: it is served, but the site never shows the player its address |
| Help when work isn't counting | Partial: a list of connected repositories, no diagnosis |
| Download and delete my data | Partial: both leave out pull request records shared with other people |
| Help page and a way to reach a person | Partial: a link to open a GitHub issue |
| Page to send an administrator | Not built |
| Notice when the game cannot be reached | Partial: only when the first load fails |
| Outage recovery for missed events | Not built: failed deliveries are resent by hand |
| Alerts when it breaks | Not built: budget emails only |

**What stops us launching tomorrow?** See `gap-analysis.md`.

**What is out of scope?** Leaderboards, guilds, notifications, email, mobile apps,
purchases, importing past activity, scoring issue comments, and other code hosts.
