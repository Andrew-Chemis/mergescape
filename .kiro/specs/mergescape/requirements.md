# Requirements Document

## Introduction

Mergescape is a browser idle RPG in which a character gains experience only from the player's real pull-request activity on GitHub: opening, reviewing and merging. A read-only GitHub App delivers webhooks to a small AWS backend; a static client renders the character, a Combat Log that explains every XP grant, a weekly three-act run, a shop, and parody "Mogul" bosses. Levelling uses the Diablo II experience table. Scoring is `Points × Power × Zone`. The game is single-player, private by default, stores metadata only, and runs on free-tier AWS plus GitHub Pages.

Companion documents in this folder: `game-design.md` (pillars, kinds of fun, loops, Expeditions, Forge, Feats; wins on any conflict), `design.md` (architecture, data model, game rules in full), `research.md` (sources, benchmarks, pacing simulation, decisions), `tasks.md` (implementation plan).

Out of scope for this spec: leaderboards, guilds, notifications or email to players (the operator's alert e-mail is in scope, Requirement 12), mobile apps, backfill of history, issue-comment scoring, any write access to GitHub, any real-money purchase.

Glossary: **Points** base score of an event · **Power** multiplier from Charms and Pledges · **Zone** level-based multiplier `(L+1)^1.25` · **Work** an event's XP before Zone, `round(Points × Power)` · **Charm** persistent passive (Balatro Joker analogue) · **Pledge** weekly contract card · **Mogul** parody boss · **Renown** lifetime Mogul kills · **Run** one calendar week, Monday 00:00 UTC.

---

## Requirements

### Requirement 1: GitHub App ingestion

**User Story:** As a player, I want the game to learn about my pull requests automatically through a read-only GitHub App, so that I never paste tokens and the App can never change anything on GitHub.

#### Acceptance Criteria

1. THE GitHub App SHALL request exactly the permissions `Pull requests: Read` and `Metadata: Read` and subscribe to exactly the events `pull_request`, `pull_request_review` and `pull_request_review_comment`. It also receives `installation` and `installation_repositories`, which GitHub delivers to every App and which cannot be subscribed to.
2. WHEN a webhook delivery arrives THEN the ingest service SHALL verify `X-Hub-Signature-256` with a timing-safe comparison before parsing the body.
3. IF the signature header is missing or does not match THEN the ingest service SHALL respond 401 and SHALL write nothing.
4. IF the request body exceeds 256 KB THEN the ingest service SHALL respond 413 and SHALL write nothing.
5. WHEN a delivery with an already-seen `X-GitHub-Delivery` id arrives THEN the ingest service SHALL respond 200 and SHALL produce no new state change.
6. THE ingest service SHALL expire dedupe records after 7 days.
7. WHEN an `installation` or `installation_repositories` event arrives THEN the ingest service SHALL upsert the installation's account id and repository ids, and on `installation.deleted` SHALL remove that mapping.
8. GitHub does not retry a failed delivery, so a scheduled job in the `api` service SHALL run hourly: it SHALL list the App's webhook deliveries of the past 66 hours (authenticated as the App with a JWT signed with its private key, never with a user's token) and SHALL ask GitHub to redeliver each GUID that has no successful (2xx) attempt in that window, whose latest attempt failed with no response, 429 or a 5xx status, is older than 5 minutes and has fewer than 5 attempts. IF the status is any other 4xx THEN it SHALL NOT retry, and unless it is 413 it SHALL count the delivery as abandoned. It SHALL ask for at most 20 redeliveries per run, one after another, and a failed request SHALL NOT stop the rest of the run; the run SHALL then fail so that the failure is alarmed.
9. IF the read of the delivery list stops before the 66 hours are covered THEN a GUID whose first attempt was not read SHALL be left alone, because a success of it may be on a page that was not read.
10. WHEN a delivery has failed five times THEN the job SHALL count it once as abandoned (`redelivery_abandoned`), and SHALL count each redelivery it asked for (`redelivered`). The job SHALL read delivery metadata only (id, GUID, time, status), never a payload, and SHALL log event names and counts only.
11. A redelivery keeps the GUID and the body, so the dedupe of criteria 5 and 6 (on the GUID and on the SHA-256 of the signed body) SHALL make a delivery that timed out part way through processing complete once, and never score twice.

### Requirement 2: Player identity and attribution

**User Story:** As a player, I want to sign in with GitHub once, so that activity performed by my account is credited to my character and nobody else's activity is.

#### Acceptance Criteria

