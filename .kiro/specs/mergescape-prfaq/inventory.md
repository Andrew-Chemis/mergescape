# Inventory, 2026-12-22

What existed on `main` at 3bc8cec, condensed from three read-only passes (server,
client, plans). `gap-analysis.md` holds the graded verdicts and wins on conflict.

## Server

- Working: GitHub sign-in with signed state (`handlers/api.ts:431`), all game
  routes (`api.ts:749`), idempotent mutations, badge, export, delete, weekly
  rollover (`rollover.ts:49`), webhook ingest with signature, size and replay
  checks (`handlers/ingest.ts:55`).
- Activity before first sign-in is dropped (`ingest.ts:172`). Installation access
  is refreshed only at sign-in or by the sender's own install event
  (`ingest.ts:183`, `ingest.ts:752`).
- No alarms, no notification topic, no failure metric (`metrics.ts:6`). Alerts are
  two budget emails (`mergescape-stack.ts:304`).
- No backups (`.checkov.yaml:14`). No rate limit beyond the optional Lambda
  concurrency cap, which deploys leave off (`deploy.yml:25`).

## Client

- Working: every screen, 30-second polling (`session.svelte.ts:96`), sign-in
  errors, expired sessions, export, delete, opt-in sound, reduced motion, phone
  layout.
- Missing: badge address in the UI, favicon, social preview, manifest, any
  browser-level end-to-end test, a notice when polling fails.
- Fonts load from Google (`index.html:14`).

## Plans

- The only unchecked task is 10: deploy, register the App and play it for a week
  (`tasks.md:83`).
- Deferred: importing past activity, issue comments, light theme, timezone setting,
  guild raids, share card, custom domain (`tasks.md:198`).
- `game-design.md` §13 sets success measures that nothing collects.
- `SPEC.md` says it equals `design.md` and no longer does.
- Tasks 5, 11 and 12 state counts the code has since passed.
- The site address was set to an unregistered domain until 2026-12-22, when it moved
  to mergescape.dev.
