# Mergescape — an idle RPG powered by your real code review work

*Spec v0.1 · 2026-11-06 · decisions made deliberately; change any of them, but each has a reason.*

**One line:** A browser idle RPG (OSRS / Idlescape / Walkscape feel) where the only way to gain XP is to open, review and merge real pull requests. A read-only GitHub App feeds events into a transparent scorer (points × power × zone) on top of Diablo II's exact 1–99 experience table. Each week is a Slay-the-Spire-style run of three acts with a Balatro Shop between them and a parody tech-mogul Boss at the end.

---

## 1. Decisions at a glance

| Area | Decision | Why |
|---|---|---|
| Platform | Static web app (GitHub Pages) + 2 AWS Lambdas + 1 DynamoDB table | $0/month at personal scale; no servers to patch |
| Integration | **GitHub App**, read-only: `Pull requests: Read`, `Metadata: Read` | Narrowest possible scope; webhooks push events so no polling, no PATs |
| Identity | GitHub App user authorization (OAuth) → signed session token | One identity for "who is this character" and "whose PRs count" |
| Data stored | PR/review **metadata only** (ids, logins, counts, timestamps). Never code, diffs, titles, bodies or comment text | Privacy, tiny storage, nothing worth stealing |
| Level curve | Diablo II's actual Experience table, levels 1–99 | Authentic; 99 is a years-long prestige like D2 |
| XP scaling | Score per event × `(L+1)^1.25` (your level L), like D2 monster-level scaling | D2's table only works if rewards scale with the zone you farm |
| Scoring | `Points × Power × Zone`. Points from the event, Power from collected Charms (Balatro's Jokers), Zone from your level | Makes "why did I get 4,310 XP" readable and fun |
| Economy | Balatro's Shop between acts: Charms, Pledge packs, Vouchers, re-roll, all bought with gold that only shipping earns | The shop is where Balatro's decisions live; gold is the player's agency |
| Weekly loop | Slay the Spire run: 3 Acts (Scout / Raid / Boss) with XP targets, a Shop after each act, Boss modifiers | Gives idle play a weekly arc and a reason to come back |
| Bosses | Parody tech-CEO archetypes (The Rocket Man, The Leather Jacket…), never real names or likenesses | Funny, recognisable, and no takedown or defamation exposure |
| Player agency | Light: pick rewards, play up to 3 Pledge cards per week. Never required; auto-resolves | Idle game first, deckbuilder second |
| Classes | None at creation. A Vocation title emerges from your skill ratio | Nobody wants to pick "Reviewer" on day 1 and regret it |
| Anti-exploit | Merge-weighted, LoC log-capped, per-PR caps, bot exclusion, party bonus | Agentic power users open a lot; the merge is the proof |
| v1 scope | Solo character, private profile, public badge | Leaderboards invite gaming; ship the fun first |

---

## 2. Core fantasy and loop

You are an adventurer in **Mergescape**, a pixel-art world drawn in the Gielinor idiom. Pull requests are monsters that wander out of the Dungeon of Main. Reviews are your sword, approvals are the killing blow, inline comments are arrows.

The game cannot be played without real work. Open the tab, and your character is simply standing in Town. Merge a PR at work and, within seconds, the character walks to the dungeon, fights a **Merge Goblin**, and a score ticker rolls:

```
Merged PR #412 (+318 / -97, 2 reviewers)
  Points    90  base merge
        + 120  size (log-scaled, at its cap)
        +  30  reviewed by another human
  ────────────
         240  × Power 2.5  (Grey Beard +1.0, Familiar Path +0.5)
         600  × Zone 53.12  (Level 23)
  ────────────
  31,872 XP   → Smithing 24!
```

**Idle rhythm.** One tab-open per day is plenty. The weekly run resolves whether or not you watch. Nothing decays. There is no energy, no timer that expires, no streak punishment (streaks only add).

---

## 3. GitHub integration

### 3.1 Why a GitHub App and not OAuth tokens or PATs

* A GitHub App has **its own identity**, fine-grained permissions, and **pushes webhooks**, so we never poll and never hold a user's broad token.
* Installation is per org/repo, so the user (or their admin) decides exactly which repos feed the game.
* Tokens are short-lived (1 hour installation tokens, minted only if we ever need to read, e.g. backfill).

### 3.2 Permissions and events

| Permission | Level | Needed for |
|---|---|---|
| Pull requests | Read | `pull_request`, `pull_request_review`, `pull_request_review_comment` webhooks; optional backfill via REST |
| Metadata | Read | Mandatory for every App |

Subscribed webhook events: `pull_request` (actions `opened`, `closed`, `ready_for_review`, `synchronize`), `pull_request_review` (`submitted`), `pull_request_review_comment` (`created`). `installation` / `installation_repositories` to track where the App lives.

Deliberately **not** requested: Contents, Issues, Discussions, Members, write anything. Issue-comment XP (`issue_comment` needs `Issues: Read`) is deferred to v1.1 and will be opt-in per installation.

### 3.3 Linking a player to events

1. Player clicks **Sign in with GitHub** → App user-authorization flow (`/login/oauth/authorize` with the App's client id, `state` a signed nonce-and-expiry token that is also bound to the browser by a cookie, so `/auth/login` needs no database write; code exchanged in Lambda). We store the numeric GitHub `user.id` and `login`, nothing else from the profile.
2. Player installs the App on the repos they want counted (GitHub's install page; we deep-link to it after sign in).
3. Every webhook carries `sender.id`, `pull_request.user.id`, `review.user.id`. An event credits a player only if that numeric id matches a signed-in player **and** the installation is one they can see (installation-to-user mapping stored on `installation` events, refreshed on login via `GET /user/installations`).

Nothing is credited for repos without the App. If a teammate installs it on a shared repo, your reviews there count once you sign in; theirs never show on your profile.

**PR metadata vs. player credit.** `PR#` items are shared facts, not credit. They are written when the PR's author, merger or the acting reviewer is a linked player, and they record every *human* review on that PR as `(reviewer_id, state)` even when the reviewer has never signed in, because the party bonus, solo-kill and Riposte rules depend on knowing a review happened. What is dropped for unlinked actors is the scoring: no `EVT#` row, no XP. Bot reviews are never recorded.

### 3.4 Stored fields (complete list)

```
PR:      installation_id, repo_id, repo_private(bool), pr_number, author_id,
         opened_at, merged_at|closed_at, merged(bool), merged_by_id,
         additions, deletions, changed_files, commits, review_round_count, sync_count,
         draft(bool), base_ref_is_default(bool)
Review:  pr_key, reviewer_id, reviewer_is_bot(bool), state(APPROVED|CHANGES_REQUESTED|COMMENTED),
         submitted_at
Reviewer on a PR (one per reviewer):
         pr_key, reviewer_id, reviewer_is_bot(bool), inline_comment_count,
         counted, counted_decisions, counted_comments (delivery ids only)
(The reviewer record holds the per-reviewer caps. Each list names, in order, the deliveries that hold a
 place under one cap: inline comments, approvals and change requests, comment-only reviews.)
```

No titles, bodies, file paths, or comment text. Repository names are never stored or fetched: the Combat Log shows `PR #n`, and `PR #n in a private repo` for a private repository. The numeric `repo_id` is enough for the game.

Housekeeping fields (Requirement 3.7): `ttl` on the PR item, its reviews and the pointers; `ref_ids` (number set) on the PR item; a pointer `USER#<id>` / `PRREF#<repo_id>#<n>` with `repo_id`, `pr_number`, `noted` (string set of the zero-row reasons already written) and `ttl`. A PR record and everything under it expires at most 365 days after its last event: `ttl` is set 365 days ahead, and an event refreshes it only when less than 335 days remain, so the cost is one extra write a month per PR. The renewal reads the whole partition first, runs after the event's credits, and goes reviews and inline records, then pointers, then the PR item, so the PR item never outlives its children; a failure is logged and the next event retries. The Monday rollover repairs records from before expiry (`Db#backfillPrRecords`: pointer, `ref_ids`, then `ttl` all the way through), bounded per player and per run, and can be removed 90 days after release. Expiry reads "present until gone": an item past its `ttl` that the sweep has not removed is read and written like any other.

**Deletion that is true.** `deleteUser` finds the player's PR records through their pointers (and, for records older than pointers, through their Combat Log rows). A record nobody else is on is deleted with its reviews. On a shared record the player's id as author or merger becomes `DELETED_ACTOR_ID` (-1; actor ids are always positive, so it matches no account and nothing credits it), the player's own review and inline items are deleted, and `ref_ids` loses the id. Writes use `if_not_exists` for the author and merger ids, so a late event cannot put the id back. Each pointer and the Combat Log rows of a record go as soon as the record is scrubbed; the profile is deleted last and the scrub runs a second time after it, so a retry after a failure finishes the job from what is left. Every reader (scorer, party bonus, solo kill, Riposte, verified kill, Mentor) takes author and merger ids only through the same actor normaliser, so the neutral id is just "someone else".

**Export** adds `pullRequests`: for each PR record the player is on, the shared facts, the player's own reviews and inline comment count, and `you` or `someone_else` in place of author and merger ids. No other person's id appears.

**Zero rows.** A linked player's own event that earns nothing writes an `EVT#` row with `skip` (`draft`, `cap`, `own_pr`, `no_access`), xp 0 and no breakdown, at most once per reason per PR per player (the pointer's `noted` set is the guard; a repeat costs a read, not a write). `no_access` also sets `access_stale` on the profile, which a sign-in clears. **Last week:** at roll-over the profile gets `last_week` (XP, acts cleared, Boss, merges, reviews) when the closing week is the one right before; otherwise it is removed.

### 3.5 Backfill (v1.1)

On first install, an optional **Ancient Tomes** import reads the last 90 days of merged PRs/reviews with an installation token and scores them at **50% points, Power 1, no Charms**. Gives a returning dev a level ~15–25 start without making fresh progress feel pointless.

---

## 4. Scoring

### 4.1 Research basis for weights

* LinearB's 2026 benchmark (≈2.7M PRs, 83k developers): top-decile orgs merge **≈2.6 PRs per developer per week**; autonomous-agent PRs merge within 30 days only **79%** of the time vs **92%** for human-only PRs.
* Microsoft's 2026 field study: engineers using CLI coding agents 5+ days/week merged **>50% more PRs**; another report puts heavy users at roughly **44 merged PRs/month (≈10/week)**.
* A 2026 study of agent introduction: **+30% LoC, +20% commits, +23% PRs**. LoC inflates faster than merges.

Therefore an **agentic power user** is modelled as ≈10–15 merged PRs/week, 15–30 reviews/week, with large diffs. Implications:

1. **Merge is the scoring event.** Opening is a small down payment. Unmerged PRs never pay out the rest.
2. **LoC is log-scaled and capped**, so a 4,000-line agent dump is worth ~2× a 300-line PR, not 13×.
3. **Reviewing is weighted close to authoring.** The game is about review, so approving another person's PR always pays well. One merge still pays more than one approval, because it stands for more work and an approval can be given without reading.
4. **Human-in-the-loop is rewarded** ("party bonus"), matching the merge-rate data: PRs with another human approval merge far more reliably.

### 4.2 Points (base score per event)

| Event | Points | Skill credited | Notes / caps |
|---|---|---|---|
| PR opened (non-draft, to default branch) | 10 | Smithing | Max 5 opens/day earn points; drafts earn on `ready_for_review` |
| PR merged (yours) | 90 | Smithing | Plus size points below; merged by the credited player (or by a bot on their behalf) with zero other human reviews → ×0.5 ("solo kill"). The credited player is the PR's author, or the human who merged a bot's PR |
| Size points on merge | `round(40 · log2(1 + (adds+dels)/50))`, cap 120 | Smithing | 50 LoC → 40, 300 → 112, 350+ → 120 (cap) |
| Party bonus | +30 per merge | Smithing | ≥1 APPROVED review from a different human account |
| Review: APPROVED or CHANGES_REQUESTED | 40 | Vigilance | Max 2 scoring reviews per PR per reviewer (re-review counts once) |
| Review: COMMENTED | 15 | Vigilance | Max 1 per PR per reviewer |
| Inline review comment | 5 | Oratory | Cap 10 per PR per reviewer (50 points) |
| Verified kill | +25 | Vigilance | A PR you approved later merges, when you are neither its author nor the human credited for the merge (the merger of a bot's PR earns the merge, not a kill on top of it) |
| Riposte | +15 | Smithing | Your PR received CHANGES_REQUESTED and then merged (you addressed feedback) |
| PR closed unmerged | 0 | — | Never penalised anywhere: closing a PR is healthy |
| Daily first-event | +20 | Endurance | Once per UTC day |
| Weekly streak | +50 × active weeks (cap 10); a missed week pauses the count and never resets it | Endurance | Awarded at run end if ≥1 merged or ≥3 reviews that week |

Excluded entirely: any account whose login ends in `[bot]` or whose `type` is `Bot`; PRs to non-default branches are 50% (stacked-PR friendly, not zero; a payload that does not name its base branch is treated as non-default); forks count normally.

### 4.3 Power

`Power = 1 + Σ(active Charm powers) + Σ(equipped gear power incl. set bonus) + Pledge bonus + Feat bonus`. New characters have Power 1. A typical 6-month character holds 4–6 Charms and a Silver or Mithril set for Power ≈ 3–4.5. Budget: Charms up to +4, gear up to +2.25, Pledges +1, Feats +0.5. Each source is clamped to its budget, and the Combat Log shows the clamp as a "Charm cap", "Gear cap", "Pledge cap" or "Feat cap" line. The sources alone therefore reach at most 8.75 (1 + 4 + 2.25 + 1 + 0.5); a Mogul's Power line can take it past that, and Power is capped at 9. See game-design.md §7.1.

### 4.4 Zone multiplier (Diablo scaling)

`Zone(L) = (L + 1)^1.25`, where L is your **character level** at the moment of the event.

`XP = floor(Points × Power × Zone(L))`. Character XP and the credited Skill both receive it.

### 4.5 Worked examples

| Situation | Points | Power | Level | XP |
|---|---|---|---|---|
| First merged PR, 120 LoC, solo | (90+71)×0.5 = 80 | 1 | 1 | 80 × 1 × 2.38 = **190** (38% to level 2) |
| Merged 300 LoC PR, approved by teammate, lvl 23 | 90+112+30 = 232 | 3.5 | 23 | 232×3.5×53.12 = **43,134** |
| Approve a PR, lvl 23 | 40 | 3.5 | 23 | 40×3.5×53.12 = **7,436** |
| Approve + 6 inline comments, lvl 60 | 40 + 30 | 5 | 60 | 70×5×170.48 = **59,666** (next level needs 11M) |

---

## 5. Levelling

### 5.1 Character level: Diablo II table (exact)

Cumulative XP to reach each level, from the Diablo II Lord of Destruction Experience table. Stored as a constant; never recomputed.

```
L2 500          L10 57,715        L20 537,513        L30 4,663,553
L40 17,270,791  L50 47,116,709    L60 117,772,849    L70 285,041,630
L80 681,027,665 L90 1,618,470,619 L99 3,520,485,254
```
(Full 99-row table goes in `shared/d2table.ts`; the last step 98→99 is 291,058,498.)

### 5.2 Skills (OSRS flavour, same D2 table each)

| Skill | Fed by | Icon |
|---|---|---|
| **Smithing** | Authoring: opens, merges, size, riposte | Anvil |
| **Vigilance** | Reviews, verified kills | Eye on a shield |
| **Oratory** | Inline comments | Speech scroll |
| **Endurance** | Daily/weekly streaks | Boot |

**Total level** (OSRS style) = sum of the four. Character level is separate, from total XP. Skill capes at 99.

**Vocation** (title, recomputed weekly from skill XP share): Smith (≥55% Smithing), Warden (≥55% Vigilance), Herald (≥35% Oratory), Pilgrim (≥25% Endurance), otherwise **Journeyman**. Titles are cosmetic plus a themed Charm offer.

### 5.3 Pacing (simulated with the exact table, exponent 1.25)

Weekly points under the rules of §4.2: a power player ≈ 4,000 and a modest player ≈ 1,300, plus up to 500 streak points. Median time to reach a level, over 12 simulated runs of an engaged player who shops well and visits daily:

| Milestone | Power player | Modest player |
|---|---|---|
| Level 30 | 8 weeks | 4 months |
| Level 50 | 6 months | 14 months |
| Level 70 | 17 months | over 3 years |

99 is intentionally mythic, exactly as in D2. The original estimate assumed far fewer points a week than the rules pay; research.md §3 keeps it and records why the exponent moved from 1.6 to 1.25. The exponent should not change once players have levels.

---

## 6. The roguelike layer (Slay the Spire × Balatro)

### 6.1 The weekly Run

Monday 00:00 UTC a new **Run** begins on a 3-act map. Your real events move you along it automatically. Each act has an XP **target**; clearing it opens the **Shop** (6.5) and advances you to the next act.

| Act | Current | Target (share of the base) | Clear it → |
|---|---|---|---|
| Act I — **Scout** | From Monday | 40% | Gold 20 + Shop visit |
| Act II — **Raid** | Once Scout clears | 65% | Gold 40 + Shop visit + 1 free Pledge pack |
| Act III — **Boss** | Once Raid clears | 90%, with a Boss modifier | Gold 100 + Shop visit + **Renown +1** + Legendary offer every 4th Renown point |

**Targets follow work, not past XP.** An event's *work* is `round(Points × Power)`, its XP before Zone. The week adds up work beside XP, and the profile keeps the work of the last 8 closed weeks (a skipped week counts 0). At run start the base is `median work × Zone(level)`, using the player's level and Zone exponent at that moment. With no history, or a median of 0, the base is a flat 2,000 XP; with fewer than 3 closed weeks it is at least 2,000. Targets are rounded and never exceed 2× the previous week's work × the same Zone (a previous week of 0 sets no ceiling), so a vacation week doesn't wreck you. Week 1 targets are therefore 800, 1,300 and 1,800 XP. Progress and targets are shown in XP. Missing a target costs nothing; you just don't get that act's gold and shop visit, and the run ends there.

**Renown** is your lifetime count of Moguls beaten, one point per Boss clear. It is the number people compare on the badge. Every 8 Renown unlocks a new biome (Town → Sewers of Legacy → Flaky Marsh → Dependency Mines → Release Peaks → The Rebase Abyss).

### 6.2 Bosses: the Moguls

Act III's boss is one of six **Moguls**, parody archetypes of tech executives. They are drawn as exaggerated pixel caricatures with invented names and no real names, photos, logos or company references anywhere in the game. Each brings a modifier that is a joke about the archetype and also nudges a healthy habit. One Mogul per week, drawn without repeats until all six have appeared.

| Mogul | Look | Modifier | The joke |
|---|---|---|---|
| **The Rocket Man** | Silver flight suit, tiny rocket on his back, 3 am energy | *Hardcore week.* Deletions count double toward size points; merges with net negative lines get +1 Power | "The best part is no part." Deletes code, ships rockets |
| **The Leather Jacket** | Black leather jacket, grey hair, holding a glowing green brick | *The more you merge, the more you save.* Each successive reviewed merge this week adds +0.1 Power (cap +1.5); a solo merge resets the chain | Keynote catchphrase; compounding hardware demand |
| **The Turtleneck** | Black turtleneck, round glasses, jeans, one hand raised | *One more thing.* PRs under 100 LoC score ×3; over 400 LoC score ×0.5; an approval you give with exactly one inline comment is a "design review" and scores ×2 | Obsession with small, perfect things |
| **The Hoodie** | Grey tee, hoodie, VR goggles pushed up on forehead | *Move fast.* PRs merged within 48 hours of their first review score ×2; everything else ×0.75 and goes to the Metaverse | Move fast; nobody is in the metaverse |
| **The Founder** | Grey crewneck, serene smile, cradling a glowing orb | *Non-profit to for-profit.* Points ×0.5 but gold ×4 all week. On Wednesday the Board "removes" one random Charm; it returns on Friday with +0.25 Power (a Charm gains at most +1.0 over its base this way; its slot stays reserved, and a copy bought while it is away merges into it on return, up to two copies, the surplus sold) | The orb is "AGI". The Charm comes back stronger |
| **The Two-Pizza Boss** | Bald, open-collar shirt, stack of pizza boxes, laughing | *Two-pizza teams.* Merges with ≥2 distinct human reviewers score ×2.5; solo merges ×0.25; party bonus points ×3 | Teams small enough to feed with two pizzas; also, day one |

**When a modifier applies.** The Leather Jacket and The Founder apply all week from Monday. The other four are on for the whole Boss fight: every event scored after the Raid act clears, until the week ends (also after the Boss is beaten), whatever the weekday. The event that clears the Raid is itself not affected. A new character's first Mogul is never The Founder; he can come from week 2.

Modifiers are revealed Monday so you can plan Pledges around them. No modifier ever penalises closing a PR unmerged or rewards the hour of day (see game-design.md §8.3). The former dungeon bosses (Release Dragon, Silent Monolith) are now **elites** that can appear in Act II.

A one-line disclaimer sits in the Bestiary: *"The Moguls are fictional caricatures. Any resemblance to persons living, dead or on a podcast is satire."*

### 6.3 Charms (Balatro Jokers)

Persistent passives; you hold up to 5 (a 6th slot comes from the Charm Belt voucher). Rarity: Common (+0.25 Power), Uncommon (+0.5), Rare (+1.0), Legendary (+2.0 or a rule change). Twelve Charms, three of each rarity (Whetstone, Familiar Path and Long Lens were added by the content pass of task 24 under the same audit). Charms are **bought in the Shop** (6.5) or granted by a Boss clear; duplicates stack once, then sell for half price (a copy the Founder's Board is holding counts toward the two). Selling is always possible, as in Balatro, so a build can be re-rolled over a few weeks.

| Charm | Rarity | Effect |
|---|---|---|
| Rubber Duck | Common | +0.25 Power; +0.25 more on reviews with ≥3 inline comments |
| Lantern | Common | +0.5 Power on the first scored event of each day |
| Whetstone | Common | +0.5 Power on an approval, backed by ≥1 inline comment from you, of a PR whose author is known to have fewer merges than you (an author who is not a player has no known count and does not qualify) |
| Small Hands | Uncommon | Merges under 150 LoC gain +0.75 Power |
| Second Pair of Eyes | Uncommon | Party bonus points 30 → 60 |
| Familiar Path | Uncommon | +0.5 Power on any PR to a repo you've merged ≥10 times in |
| Hot Potato | Rare | Approving a PR under 200 lines within 2 hours of its open, with ≥1 inline comment from you: +1.5 Power |
| Grey Beard | Rare | +1.0 Power on any PR to a repo you've merged ≥50 times in |
| Long Lens | Rare | +1.0 Power on an approval or a request for changes on a PR of ≥500 lines, after ≥3 inline comments from you |
| Jester's Rebase | Legendary | Riposte points ×4; CHANGES_REQUESTED reviews you give also grant Riposte |
| Loaded Dice | Legendary | Once per week, one event's Power is replaced by 10 |
| Oracle | Legendary | Next week's Boss is revealed a week early |

### 6.4 Pledges (Slay the Spire cards)

Your deck starts with 5 basic Pledges. Each Monday you draw 5 and may **play up to 3** (auto-plays the top 3 if you never open the tab). A Pledge is a contract for the week: hit it, get the bonus; miss it, nothing happens. New Pledges come from **Pledge packs** in the Shop: open a pack, see 3 cards, keep 1 (Balatro's booster pack rule).

| Pledge | Contract | Bonus |
|---|---|---|
| Strike | Merge 3 PRs this week that score in full (default branch, not a solo kill) | +300 points on the 3rd |
| Defend | Submit 5 scoring reviews | +1 Power on all reviews for the rest of the week |
| Big Game Hunter | Review a PR ≥ 800 LoC | That review ×3 |
| Mentor | Approve 2 PRs from authors known to have fewer merges than you | +0.5 Power until Sunday |
| Tidy | Merge 3 PRs each under 150 lines into the default branch; self-merged ones count | +200 points on the 3rd (halved if that merge is a solo kill) |
| Pair Up (Strike+) | Merge 3 PRs each with party bonus | +600 points |
| Fine Comb | Submit 3 scoring reviews, each after ≥3 inline comments from you on that PR | +0.5 Power on all reviews for the rest of the week |
| Well Reviewed | Merge 2 PRs that each drew ≥3 inline comments from a reviewer | +250 points on the 2nd |

Cards upgrade (Strike → Strike+) when chosen as a Boss reward; Pledge packs offer the base cards only, never an upgraded one. Deck cap 20; remove cards at the Town shrine for gold.

A flat point bonus is halved like the merge that completes it (off the default branch, solo kill), so it is never paid at a higher rate than the merge itself. A PR whose size the app never saw (a review payload carries no size) satisfies no "under N lines" rule (Small Hands, Hot Potato, Tidy, Fast Hands, the Turtleneck), and an author whose merge count is unknown satisfies no "fewer merges than you" rule (Whetstone, Mentor).

Fine Comb and Well Reviewed (task 24) reward reviews that were read and PRs that were read, never volume or speed; like every Pledge and Charm they follow the incentive audit of game-design.md §8.3.

### 6.5 Gold and the Shop (Balatro's shop, Mergescape's Grizzled Reviewer)

**Gold** is earned only by shipping: 1 gold per 10 points scored, plus act-clear payouts (Scout 20, Raid 40, Boss 100) and interest of 1 gold per 25 held at each act clear (cap 10, Balatro's rule, rewarding savers). There is no way to buy gold. Ever.

The **Shop** opens after each act clear and stays open until the next act clears (or the run ends). Its layout copies Balatro's:

| Shelf | Stock | Price |
|---|---|---|
| **Charms** (2 slots) | 2 random Charms weighted by rarity (70/22/7/1%) | Common 40 · Uncommon 70 · Rare 120 · Legendary 250 |
| **Packs** (2 slots) | Pledge pack (see 3, keep 1) · Charm pack (see 3, keep 1) · Mogul pack (3 cosmetics) | 60 · 100 · 50 |
| **Voucher** (1 slot, one per act) | Permanent upgrades, each buyable once: Charm Belt (6th slot) · Cheaper Re-rolls · Scout's Eye (see next week's Mogul) · Deep Pockets (interest cap 20) · Shrine Pass (free Pledge removal) · Overclock (Zone exponent 1.25 → 1.30) | 150, rising 50 per voucher owned |
| **Re-roll** | New Charms and Packs | 20, +10 per re-roll this visit (resets each visit) |
| **Shrine** | Remove a Pledge from the deck | 50 |
| **Sell** | Any held Charm | Half its price |

Design notes:
* Overclock is the only voucher that touches XP math directly and is deliberately tiny; it exists so late-game players have something to save for.
* Prices are tuned so a power user (≈1,200 gold/week) can afford one Rare or two Uncommons per week; a casual player (≈300/week) buys a Common or saves for a voucher. Balatro's tension (buy now vs. earn interest) is intact.
* Everything in the shop is bought with earned gold. There is no real-money store in any version of this design.

### 6.6 Supplies and Expeditions (summary; full rules in game-design.md §6)

Every scored event also drops **supplies** (Ore, Timber, Lore, Ink, Provisions, Flux), independent of Power, banked without cap. The player spends Provisions to send the character on an **expedition** to a region for 4/12/24/48 real hours; on return a seeded loot roll yields materials, gear, Charm packs, rarely pets and uniques. Regions unlock by Renown: Koko Woods (0), Crossroads of Wix (2), Orrl Falls (5), Silverhall (9), Koko Deep Woods (14), Mazu Deep (20), Quu Spire (28), The Garbage Collector (38). Expeditions never block scoring. They are the game's main timer; Forge jobs (6.7) are the optional second one.

### 6.7 The Forge and gear (summary; full rules in game-design.md §7)

Five gear slots (Weapon, Body, Cape, Trinket, Pet) in tiers Leather → Iron → Silver → Mithril → Rune → Dragon, each adding +0.05 to +0.40 Power, +0.25 for a full set, one affix per piece (Keen, Stout, Quick, Lucky, Hoarder). Three Town stations (Forge, Loom, Scriptorium) turn supplies into gear over 2 to 24 hours, one job each, collected whenever. Pets are cosmetic with one small passive.

### 6.8 Feats (summary; full list in game-design.md §8)

Measurement achievements over real work: Scale (a PR touching ≥1,000 files, 1M lines added in 30 days, −100k net lines lifetime), Craft (50 sub-50-line approved merges, 100 Ripostes), Endurance, World, and hidden humour entries. Scale Feats count only PRs approved by another human. Rewards are titles, unique gear or pets, and for a few a +0.1 Power bonus capped at +0.5 total. Never gold or XP. Three Feats can be pinned to the character and badge.

---

## 7. Enemies, characters, world

### 7.1 Bestiary (PRs as monsters)

The monster you fight is chosen from the PR's shape. Purely cosmetic, but it makes the Combat Log legible at a glance.

| Monster | Spawns when | Look |
|---|---|---|
| **Merge Goblin** | Any ordinary merged PR (<300 LoC) | Green imp clutching a tiny purple merge icon |
| **Nitpick Imp** | Review with ≥5 inline comments | Small red imp hurling quotation marks |
| **Flaky Test Wraith** | PR with ≥4 `synchronize` pushes before merge | Translucent ghost flickering red/green |
| **Legacy Golem** | Merged PR ≥ 1,000 LoC | Stone giant with COBOL runes |
| **Rebase Hydra** (elite) | PR with ≥3 review rounds | Three-headed serpent, each head a git branch |
| **Scope Creep** (elite) | PR open >14 days before merge | Vine monster growing out of a ticket |
| **Release Dragon** (elite) | Act II, a merge that closes ≥5 linked PRs/issues | Purple dragon curled around a v1.0.0 tag |
| **The Silent Monolith** (elite) | Act II, a PR merged with zero review of any kind | Black obelisk with a single unread notification dot |
| **The Moguls** (bosses) | A merge once the Boss act is reached; one Mogul per week | See 6.2: Rocket Man, Leather Jacket, Turtleneck, Hoodie, Founder, Two-Pizza Boss |

Elites drop gold (25) and a free Charm pack on defeat.

### 7.2 Your character

A 16×16 pixel sprite in OSRS proportions, drawn at integer scales (Requirement 10.4). Starts in a brown tunic with a plain staff. Visual tiers by character level: 1 Rags → 10 Leather → 30 Iron → 50 Mithril (teal) → 70 Rune (cyan) → 90 Dragon (red) → 99 Trimmed cape; worn gear takes over (below). What you wear is drawn on the character in layers, back to front: the **pet** standing beside (an 8-pixel-wide version of each pet; the canvas is 16 wide, or 24 with a pet), the **body** in the palette of the body piece's tier (or of the highest tier worn, or of the level), the **cape** (dye or natural cloth), a small **trinket** (a charm at the belt, an amulet at the neck, a medallion on the shoulder), the held **weapon** (a dagger, sword or greatsword by tier pair in the tier's colours, and a shape of its own for each named unique weapon) and the **Vocation mark** on the head: a cloth band for the Journeyman, a rust cap with brass goggles for the Smith, a steel helm with a red crest for the Warden, a violet cap with a white plume for the Herald and a wide straw hat for the Pilgrim. The mark sits on the head rows only, so it never covers gear. Unknown pieces and pets draw as plain stand-ins.

### 7.3 Town (home screen) NPCs

* **The Maintainer** (quest board / Pledges)
* **Shrine of the Rebase** (deck editing)
* **Grizzled Reviewer** (shop)
* **The Oracle** (next week's boss once you own the Charm)

---

## 8. UI / UX

### 8.1 Principles

1. **Glanceable in 5 seconds**: level, this week's act progress, last kill, whether the Shop is open.
2. **Pixel UI, modern layout**: 2× pixel sprites, 8px grid, Runescape-brown/parchment panels, but responsive flex layout and real text (not bitmap fonts) for accessibility.
3. **Nothing modal is mandatory.** Reward picks live in a tray; auto-resolve after 7 days.
4. **The Combat Log is the product.** Every XP grant is one expandable line with the Points × Power × Zone breakdown.

### 8.2 Screens (v1)

| # | Screen | Purpose | Key elements |
|---|---|---|---|
| 1 | **Landing** | Explain + sign in | Hero sprite, 3-step "Sign in → Install → Merge", privacy promise, sample log |
| 2 | **Town** (home) | Daily glance | Character + biome, act progress bar (Scout / Raid / Boss), "Last kill" card, Shop-open banner, Pledge hand |
| 2b | **Shop** | Spend gold | Balatro layout: 2 Charms, 2 Packs, 1 Voucher, Re-roll, Sell; gold and interest shown top-right |
| 2c | **Expedition** | Send and collect | Region map gated by Renown, duration picker with Provisions cost, return timer, loot reveal |
| 2d | **Forge** | Craft | Three stations with job slots, recipes from satchel, gear inventory and equip, affix application |
| 2e | **Feats** | Collection | Visible Feats with progress, hidden as ???, pin up to three |
| 3 | **Combat Log** | Verify the math | Reverse-chron list; each row = monster icon, repo (owner only), points × power × zone, XP; filter by skill/repo/week |
| 4 | **Character** | Progress | D2-style XP bar with exact numbers, 4 skill panels OSRS-style, Vocation, equipped Charms (5 slots), gear tier preview |
| 5 | **Run Map** | The week | 3-act node map (StS), current node pulsing, boss modifier card, Pledges in play |
| 6 | **Bestiary** | Collection | Grid of monsters, kill counts, "first seen" |
| 7 | **Settings** | Trust | Installations list (link to GitHub to add/remove, "Refresh from GitHub"), export JSON, delete character, badge visibility with a preview while the badge is on (none while it is off: the page explains in words) and a Markdown snippet to copy, sound, a line explaining that weeks run on UTC, links to Help, the source and the scoring rules |
| 7b | **Help** (`#/help`) | Answer the first questions | Public. What earns XP, how long an event takes, why work may not show up, the run, Charms, Pledges, Forge, Expeditions, badge, export and delete, how to report a bug |
| 7c | **For administrators** (`#/admins`) | Let an organization administrator decide | Public. The two read permissions and three events, what is stored and discarded, that it cannot write, limiting it to chosen repositories, removing it, links to the source and SECURITY.md |
| 8 | **Share card / Badge** | Growth | `/badge/<login>.svg` (level, renown, vocation) for READMEs; PNG share card |

Navigation: left rail on desktop (Town, Log, Character, Map, Bestiary, Settings), bottom tabs on mobile. Dark mode default (dungeon), light "parchment" mode.

### 8.3 Onboarding (first 10 minutes)

1. Sign in with GitHub (one click, read-only scopes shown plainly).
2. "Install Mergescape on repos you want counted" → GitHub install page → return. The App's Setup URL is the site's own address, so GitHub sends the browser back with `?setup_action=install`, or `?setup_action=request` when an organization administrator has to approve it first. The client strips both parameters from the address; a request shows "Waiting for an administrator to approve" with a link to the page for administrators, and an install tells a signed-in player to use "Refresh from GitHub", because the list of installs is read at sign-in.
3. Town shows the character asleep under a tree with the line *"Merge something. I'll wake up."* and a note that Mergescape is watching the repositories and that opening a pull request, reviewing one or merging one wakes the character. The tab can be closed.
4. First webhook → first Merge Goblin → a jump of 40% or more toward level 2 (an approved merge can reach it), a Common Charm is granted free, the Combat Log row is expanded to teach the scoring.
5. No email in v1. The GitHub badge in your README is the re-engagement loop.

### 8.4 Empty, error and edge states

* No installations yet → Town shows the install panel first, above every other panel (the Maintainer pointing at the install button).
* The game cannot be reached (two background refreshes in a row fail) → a non-blocking notice says what is on screen may be out of date, that work on GitHub still counts, and offers "Try now". One failure is silent; a 401 keeps its own handling (signed out).
* Event for an un-linked user → silently dropped (counted in metrics, not shown).
* Webhook replay / duplicate → idempotent on `X-GitHub-Delivery` and on the hash of the signed body; a delivery that failed half way is finished by its redelivery, never credited twice.
* Private repo → the Combat Log says "in a private repo"; no repository name is stored or fetched for anyone.

---

## 9. Architecture

```
GitHub ──webhook──▶ Lambda `ingest` (Function URL) ──▶ DynamoDB `mergescape` (single table)
                      │ verify HMAC, dedupe, score, write                ▲
                                                                         │
Browser (GitHub Pages SPA) ──HTTPS──▶ Lambda `api` (Function URL) ───────┘
                                        │ OAuth callback, JWT, read-only queries, badge SVG
```

| Component | Choice | Free-tier footing |
|---|---|---|
| Frontend | Static SPA (Svelte or vanilla TS + Vite), deployed by GitHub Actions to GitHub Pages | Free |
| `ingest` Lambda | Node 22, 256 MB, Function URL (auth NONE; security is the HMAC) | 1M req + 400k GB-s/month always free |
| `api` Lambda | Node 22, 256 MB, Function URL, CORS locked to the Pages origin | Same pool |
| Database | DynamoDB, **provisioned 5 RCU / 5 WCU** (not on-demand, which bills from request one) | 25 RCU/WCU + 25 GB always free |
| Secrets | SSM Parameter Store SecureString (App private key, webhook secret, OAuth client id and secret, JWT key) | Standard params free |
| Logs | CloudWatch, 14-day retention | 5 GB free |
| Alerts | SNS topic with an e-mail subscription, nine CloudWatch alarms (the free allowance is 10 alarm metrics) | Free |
| Backups | DynamoDB point-in-time recovery, 35 days | About 0.20 USD per GB-month: cents at personal scale |
| IaC | One AWS CDK v2 stack (TypeScript), deployed from GitHub Actions via OIDC and the landing zone's CDK bootstrap roles (no long-lived AWS keys) | Free |
| Domain | `*.github.io` + `*.lambda-url.*.on.aws` | $0 (a custom domain adds ~$0.50/month for Route 53; optional) |

Expected monthly cost for one user, and even a few hundred: **$0.00**. Set a $1 AWS budget alarm anyway.

Scheduled work runs as EventBridge rules → `api` Lambda, as `{"action":...}` inputs that are recognised only when the event has no `requestContext` (so no HTTP caller can send one): the weekly run roll-over (auto-picks), Monday 00:05 UTC, and the hourly **webhook redelivery**. Free.

**Redelivery.** GitHub never retries a failed webhook delivery (it can only be redelivered by hand or through the REST API, and only within 3 days), so a timeout, a throttle or a 5xx on `ingest` would lose that activity for good. Each hour the `api` function authenticates as the App (a 9-minute RS256 JWT built with `node:crypto` from the `github-app-private-key` secret, `iss` the client id; no installation token and no new permission), lists `GET /app/hook/deliveries` newest first (100 a page, following the `cursor` in the `Link` header, only to `https://api.github.com`) back 66 hours, groups the attempts by `guid`, and asks `POST /app/hook/deliveries/{id}/attempts` for each GUID with no 2xx attempt whose latest attempt had no response, 429 or 5xx, is over 5 minutes old and has under 5 attempts (at most 20 a run, in order, oldest first; a failed request does not stop the rest and the run then throws). Other 4xx are never retried, because the same request gets the same answer; except for a deliberate 413 they count as `redelivery_abandoned` at once, so a webhook secret that no longer matches raises the alarm. The ids can exceed 2^53, so they are read from the response text as strings. Because the list is newest first, a read cut short by the page limit knows the later attempts of a GUID but not an older success, so a GUID whose first attempt (`redelivery: false`) was not read is left alone. A GUID that used up its 5 attempts is counted once as `redelivery_abandoned` (in the run after the last attempt), and each request as `redelivered`; only these counts and event names are logged. The redelivery keeps the GUID and body, so the ingest dedupe (below) makes a delivery that timed out part way finish once. One thing it does not do: a late event is scored at the time it arrives, not at the time in its payload (`processDelivery` reads the handler clock), so a delivery redelivered after midnight UTC counts toward the new day, week and act window.

**Alerts and backups.** An SNS topic e-mails the operator (the subscription must be confirmed once) and nine CloudWatch alarms publish to it: the Function URL `Url5xxCount` (the handlers catch errors and answer 500, so Lambda `Errors` misses them), `Errors` and `Throttles` of each function, the table's `WriteThrottleEvents`, `redelivery_abandoned` and a redelivery schedule that has stopped. The table has point-in-time recovery, 35 days (restore steps in `packages/infra/README.md`). After each deploy a last workflow job checks the live site, sign-in redirect, `/me`, the ingest endpoint and a badge.

### 9.1 Single-table design (DynamoDB)

| PK | SK | Item |
|---|---|---|
| `USER#<gh_id>` | `PROFILE` | login, created, level cache, skill xp, charms[], deck[], gold, renown, work history (last 8 closed weeks), settings |
| `USER#<gh_id>` | `EVT#<iso_ts>#<delivery_id>` | one scored event (the Combat Log row) |
| `USER#<gh_id>` | `WEEK#<yyyy-ww>` | run state: act, xp and work this week, act targets, mogul, pledges, shop stock + re-roll count |
| `USER#<gh_id>` | `EXPEDITION#<iso_ts>` | region, duration, sent_at, returns_at, seed, collected(bool), loot[] once rolled |
| `USER#<gh_id>` | `JOB#<station>` | current station job: recipe, started_at, done_at, collected(bool) |
| `USER#<gh_id>` | `FEAT#<feat_id>` | unlocked_at, unlocking event key, pinned(bool) |
| `USER#<gh_id>` | `PRREF#<repo_id>#<number>` | pointer to a PR record the player is on: repo_id, pr_number, noted (zero-row reasons), ttl |
| `PR#<repo_id>#<number>` | `META` | PR metadata from 3.4 (shared across users), plus `ttl` and `ref_ids` |
| `PR#<repo_id>#<number>` | `REVIEW#<iso_ts>#<reviewer_id>#<delivery_id>` | one human review |
| `PR#<repo_id>#<number>` | `INLINE#<reviewer_id>` | that reviewer's record on the PR: inline comment count and the delivery id lists `counted` (inline comments, cap 10), `counted_decisions` (cap 2) and `counted_comments` (cap 1). One conditional update claims a place in a list, so deliveries processed together cannot exceed a cap. It carries `ttl` like the rest of the PR, is found by deletion and counted as a person on the PR, and the export shows only the player's own inline count from it (never the lists) |
| `INSTALL#<installation_id>` | `META` | account id, repo ids, suspended flag |
| `DELIVERY#<X-GitHub-Delivery>` | — | TTL 7 days, idempotency guard: `status` (`processing` with a 30 s lease, or `done`) and the ledger of what the delivery decided to credit, so a redelivery finishes it. `DELIVERY#body-<sha256>` guards the signed body the same way |
| `STATE#<nonce>` | — | an OAuth state that has been used (single use), TTL 10 min; the state itself is signed, not stored |

GSI1: `GSI1PK=LOGIN#<login>` for badge lookups.

**Places under the caps.** A linked player's review or inline comment on someone else's PR claims its place before it is scored, and the place, not an earlier read of the PR, decides whether it scores. A redelivery finds its id in the list and keeps its place; a review never counts its own `REVIEW#` record.

**A review and its inline comments** arrive as separate webhooks, handled in parallel. A live review (submitted within 60 s) waits 2 s, then re-reads the inline counts before it is scored. The wait is part of the delivery's 6 s of deliberate waiting. GitHub does not guarantee delivery order, so a comment processed later than that is not counted toward the review.

**Throttling.** The DynamoDB client makes up to 5 tries per call, with backoff, to ride out a short throttle of the 5 write units. It does not solve sustained overload, and a badly throttled delivery can run past the ingest Lambda's 10 s, to be finished by a redelivery.

---

## 10. Security and privacy model

| Threat | Mitigation |
|---|---|
| Forged webhooks | Verify `X-Hub-Signature-256` HMAC with timing-safe compare before parsing; reject if absent. Secret ≥ 32 random bytes in SSM |
| Replay | `X-GitHub-Delivery` idempotency item with TTL, plus one on the SHA-256 of the signed body (the delivery id is not covered by the signature, so a captured body cannot be replayed under fresh ids). A claim is a 30 s lease, so a timed-out delivery can be redelivered; every credit carries a commit marker, so a redelivery never scores twice |
| Login CSRF / state replay | The OAuth `state` is an HMAC over a nonce and an expiry (key derived from the JWT key), bound to the browser by an `HttpOnly; Secure; SameSite=Lax` `__Host-` cookie, and recorded as used once GitHub has accepted the code. `/auth/login` writes nothing, so it cannot be used to exhaust the table's write capacity |
| XP farming via fake repos | Opens capped/day; merges require a real merge event; solo merges ×0.5; the Two-Pizza Boss multiplies them by 0.25; **leaderboards are out of v1** so there's no incentive to cheat yourself |
| Bot inflation | `type: Bot` and `[bot]` logins excluded as actors; agent PRs merged by *you* still count as your merge (that's the point) |
| Token theft | No GitHub tokens are stored for users at all. The App private key lives in SSM, read at cold start, never logged. Installation tokens (backfill only) are minted on demand and discarded |
| Session theft | JWT HS256, 7-day expiry, bearer header, `aud`/`iss` checked; key in SSM, rotatable. Blast radius of a stolen token: read your own game state, pick a reward |
| XSS | SPA renders only our own data; the only user-supplied strings are GitHub logins (escaped); CSP `default-src 'self'` on Pages, no inline scripts |
| CORS | `api` allows only the Pages origin via Function URL CORS config, plus an explicit check in code |
| Data exposure | Repository names never persisted or fetched; profiles private by default; the badge is off until the player turns it on, and exposes level, renown, vocation (and pinned Feats) only; full JSON export, including the PR records the player is on, and one-click delete that takes the player's id off every PR record |
| AWS account compromise | OIDC from GitHub Actions, least-privilege IAM per Lambda (Requirement 12.2: ingest gets PutItem, GetItem, UpdateItem and Query on one table; api adds DeleteItem, BatchWriteItem and Scan on GSI1 only), no root keys, MFA, $1 budget alarm |
| Dependency supply chain | `pnpm install --frozen-lockfile`, Dependabot, Lambda bundled with esbuild to a single file, no install at runtime |
| Abuse of Function URL | ingest rejects payloads > 256 KB; reserved concurrency 40 on `ingest`, 5 on `api`, so a flood costs nothing but dropped requests |
| Lost data, silent failure | Point-in-time recovery on the table (35 days); hourly redelivery of failed webhook deliveries; alarms to the operator's e-mail; a post-deploy check of the live endpoints |

**Plain-words promise on the landing page:** *We never read your code: titles, comment text and diffs can arrive with GitHub's notifications and are dropped before anything is saved. We store counts and timestamps. You can export or delete everything in one click. The App can't write to GitHub. Activity from people who haven't signed in is discarded, apart from their numeric id on a pull request a player is on.*

---

## 11. Growth

| Lever | What | Why it fits |
|---|---|---|
| README badge | `![Mergescape](…/badge/login.svg)` → "Lv 41 Warden · Renown 17" | Every profile README is a billboard; zero effort for the player |
| Share card | PNG of the week's run: boss beaten, best kill, level-ups | Friday ritual, posts well |
| Guilds (v2) | Install on an org → opt-in guild with a weekly **raid** (summed XP vs. a shared boss) | Team-sized social pressure, still no individual leaderboard |
| Seasonal biomes | New biome every 8 Renown + a seasonal Legendary Charm | Long-tail retention |
| Open-source the scorer | `shared/score.ts` public so weights are auditable | Trust is the moat for a tool that watches your work |

Metrics worth tracking (aggregate, CloudWatch custom metrics): activations (first scored event), D7/D30 return, act clear rate, shop spend per visit, unspent gold.

---

## 12. Roadmap

**v0 — "Goblin" (2 weekends).** App registration, ingest Lambda, scorer with D2 table, Town + Combat Log + Character screens, one biome, 6 monsters, no run layer. You can watch yourself level.

**v1 — "Spire" (+3 weekends).** Weekly Run with act targets, the Shop (Charms, packs, 6 vouchers, re-roll, sell), 6 Moguls, 12 Charms, 8 Pledges, Bestiary, badge, export/delete.

**v1.1.** Backfill (Ancient Tomes), `issue_comment` opt-in, light theme, timezone setting.

**v2.** Guild raids, more biomes, Legendary Charm season, PNG share card, custom domain.

---

## 13. Monthly cost at scale

Assumptions: an active user generates ≈50 webhook deliveries/day (opens, pushes, reviews, comments, closes, across every repo the App is installed on, including teammates' activity in those repos), ≈1,500/month. Each delivery = 1 Lambda invocation (~200 ms, 256 MB) + 4 DynamoDB writes (dedupe, event, PR meta, profile). Each user opens the app ~once a day (5 API calls). Badge SVGs sit behind CloudFront (always-free 1 TB + 10M requests) with a 6-hour cache, so README traffic never reaches Lambda. Raw events carry a 90-day TTL; weekly aggregates are kept forever. Logs are error-only.

| Users | Ingest invocations/mo | Lambda | DynamoDB | Logs / other | **Total** |
|---|---|---|---|---|---|
| 0 | 0 | $0 | $0 (provisioned 5/5 inside free 25/25) | $0 | **$0** |
| 10 | 15k | $0 | $0 | $0 | **$0** |
| 100 | 150k | $0 | $0 | $0 | **$0** |
| 1,000 | 1.5M | ~$0.10 (0.5M over the 1M free; compute inside 400k GB-s) | ~$0 (≈2–3 writes/s avg; bump provisioned to 10/10, still free; storage ≈1.3 GB steady) | $0 | **≈ $0–1** |
| 10,000 | 15M | ~$9 (requests $2.80 + compute ~$6) | ~$5–10 (autoscale to ~60 WCU at workday peaks; ≈13 GB steady storage) | ~$2–5 CloudWatch if verbose; $0 if error-only | **≈ $15–25** |

Notes:
* Costs scale with **installed repos' activity**, not with signed-in users. A single busy monorepo with 200 engineers and 3 players costs like 200 users. The ingest Lambda must drop events for un-linked users before any DynamoDB write, and should ignore `synchronize` entirely unless the PR is already tracked.
* AWS accounts created after July 15 2025 are on the credit-based Free Plan (credits expire after 6 months or when spent); the *always-free* allowances above still apply afterwards on pay-as-you-go. Budget alarm at $1 and $10.
* GitHub charges nothing for Apps, webhooks or OAuth. REST rate limit is 5,000 req/hr per installation, relevant only to backfill.
* At 10k users the first real cost is your time, not AWS. Nothing in this design needs re-architecting before ~100k users.

---

## 14. Is it safe to release, and will people trust it?

**Safe to release: yes**, given these properties, all of which should be stated on the landing page and verifiable in the open-source repo.

1. **Read-only by construction.** The App has two read permissions and cannot comment, merge, push or change anything. Even a full AWS compromise yields no write capability on GitHub.
2. **No user tokens stored.** Sign-in exchanges the OAuth code once to learn the numeric user id, then discards the token. There is nothing to leak that grants GitHub access.
3. **Metadata only.** No code, diffs, titles, bodies or comment text is requested, and what arrives with a delivery is dropped before anything is saved. The stored-field list in 3.4 is the complete inventory.
4. **Blast radius of the worst plausible breach** (DynamoDB dump): GitHub user ids, numeric repo ids, PR numbers, line counts, timestamps, game state. Embarrassing, not dangerous. Private repo names are never persisted.
5. **Webhook authenticity** is HMAC-verified; the Function URL has no other auth because the HMAC is the auth.
6. **No money, no messaging, no third parties.** No ads, analytics or trackers in v1.

**Trust signals to ship with v1** (cheap, high leverage):
* The whole repo public, including `score.ts`, the IaC stack, and the GitHub App manifest, so the permission list is auditable.
* A one-screen Privacy page in plain language plus a short Terms page (templates are fine; no lawyer needed at this scale, but revisit before any monetization).
* **Export** and **Delete everything** buttons that work instantly and also uninstall-cleanup on the `installation.deleted` webhook.
* The App's public listing shows the permissions GitHub-side; a "Verified creator" badge needs a verified org, optional.

**Residual risks to know about:**
* Your GitHub account owns the App. If it is compromised, an attacker can change permissions or rotate the private key. Use hardware 2FA; consider owning the App under a dedicated org.
* **Team visibility:** installing on a shared repo means webhooks for *everyone's* PRs arrive. The design drops un-linked users' events pre-write (keeping only a numeric id on a PR record a player is on), but say so explicitly ("we discard activity from people who haven't signed in") and give org admins a way to see this. Some orgs will refuse any third-party App on principle; a "personal-fork only" mode avoids the conversation.
* **Gaming your own numbers** is possible (farm a private repo). Without leaderboards nobody is harmed; the Boss modifiers and solo-kill penalty keep it from being fun. Revisit before guild raids.
* **Perverse incentives.** Any metric on PR counts can nudge people toward tiny PRs or rubber-stamp approvals. The weights (merge-weighted, log LoC, party bonus, Mogul modifiers that reward real review) are tuned against this, but watch for it and keep the scorer open so colleagues can argue with it.
* **Not a performance tool.** Say so. Managers must not get a view of it; there is no org dashboard in v1 by design.

**Anything else:**
* Weeks are UTC. Players in UTC−8 see their Monday start Sunday 4 pm. Acceptable for v1, cosmetic fix later.
* One GitHub account per character. Multiple accounts can't merge.
* Build order matters for motivation: get the ingest → score → Combat Log loop running on your own repos first (v0). If watching the log isn't fun with real data, the run layer won't save it; if it is, everything else is polish.
* Diablo's table means the 90s are a decade. That is a feature for the badge ("Lv 93" means something) and a non-issue for retention, which comes from the weekly run, not the level.

---

## 15. Open questions (none block v0)

1. Non-default-branch PRs at 50% or 100%? Stacked-diff workflows argue for 100%; farming argues for 50%. Start 50%, revisit with data.
2. Per-skill Zone exponent (so Oratory can't carry a level)? Not for v1.
3. The hidden local-time Feats (Night Owl, Friday Deploy) need a timezone setting, which is deferred; until it exists nothing writes the player's offset. Lantern uses the UTC day and needs none.

---

## Sources consulted

* Diablo II experience table: https://classic.battle.net/Diablo2exp/basics/levels.shtml · https://diablo2.diablowiki.net/Experience · https://maxroll.gg/d2/resources/experience
* GitHub App permission examples (read-only PR apps): https://docs.stably.ai/about/github-app-permissions · https://extra-codeowners.readthedocs.io/en/latest/reference/github-permissions/ · https://prdeploy.readthedocs.io/en/latest/getting-started/1-github-app/
* PR volume benchmarks: https://linearb.io/resources/ai-engineering-productivity-gap · https://www.techrepublic.com/article/news-ai-coding-agents-microsoft-pull-requests/ · https://lumienai.com/news/microsoft-ai-coding-agents-pull-requests-24-percent-study · https://www.secondtalent.com/resources/ai-coding-assistant-statistics/
* AWS free tier: https://spot.rackspace.com/blog/aws-free-tier · https://dynobase.dev/dynamodb-free-tier · https://infratally.com/articles/aws-free-tier-2026/