1. THE api service SHALL implement the GitHub App user-authorization flow with a server-generated single-use `state` nonce that expires after 10 minutes.
2. WHEN the OAuth code is exchanged THEN the api service SHALL fetch the user's numeric id and login and SHALL discard the access token without persisting it.
3. THE api service SHALL issue an HS256 JWT with 7-day expiry carrying `sub` (numeric GitHub id), `iss` and `aud`, and SHALL verify all three on every authenticated request.
4. WHEN a player signs in THEN the api service SHALL refresh the player's accessible installation ids via `GET /user/installations`.
5. WHEN a scoring event's actor id does not match any signed-in player THEN the ingest service SHALL write no `EVT#`, profile or dedupe-credit item and SHALL increment a `dropped_unlinked` metric; it MAY still upsert the shared `PR#` item (PR facts and the human review record) when the PR's author, merger or the acting reviewer is a linked player, since the party bonus, solo-kill and Riposte rules depend on those records.
6. WHEN a scoring event's installation is not in the actor's accessible installation list THEN the ingest service SHALL drop the event: it earns nothing and writes nothing to the PR record (no review, counted place or pointer). If the actor is a signed-in player and the installation is live, it SHALL leave only one zero-XP Combat Log row with reason `no_access` (at most one per PR per player) and set the player's `access_stale` flag, which `GET /me` returns as `accessStale` until the player next signs in, and which Town and Settings show as a notice. The notice SHALL say only what is true: GitHub lists the installations the player has been given access to, so signing in again fixes it if the player has access now, and otherwise the game cannot count that repository for them. The delivery's claim SHALL NOT be completed, so that GitHub sending it again after the player has access still scores it.
7. IF the actor's `type` is `Bot` or the login ends with `[bot]` THEN the ingest service SHALL award no points to that actor, while still allowing a human merger or reviewer of the same PR to be credited.

### Requirement 3: Metadata-only storage

**User Story:** As a player at a company with private code, I want the game to store only counts and timestamps, so that installing it exposes nothing sensitive.

#### Acceptance Criteria

