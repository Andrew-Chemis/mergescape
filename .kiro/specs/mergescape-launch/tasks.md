# MergeScape launch tracker

This spec tracks launch work and designs nothing. The outcome is in
[intent.md](../mergescape-prfaq/intent.md), and the evidence for each item is in
[gap-analysis.md](../mergescape-prfaq/gap-analysis.md). Items marked "child spec"
need a design first.

## Wave 1: A can play, and it is safe to leave running

- [ ] 1. Register the GitHub App and store its secrets (F-02, F-45, F-03)
  - Manual: operator. Direct: add a return address to the App settings.
- [ ] 2. Prove sign-in, install, merge and review on the live site, then automate it (F-61)
  - Direct
- [ ] 3. Alert the operator on errors, throttling and a failed rollover (F-58)
  - Direct
- [ ] 4. Ask GitHub to resend failed deliveries on a schedule (F-57)
  - Child spec
- [ ] 5. Show true connection status, and refresh installs without signing in again (F-42)
  - Child spec
- [ ] 6. Grant the free Charm on the first scored event (F-06)
  - Direct, in the gameplay change
- [ ] 7. Stop a missed week resetting the streak, and ease targets after a week off (F-19, F-21)
  - Direct, in the gameplay change
- [ ] 8. Make Hot Potato require a comment (F-15)
  - Direct, once A agrees
- [ ] 9. Turn on point-in-time recovery (F-60)
  - Direct

## Wave 2: a stranger can use it

- [ ] 10. Make deletion, download and the privacy wording agree (F-41, F-40, F-48)
  - Child spec
- [ ] 11. Fill in the Terms (F-49)
  - Manual: governing law
- [ ] 12. Show the badge with text to copy, and settle its default (F-37, F-52)
  - Direct
- [ ] 13. Add a help page, a private contact, and links to the source and scoring rules (F-54, F-55, F-65)
  - Direct. Manual: contact address
- [ ] 14. Add a page for administrators and a waiting-for-approval state (F-50, F-08)
  - Direct
- [ ] 15. Show a notice when the game is unreachable during play (F-56)
  - Direct
- [ ] 16. Turn on private vulnerability reporting (F-53)
  - Manual: operator
- [ ] 17. Say on the landing page that the game is free and open source (F-07)
  - Direct

## Wave 3: it plays better

- [ ] 18. Decide how reviews should pay against merges (F-14)
  - Child spec, once A decides
- [ ] 19. Explain events that score zero (F-16)
  - Direct
- [ ] 20. Show a summary of last week (F-25)
  - Direct
- [ ] 21. Shorten the wait for a new fight, or reword the promise (F-10)
  - Direct
- [ ] 22. Fix the install prompt, watching message and equip prompt (F-04, F-05, F-29)
  - Direct
- [ ] 23. Check every screen in a phone-sized browser (F-62)
  - Direct
- [ ] 24. Make builds look different on the character (F-30, F-34)
  - Child spec
- [ ] 25. Let players sell a Charm while the shop is closed (F-33)
  - Direct

## After launch

- [ ] 26. New content, import, and a balance review from real play (F-35, F-67, F-68)
  - Child spec

## Upkeep

- [ ] 27. Close PR 4, rebase the Dependabot pull requests, and settle `SPEC.md` against `design.md`
  - Direct
