# Intent — MergeScape launch

Drawn from A's request of 2026-12-22, the project instructions and
`.kiro/specs/mergescape/`. A was away when this was written, so answers inferred
rather than stated are listed under Open.

## Outcome

A developer signs in with GitHub, keeps doing their normal pull request work,
and finds a character that has grown from it each time they open the tab.

## Why now

The v1 code merged on 2026-12-14 and nobody has played it. A wants it live now
so they can start using and testing it on their own repositories.

## Done means

- A opens the live site, signs in, installs the App, and sees a real merge
  become XP in the Combat Log within seconds.
- A normal first week of work reaches the Boss act, and every visit ends with
  something set in motion.
- Any player can explain any XP number they see from what the page shows.
- Any player can export or delete everything held about them without asking.
- It runs unattended at close to $0 a month, and A hears about it when it breaks.

## Non-goals

- Leaderboards, guilds, notifications, email, mobile apps.
- Real-money purchases of any kind.
- A manager view, or any use as a performance measure.
- Scoring activity from before the character existed.

## Constraints

- One product: a browser game, solo character, private by default. The README
  badge is the only public surface.
- The first player is A. Anyone with a GitHub account can sign in; there is no
  invite gate and no marketing push.
- The GitHub App is read-only with the fewest permissions that work.
- Store only the metadata scoring needs. Never code, pull request titles, or
  comment text.
- Analytics stay off until the player consents.
- No revenue, on launch day or later.
- AWS stays minimal and as close to free as possible.
- Rewards never encourage bad engineering: no rewarding rubber-stamp reviews, no
  penalty for closing a pull request.
- Bosses are parody archetypes and never use real names. No poker terms.
- Real work is the only source of XP. Nothing decays, expires, or punishes
  absence.

## Open

- Non-blocking: is launch only A for a while, or public on day one? Assumed: live
  for A first, on a site that is safe for a stranger to use.
- Non-blocking: which country's privacy law sets the bar? Assumed: a visitor from
  the EU or UK can arrive on day one.