1. THE system SHALL persist for a PR only: installation_id, repo_id, repo_private, pr_number, author_id, opened_at, merged_at or closed_at, merged, merged_by_id, additions, deletions, changed_files, commits, review_round_count, sync_count, draft, base_ref_is_default.
2. THE system SHALL persist for a review only: pr_key, reviewer_id, reviewer_is_bot, state, submitted_at, inline_comment_count, and the delivery id lists counted (the inline comments counted into inline_comment_count), counted_decisions (the approvals and change requests that hold a scoring place) and counted_comments (the same for comment-only reviews). The lists hold delivery ids only and are what the per-reviewer caps are held with (Requirement 4.12).
3. THE system SHALL NOT persist PR titles, bodies, comment text, file paths, diffs, or names of repositories, private or public.
4. THE Combat Log SHALL show a pull request as `PR #n`, and as `PR #n in a private repo` when the repository is private; no repository name SHALL be fetched from GitHub or stored, so nothing needs to be cached or hidden.
5. THE test suite SHALL include a schema test that fails when any attribute outside the allowed set is written to a `PR#` or `EVT#` item.
6. THE system SHALL log errors only, SHALL never log webhook payloads, and SHALL refer to users in logs by numeric id only.
7. THE housekeeping fields added for deletion and expiry SHALL be the only others on these items: `ttl` on PR items, review items (each reviewer's `INLINE#` record too, which exists for every human reviewer, with or without an inline comment) and the pointer item; `ref_ids` (the numeric ids of the players with a pointer) on the PR item; and, in each player's own partition, a pointer item `PRREF#<repo_id>#<pr_number>` holding `repo_id`, `pr_number`, `noted` (the reasons already explained in the Combat Log) and `ttl`. Other stored fields: `skip` on a Combat Log row that earned nothing; on the profile `access_stale` and `last_week` (XP, acts cleared, Boss and whether it was beaten, merges and reviews of the week before).
8. THE PR item, its review items and its pointers SHALL expire at the latest 365 days after the last event on the PR, and no sooner than 335 days after it (a later event that read the whole PR record refreshes them, at most once every 30 days, the PR item last; the weekly rollover gives records stored before this rule their expiry and pointers, from the player's Combat Log rows); Combat Log rows SHALL expire after 90 days. An item past its time that the database has not yet removed SHALL be read and written like any other, so that expiry is the same whether or not the sweep has run.

### Requirement 4: Scoring

**User Story:** As a player, I want every XP grant to follow a published formula I can audit, so that I trust the number and understand how to improve it.

#### Acceptance Criteria

1. THE scorer SHALL be a pure function `(event, playerState, prState, now) → ScoreResult` in a shared package with no I/O, usable from both Lambda and the browser.
2. THE scorer SHALL award Points per event exactly as design.md §4.2: opened 10 (max 5 per UTC day), merged 90, size `round(40·log2(1+(additions+deletions)/50))` capped at 120, party bonus 30, approve or changes-requested review 40 (max 2 per PR per reviewer), comment-only review 15 (max 1 per PR per reviewer), inline comment 5 (max 10 per PR per reviewer), verified kill 25, riposte 15, daily first event 20, weekly streak 50 × active weeks capped at 10; a missed week pauses the count and never resets it.
3. IF the human credited for a merged PR (its author, or the human who merged a bot's PR) merged it themselves, or a bot merged it on their behalf, and no other human reviewed it THEN the scorer SHALL halve the merge, size and party points, and SHALL NOT award the credited human a verified kill or Riposte credit for it.
4. IF a PR's base ref is not the repository default branch THEN the scorer SHALL halve all its points.
5. THE scorer SHALL compute `Power = 1 + Σ(active Charm powers) + Σ(equipped gear power, incl. set bonus) + active Pledge bonus + Feat bonus`, capped at 9, starting at 1 for a new character.
6. THE scorer SHALL compute `Zone = (L+1)^e` where L is the character level at scoring time and e is 1.25, or 1.30 when the Overclock voucher is owned.
7. THE scorer SHALL compute `XP = floor(Points × Power × Zone)` and SHALL credit it to both character XP and the skill named in design.md §4.2.
8. THE ScoreResult SHALL include an ordered breakdown of every contributing term (label, value) sufficient to render the Combat Log expansion.
9. WHEN the worked examples in design.md §4.5 are run THEN the scorer SHALL reproduce them exactly.
10. THE shared package SHALL have ≥95% line coverage and 100% branch coverage on the scorer.
11. WHEN an event is scored THEN the scorer SHALL also emit the supplies drop for that event per game-design.md §6.1, independent of Power.
12. THE ingest service SHALL hold the per-reviewer caps of criterion 2 (reviews and inline comments) when deliveries for one PR are processed at the same time, and SHALL give a delivery that is processed again the place it already had, never counting a review against itself.
13. WHEN a live `review_submitted` (submitted within 60 s of processing) by a linked player on someone else's PR is scored THEN the ingest service SHALL wait 2 s and re-read the PR's inline comment counts before scoring, so that the comments submitted with the review count toward it. A review that is not live SHALL NOT wait. GitHub does not guarantee delivery order: a comment processed later than the settle time is not counted toward that review (it still scores its own points).
14. WHEN the scorer skips a signed-in player's own event for `draft`, `cap` or `own_pr` THEN the event SHALL earn nothing and leave only a zero-XP Combat Log row with that reason (no breakdown, skill or supplies; at most one per reason per PR per player), which counts toward no total, streak, kill, run, Feat or level. Activity of people who have not signed in, and of bots, SHALL leave nothing.

### Requirement 5: Levelling

**User Story:** As a player, I want levels to follow Diablo II's table and skills to work like Old School RuneScape, so that progress feels familiar and level 99 means something.

#### Acceptance Criteria

1. THE system SHALL derive character level from cumulative XP using the exact 99-row Diablo II table in research.md §2, and SHALL cap level at 99 while continuing to accumulate XP.
2. THE system SHALL maintain four skills, Smithing, Vigilance, Oratory and Endurance, each with its own XP on the same table, and SHALL report total level as their sum.
3. WHEN a run rolls over THEN the system SHALL recompute Vocation from skill XP share in this precedence: Smith if Smithing ≥55%, Warden if Vigilance ≥55%, Herald if Oratory ≥35%, Pilgrim if Endurance ≥25%, otherwise Journeyman.
4. THE client SHALL render gear tier from character level when no gear is worn: 1 Rags, 10 Leather, 30 Iron, 50 Mithril, 70 Rune, 90 Dragon, 99 Trimmed. Worn gear takes over the body's look (Requirement 16.4).

### Requirement 6: Weekly run

**User Story:** As a player, I want each week to be a short run with three rising targets, so that I have a reason to come back without any timers or penalties.

#### Acceptance Criteria

1. WHEN Monday 00:00 UTC passes THEN the rollover job SHALL create the week's run with act targets, the week's Mogul, a drawn Pledge hand of 5, and a seeded RNG for shop stock.
2. THE run SHALL have three acts in order, Scout, Raid, Boss, with targets of 40%, 65% and 90% of a base, rounded, where the base is the median of the player's weekly work over the last 8 closed weeks (a skipped week counting 0) multiplied by Zone at the player's level at run start. An event's work SHALL be `round(Points × Power)`, and targets and progress SHALL be shown in XP.
3. IF the history is empty or its median is 0 THEN the base SHALL be a flat 2,000 XP, and IF the player has fewer than 3 closed weeks THEN the base SHALL be at least 2,000 XP.
4. THE targets SHALL never exceed 2× the previous week's actual work multiplied by the same Zone, and a previous week of 0 SHALL set no ceiling.
5. WHEN weekly XP crosses the current act's target THEN the system SHALL clear that act immediately, pay its gold, open the shop, and make the next act current; acts SHALL NOT be skipped.
6. IF the week ends with an act uncleared THEN the system SHALL apply no penalty.
7. WHEN the Boss act clears THEN the system SHALL increment Renown by 1, and SHALL offer a Legendary Charm on every 4th Renown.
8. THE client SHALL change biome every 8 Renown in the order Town, Sewers of Legacy, Flaky Marsh, Dependency Mines, Release Peaks, The Rebase Abyss.

### Requirement 7: Moguls

**User Story:** As a player, I want the weekly boss to be a funny caricature with a rule twist, so that each week plays differently and nudges me toward good habits.

#### Acceptance Criteria

1. THE system SHALL implement the six Moguls and their modifiers exactly as design.md §6.2: The Rocket Man, The Leather Jacket, The Turtleneck, The Hoodie, The Founder, The Two-Pizza Boss.
2. THE rollover job SHALL pick one Mogul per week without repeats until all six have appeared, then reshuffle. A new character's first Mogul SHALL never be The Founder.
3. THE client SHALL show the week's Mogul and modifier from Monday.
4. THE Mogul modifier SHALL apply to every event scored after the Raid act clears until the week ends, also after the Boss is beaten and whatever the weekday; the event that clears the Raid SHALL not be affected. The modifiers of The Leather Jacket and The Founder SHALL instead apply all week from Monday.
5. THE codebase, assets and copy SHALL contain no real person's name, likeness, company name or logo; the Bestiary SHALL display the satire disclaimer from design.md §6.2.

### Requirement 8: Gold and Shop

**User Story:** As a player, I want to spend gold I earned by shipping in a Balatro-style shop, so that I can shape my build.

#### Acceptance Criteria

1. THE system SHALL grant gold only from: 1 per 10 points scored, act-clear payouts of 20 (Scout), 40 (Raid), 100 (Boss), and interest of 1 per 25 gold held at each act clear capped at 10 (20 with Deep Pockets).
2. THE system SHALL provide no other gold source and no real-money purchase.
3. WHEN an act clears THEN the shop SHALL stock 2 Charms (rarity weights Common 70, Uncommon 22, Rare 7, Legendary 1), 2 Packs drawn from Pledge pack 60g, Charm pack 100g, Mogul cosmetic pack 50g, and 1 Voucher not yet owned.
4. THE shop SHALL price Charms at 40, 70, 120, 250 by rarity, re-rolls at 20 rising by 10 per re-roll within a visit (base 10 with Cheaper Re-rolls), Pledge removal at 50, and SHALL buy back any Charm at half its price.
5. THE shop stock SHALL be generated server-side from the week's seeded RNG so that reloads do not change it.
6. WHEN a purchase is attempted THEN the api service SHALL perform a conditional write that fails if gold is insufficient or the item is already sold.
7. WHEN a pack is opened THEN the client SHALL show 3 options and the player SHALL keep exactly 1.
8. THE shop SHALL remain open from an act clear until the next act clears or the run ends.

### Requirement 9: Charms, Pledges, Vouchers

**User Story:** As a player, I want persistent Charms, weekly Pledge cards and one-time Vouchers, so that there are meaningful choices between weeks.

#### Acceptance Criteria

1. THE system SHALL implement the twelve Charms in design.md §6.3 (as audited in game-design.md §8.3; the last three came with the content pass of task 24) with their conditions and power values, 5 slots by default, a 6th with the Charm Belt voucher; a duplicate SHALL stack once and a third copy SHALL be auto-sold.
2. THE system SHALL start each character with the deck Strike, Defend, Big Game Hunter, Mentor, Tidy, and SHALL cap the deck at 20.
3. WHEN a run begins THEN the system SHALL draw 5 Pledges; the player MAY play up to 3 until Tuesday 23:59 UTC, after which the top 3 undrawn SHALL auto-play.
4. WHEN any event is scored THEN the system SHALL evaluate Pledge progress and SHALL apply each completion bonus at most once per week.
5. THE system SHALL implement the six Vouchers in design.md §6.5, each buyable once, priced 150 + 50 per voucher already owned.
6. WHEN Overclock is bought THEN the Zone exponent SHALL change to 1.30 for events scored afterwards only.

### Requirement 10: Client

**User Story:** As a player, I want a pixel-art, glanceable UI that explains every number, so that I can check progress in five seconds and understand it in thirty.

#### Acceptance Criteria

1. THE client SHALL provide the screens Landing, Town, Shop, Combat Log, Character, Run Map, Bestiary, Expedition, Forge, Feats, Settings, Privacy, Terms, Cookies, Help (`#/help`) and For administrators (`#/admins`), with a left rail at ≥768px and bottom tabs below. Privacy, Terms, Cookies, Help and For administrators open without signing in; Settings stays marked in the rail while they are open.
2. THE Combat Log SHALL render each XP grant as one row (monster sprite, repository shown to the owner only, one-line summary, XP) that expands to the full Points × Power × Zone breakdown from the ScoreResult.
3. THE client SHALL require no player action for XP progression; the only write operations SHALL be shop purchases, pack picks, Pledge plays, Charm sells, expedition send/collect, Forge job start/collect, gear equip, Feat display selection, the badge visibility setting, export and delete. None of these changes the game's state through the api: copying the badge snippet writes to the clipboard, and "Refresh from GitHub" is the ordinary sign-in link.
4. THE client SHALL render sprites from 16×16 palette-indexed definitions at integer scales with crisp edges, palette-swapping the hero per gear tier. THE hero SHALL be composed from layers by one function (body, cape, held weapon, trinket, pet, Vocation mark) on a canvas 16 pixels wide, or 24 with a pet, so that every screen draws the same hero.
5. THE client SHALL use real text for all copy, show visible focus states, honour `prefers-reduced-motion`, and keep body text contrast ≥4.5:1.
6. WHEN the player has no installations THEN Town SHALL show the install call to action; WHEN the player has installations but no events THEN Town SHALL show the sleeping character with the line "Merge something. I'll wake up." and a note that Mergescape is watching their repositories and that opening a pull request, reviewing one or merging one wakes the character
7. THE client SHALL render every screen from a fixture state without network access in tests.
8. A Combat Log row with a `skip` reason earned nothing: the client SHALL show it muted, with one plain sentence for its reason, and it SHALL count toward no total, streak, kill, run, Feat, score ticker or level.
9. WHEN the week before has a summary THEN Town SHALL show it from Monday until the player dismisses it for that week; the dismissal SHALL be kept only in local storage (`mergescape.lastWeekSeen`, listed on the Cookies page), and a quiet week SHALL get kind wording.
10. THE client SHALL re-read the profile and the first log page every 15 seconds while the tab is visible, not at all while it is hidden, and at once when it becomes visible again (at most once every 5 seconds).
11. THE Help screen SHALL answer, in short plain sentences that match the code: what earns XP and what never does (linking the published scorer and constants), how long an event takes to show, why work might not show up (App not installed on the repository, repository not selected, signed in after the work happened, joined an organization's installation later, bots, closed unmerged pull requests, caps, waiting for an administrator), what the weekly run, Charms, Pledges, the Forge and Expeditions are, how to put the badge in a README, export and delete, and how to report a bug (GitHub issues, which are public). It SHALL NOT quote scoring numbers that the rules change, and it SHALL show the contact address (`CONTACT_EMAIL` in `lib/settings.ts`) only when one is set.
12. THE For administrators screen SHALL state exactly what the App can and cannot read (two read permissions, three subscribed events, and the two lifecycle events GitHub sends to every App), say plainly that `Pull requests: Read` would allow reading pull request titles, comments, files, diffs and commits, that Mergescape never requests them and discards what arrives, and that it cannot read the rest of the repository's code, issues or members, say what is stored and for how long, what is discarded, that the App cannot write, how to limit it to chosen repositories and how to remove it and what happens to data then, and link the source, SECURITY.md and the Privacy screen. It SHALL be linked from Help, Landing next to the install step, and Town's install prompt.
13. THE Settings screen SHALL show, next to the badge switch, a preview of the badge while it is on, the Markdown `[![Mergescape](<badge origin>/badge/<login>.svg)](<site address>)` with the login in lower case, and a Copy button whose result is shown and announced and which falls back to selecting the text when the browser refuses the clipboard. It SHALL say changes can take up to 6 hours, and that after the badge is turned on an older copy can still show for that long. WHILE the badge is off (the default for a new profile, Requirement 11.4) the client SHALL NOT request the picture, because a cache would keep the "unranked" copy; it SHALL say in words that the address shows the neutral "unranked" badge and why the preview is not loaded, and still offer the snippet. It SHALL NOT call the preview "live", and it SHALL say what the badge shows: level, Vocation and Renown, the pinned Feats and the Old Coin, with the login in the picture's title. WHEN the build has no `VITE_BADGE_ORIGIN` THEN it SHALL hide the preview and say the badge address is not configured.
14. WHEN two background refreshes in a row fail (other than a 401, which ends the session; a hidden tab makes no reads, so it adds no failure, and hiding the tab forgets a lone one) THEN the client SHALL show a non-blocking notice (`role="status"`) that the game cannot be reached, that what is on screen may be out of date and that work on GitHub still counts, with a "Try now" button that waits for a refresh already in flight (it starts no second one) and shows that it is trying; it SHALL clear the notice on the next success. A single failed refresh SHALL stay silent. WHEN the profile says the connection needs a refresh (`access_stale`) THEN Town and Settings SHALL show that notice alone: the install panel, the waiting line and the "just installed" line step aside.
15. THE Landing screen SHALL say the game is free and open source and link the repository and the scoring rules; Help, Settings and the footer links of the legal screens SHALL link Help, the source and the scoring rules.
16. WHEN the player has no installations THEN the install call to action SHALL come first on Town, above every other panel.
17. WHEN GitHub returns the browser with `?setup_action=request` THEN the client SHALL remember it for the browser tab only (session storage), strip `setup_action` and `installation_id` from the address without storing or trusting the id, and show "Waiting for an administrator to approve" with a link to the For administrators screen (in the install panel, or in a note on Town and in Settings when the player already has an installation of their own), until an installation id appears that was not in the list when the player came back from GitHub; the client SHALL keep those ids in the same session-storage entry (listed on the Cookies page) so that a reload can still tell, and SHALL read the list on every refresh while it waits. WHEN it returns with `?setup_action=install` THEN a signed-in player SHALL be told the connection needs a refresh and be offered the sign-in link, because the list of installations is read at sign-in; that note SHALL clear when an installation id appears that was not in the list when the player came back. Any other value SHALL be ignored.
18. Settings and Town's install panel SHALL offer "Refresh from GitHub", the sign-in link, which reads the player's installations again, and say in one sentence when to use it.
19. WHEN a collected Forge piece is still in the inventory THEN the Forge SHALL say it is not equipped and offer a control to equip it whose accessible name contains its visible label ("Equip now: <piece>").

### Requirement 11: Badge

**User Story:** As a player, I want a README badge, so that my level is visible on my profile without exposing anything else.

#### Acceptance Criteria

1. WHEN `GET /badge/{login}.svg` is requested THEN the api service SHALL return an SVG showing only level, vocation and Renown with `Cache-Control: public, max-age=21600`.
2. THE badge path SHALL be served through CloudFront in front of the api Function URL.
3. IF the login is unknown THEN the service SHALL return a neutral "unranked" badge with `Cache-Control: public, max-age=300` (five minutes), so that a player who turns their badge on is not kept behind the unranked copy of the same address for six hours. The CloudFront cache policy SHALL honour the origin's value (minimum TTL 0, maximum TTL one day).
4. WHEN a player has not turned their badge on (`POST /settings` with `badgePublic: true`; the Settings switch is off until the player turns it on, and a profile created before this rule with no stored setting stays public) THEN `GET /badge/{login}.svg` SHALL return the same neutral "unranked" badge, with the same five-minute caching, it returns for an unknown login, and the opt-out flag SHALL be projected on GSI1 so the badge reads it without touching the profile item.

### Requirement 12: Platform and security

**User Story:** As the operator, I want one deployable stack that costs nothing at personal scale and has a small blast radius, so that I can run it indefinitely.

#### Acceptance Criteria

1. THE infrastructure SHALL be one CDK stack (TypeScript, synthesised to one CloudFormation template) containing: `ingest` Lambda with Function URL, `api` Lambda with Function URL, CloudFront distribution for the badge path, one DynamoDB table in provisioned mode at 5 RCU / 5 WCU with TTL, one GSI on login and point-in-time recovery with a 35-day window, SSM SecureString parameters for the App private key, webhook secret, OAuth client id and secret and JWT key, an EventBridge rule at Monday 00:05 UTC invoking rollover and one every hour invoking the webhook redelivery (Requirement 1.8), log groups with 14-day retention, an SNS topic with an e-mail subscription to the operator and CloudWatch alarms on it (criterion 8), and AWS Budget alarms at $1 and $10.
2. THE `ingest` role SHALL be limited to PutItem, GetItem, UpdateItem and Query on the table plus SSM GetParameter and CloudWatch Logs; THE `api` role SHALL additionally have DeleteItem, BatchWriteItem, and Scan restricted to the GSI1 index ARN (for the weekly rollover).
3. THE Function URL for `api` SHALL allow CORS only from the GitHub Pages origin and the handler SHALL re-check `Origin`.
4. THE Lambdas SHALL have reserved concurrency of 40 (`ingest`) and 5 (`api`), so that one review with 30 inline comments (31 webhook deliveries at once) is not throttled by the function's own limit.
5. THE JWT key SHALL be read from SSM at cold start and re-read every 15 minutes so rotation needs no redeploy.
6. THE client SHALL be deployed to GitHub Pages by GitHub Actions with a CSP of `default-src 'self'; connect-src {api-origin}; img-src 'self' data: {badge-origin}; font-src https://fonts.gstatic.com; style-src 'self' https://fonts.googleapis.com`, where `{badge-origin}` is the badge's CloudFront origin (`VITE_BADGE_ORIGIN`) and is left out of the policy when the build has none.
7. THE deployment SHALL use GitHub Actions OIDC to AWS with no long-lived AWS keys in the repository.
8. THE operator SHALL learn by e-mail when the game breaks: the stack SHALL have at most 10 CloudWatch alarms (the always-free allowance), on the Function URL `Url5xxCount`, `Errors` and `Throttles` of each of `ingest` and `api` (the handlers catch their errors and answer 500, so `Errors` alone misses them), the table's write throttle events, `redelivery_abandoned`, and a redelivery schedule that has stopped running. Missing data SHALL NOT count as breaching, except for the schedule alarm, whose silence is the failure. A 5xx, error or throttle of `ingest` SHALL alarm only when it repeats in a second hour, because the redelivery heals the first; a failed scheduled run of `api` and an abandoned delivery SHALL alarm at once. The topic's policy SHALL let only this account's alarms publish and SHALL require TLS, and it SHALL NOT use a customer-managed key. Each alarm's description SHALL say in plain words what broke and what to look at.
9. THE table SHALL be restorable to any second of the past 35 days, to a new table, and the infrastructure README SHALL document the restore.
10. AFTER every deploy, a final workflow job SHALL fail the run unless: the site answers 200 with the expected title; `GET /auth/login` redirects to GitHub's authorize page with a `client_id`; an unauthenticated `GET /me` answers 401; an unsigned `POST` to the ingest URL answers 401; and a badge on the badge domain answers 200 with an SVG. It SHALL retry with a backoff, print names and statuses only, take every address from a stack output or a repository variable, and need no AWS credentials or secret.

### Requirement 13: Export and deletion

**User Story:** As a player, I want to export or delete everything in one click, so that I stay in control of my data.

#### Acceptance Criteria

1. WHEN the player requests export THEN the api service SHALL return a JSON document containing every item under their `USER#` partition and every PR record the player's id is on: the shared facts, only the player's own reviews and inline comment counts, and "you" or "someone else" in place of every id; no other person's id SHALL appear.
2. WHEN the player confirms deletion THEN the api service SHALL delete every `USER#` item; delete any PR record, its reviews and pointers when no other person is on it; and otherwise replace the player's id on the PR record with a neutral value that matches no account, and remove the player's own reviews and comment records. The deletion SHALL find the records through the player's pointers and, for older records, through their Combat Log rows, SHALL be safe to repeat, SHALL not restore the id when an event arrives during it, and the next login SHALL create a fresh level-1 character.
3. THE Privacy page SHALL state in plain language: no code is requested, and titles, comment text and diffs that arrive with a notification are dropped before anything is saved; counts and timestamps only; export and delete are available; activity from people who have not signed in is discarded, apart from their numeric id on a pull request a signed-in player is on; the game is not a performance-review tool.
4. THE Privacy page and PRIVACY.md SHALL, in the same words, say who is responsible for the service, the legal reasons for processing, that data is processed in the United States under the provider's standard terms, the retention periods of Requirement 3.8, how export and deletion work, what the Combat Log shows for a private repository, and the right to complain to a data protection authority.

### Requirement 15: Supplies and Expeditions

**User Story:** As a player, I want my work to produce supplies that I spend sending my character on timed expeditions, so that there is something happening while I'm away and a reason to come back tomorrow.

#### Acceptance Criteria

1. WHEN an event is scored THEN the system SHALL bank supplies per game-design.md §6.1 (Ore, Timber, Lore, Ink, Provisions, Flux) with no cap and no decay.
2. THE system SHALL allow the player to send the character on one expedition at a time to an unlocked region for 4, 12, 24 or 48 hours, paying Provisions 1/2/4/6; the 4-hour Forage SHALL always be available free.
3. THE system SHALL unlock regions by Renown per game-design.md §6.2 (Koko Woods 0, Crossroads of Wix 2, Orrl Falls 5, Silverhall 9, Koko Deep Woods 14, Mazu Deep 20, Quu Spire 28, The Garbage Collector 38).
4. WHEN an expedition is sent THEN the api service SHALL store a seed on the `EXPEDITION#` item and SHALL roll loot from that seed on collection, so repeated requests return identical loot.
5. WHEN an expedition's return time passes THEN the character SHALL be shown as returned with uncollected loot; collection SHALL be an explicit player action and SHALL never expire.
6. THE system SHALL NOT auto-send expeditions, except the single onboarding expedition to Koko Woods after the first scored event.
7. THE loot tables SHALL yield per expedition 3 to 6 items from materials, gear for the region's lean slot, Charm packs, pets (rare) and region uniques (very rare), with longer durations yielding more items at diminishing rates per Provision.
8. AN expedition in progress SHALL NOT block or alter scoring of real events.

### Requirement 16: Forge, gear and pets

**User Story:** As a player, I want to turn supplies into gear that changes how my character looks and slightly how it scores, so that my build is visible.

#### Acceptance Criteria

1. THE system SHALL provide five gear slots (Weapon, Body, Cape, Trinket, Pet) with tiers and Power contributions per game-design.md §7.1, a full-set bonus of +0.25, and one optional affix per piece from Keen, Stout, Quick, Lucky, Hoarder.
2. THE system SHALL provide three Town stations (Forge, Loom, Scriptorium) that each run one job at a time with the durations and inputs in game-design.md §7.2; finished jobs SHALL wait for collection without loss.
3. THE Scriptorium SHALL apply affixes using Flux and SHALL name Reclaimed uniques with a generated "former owner" string drawn from a curated list, never from real GitHub logins.
4. WHEN gear is equipped THEN the character sprite SHALL show it: the body in the palette of the body piece's tier (the highest tier among the other worn pieces when there is no body piece, and the level's tier when nothing is worn), the cape in the dyed or natural cloth colour, the weapon in the hand in a shape that differs by weapon and a colour by tier, a small trinket at the belt, neck or shoulder, and the pet standing beside; the Vocation SHALL show as one small mark on the head that never covers the gear; and the scorer SHALL include the gear's Power contribution for subsequent events only. A piece the client has no art for SHALL draw as a plain stand-in and never an error. WHERE the hero is not decoration (Town and Character) its accessible name SHALL say in words what is worn.
5. THE system SHALL implement at least six pets with one small passive each per game-design.md §7.3; pet passives SHALL never grant XP or gold directly.
6. THE station upgrades (Bellows, Dyes, Index) SHALL be purchasable once each with the listed supplies.

### Requirement 17: Feats

**User Story:** As a player, I want achievements that measure the scale and craft of my real work and reward me with gear and titles I can show, so that the game reflects what I am proud of.

#### Acceptance Criteria

1. THE system SHALL implement the Feats in game-design.md §8.2 (at least the 40 marked for v1 in tasks.md) as `{id, name, hidden, hint, condition, reward}` evaluated on every scored event against rolling counters (30-day window, lifetime, per-repo first-merge dates, local-time buckets).
2. THE Scale Feats SHALL count only merged PRs that received at least one approval from a different human account.
3. THE Feat rewards SHALL be titles, unique gear or pets, and for designated Feats a +0.1 Power Feat bonus capped at +0.5 in total; Feats SHALL never grant gold or XP.
4. WHEN a Feat unlocks THEN the system SHALL write a `FEAT#` item recording the unlocking event id, and the client SHALL show a persistent banner until dismissed.
5. THE client SHALL show visible Feats with progress bars, hidden Feats as "???" with their hint, and SHALL allow the player to pin up to three Feats to the character sheet and badge.
6. THE Feats SHALL count only activity after character creation; backfilled history SHALL never unlock a Feat.
7. THE badge (Requirement 11) SHALL additionally render the pinned Feats' icons.

### Requirement 18: Quality and repository

**User Story:** As the operator, I want the project public and verifiable, so that colleagues can audit the scorer and the App's permissions.

#### Acceptance Criteria

1. THE repository SHALL be a single pnpm workspace with packages `shared`, `backend`, `client`, `infra`, all TypeScript strict.
2. THE CI SHALL run `pnpm lint`, `pnpm test` and `pnpm build` on every pull request and SHALL fail on coverage below the thresholds in Requirement 4.10.
3. THE backend handlers SHALL be covered by fixture-driven integration tests against DynamoDB in the AWS Emulator (no Docker, no AWS account) using recorded GitHub webhook payloads.
4. THE repository SHALL be MIT licensed and its README SHALL link the App manifest, the scorer, Privacy and Terms.
