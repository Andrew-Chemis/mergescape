# MergeScape launch tracker

This spec tracks launch work and designs nothing. The outcome is in
[intent.md](../mergescape-prfaq/intent.md), and the evidence for each item is in
[gap-analysis.md](../mergescape-prfaq/gap-analysis.md). Items marked "child spec"
need a design first.

State on 2026-12-22: a ticked item is merged and live.

## Wave 1: A can play, and it is safe to leave running

- [ ] 1. Register the GitHub App and store its secrets (F-02, F-45, F-03)
  - Manual: operator. Direct: add a return address to the App settings.
  - Registered and in use. Left, manual: set the Setup URL to `https://mergescape.dev/`
- [ ] 2. Prove sign-in, install, merge and review on the live site, then automate it (F-61)
  - Direct
  - Partly done: PR 23 checks every deploy; a real pull request scored on the live site on 2026-12-22. An automated run through a real merge and review is not built
- [x] 3. Merge the scan's fixes for lost bursts, leaking limits and the free pack (F-09, F-15, F-23)
  - Direct
  - Done: PRs 19, 21 and 22
- [x] 4. Alert the operator on errors, throttling and a failed rollover (F-58)
  - Direct
  - Done: PR 23. Manual: confirm the AWS subscription e-mail
- [x] 5. Ask GitHub to resend failed deliveries on a schedule (F-57)
  - Child spec
  - Done: PR 23
- [x] 6. Show true connection status, and refresh installs without signing in again (F-42)
  - Child spec
  - Done: PRs 25 and 27: refreshing still goes through GitHub sign-in
- [x] 7. Grant the free Charm on the first scored event (F-06)
  - Direct, in the gameplay change
  - Done: PR 20
- [x] 8. Stop a missed week resetting the streak, and ease targets after a week off (F-19, F-21)
  - Direct, in the gameplay change
  - Done: PR 20
- [x] 9. Make Hot Potato require a comment (F-15)
  - Direct, once A agrees
  - Done: PR 20
- [x] 10. Turn on point-in-time recovery (F-60)
  - Direct
  - Done: PR 23. A restore has not been rehearsed

## Wave 2: a stranger can use it

- [x] 11. Make deletion, download and the privacy wording agree (F-41, F-40, F-48)
  - Child spec
  - Done: PR 25
- [x] 12. Fill in the Terms (F-49)
  - Manual: governing law
  - Done: PR 25
- [x] 13. Show the badge with text to copy, and settle its default (F-37, F-52)
  - Direct
  - Done: PRs 25 and 27
- [x] 14. Add a help page, a private contact, and links to the source and scoring rules (F-54, F-55, F-65)
  - Direct. Manual: contact address
  - Done: PR 27. Manual: the mailbox for the contact address
- [x] 15. Add a page for administrators and a waiting-for-approval state (F-50, F-08)
  - Direct
  - Done: PR 27
- [x] 16. Show a notice when the game is unreachable during play (F-56)
  - Direct
  - Done: PR 27
- [ ] 17. Turn on private vulnerability reporting (F-53)
  - Manual: operator
- [x] 18. Say on the landing page that the game is free and open source (F-07)
  - Direct
  - Done: PR 27

## Wave 3: it plays better

- [x] 19. Decide how reviews should pay against merges (F-14)
  - Child spec, once A decides
  - Settled by A: approval points stay at 40
- [x] 20. Explain events that score zero (F-16)
  - Direct
  - Done: PR 25
- [x] 21. Show a summary of last week (F-25)
  - Direct
  - Done: PR 25
- [x] 22. Shorten the wait for a new fight, or reword the promise (F-10)
  - Direct
  - Done: PR 25: updates every 15 seconds
- [x] 23. Fix the install prompt, watching message and equip prompt (F-04, F-05, F-29)
  - Direct
  - Done: PR 27
- [x] 24. Check every screen in a phone-sized browser (F-62)
  - Direct
  - Done: PR 27
- [x] 25. Make builds look different on the character (F-30, F-34)
  - Child spec
  - Done: PR 24
- [x] 26. Let players sell a Charm while the shop is closed (F-33)
  - Direct
  - Done: PR 25

## After launch

- [ ] 27. New content, import, and a balance review from real play (F-35, F-67, F-68)
  - Child spec

## Upkeep

- [ ] 28. Set the `ingest` concurrency cap from a real burst test (F-59)
  - Direct
- [ ] 29. Close PR 4, rebase the Dependabot pull requests, and settle `SPEC.md` against `design.md`
  - Direct
