# Store listings (draft)

Mergescape is a web game first (spec §9). It is installable today as a PWA from
https://mergescape.io ("Add to Home Screen" on iOS, "Install app" on Android and desktop). This
folder holds the copy and assets for store listings if we decide to ship store builds.

## Recommendation

- **Google Play: possible later** as a Trusted Web Activity (TWA) wrapping the PWA, built with
  Bubblewrap. Needs a Play Console developer account (one-time US$25 fee, owner's identity
  verification) and a `/.well-known/assetlinks.json` with the Play signing key's SHA-256
  fingerprint.
- **Apple App Store: not yet.** A wrapper around a website is usually rejected under App Review
  Guideline 4.2 (minimum functionality). Revisit when the app has native value (e.g. push
  notifications for level-ups, widgets). Needs the Apple Developer Program (US$99/year).
- **Sign-in stays GitHub-only.** The character _is_ a GitHub account: webhooks are matched to
  players by numeric GitHub user id (spec §3.3). Google or Apple sign-in would create accounts
  that can never earn XP. If an iOS build ships with GitHub sign-in only, Apple's Guideline 4.8
  (Sign in with Apple) doesn't apply, because GitHub sign-in is required for the app's core
  function.

## Listing copy

- **Name:** Mergescape
- **Short description (≤80):** An idle RPG where you level up by merging and reviewing real PRs.
- **Category:** Games › Role Playing (Play) / Games › Role Playing (App Store)
- **Website:** https://mergescape.io
- **Privacy policy:** https://mergescape.io/#/privacy
- **Support:** https://github.com/Andrew-Chemis/mergescape/issues
- **Content rating:** no violence beyond cartoon pixel combat, no user-generated content, no chat,
  no purchases, no ads.

**Full description**

> Your pull requests are monsters. Your reviews are your sword.
>
> Mergescape is an idle RPG powered by your real code review work. Connect the read-only GitHub
> App to the repos you choose, then work as usual: every merge, review and inline comment arrives
> within seconds and turns into XP, with every number explained (Points × Power × Zone).
>
> Level 1 to 99 on Diablo II's exact experience table. Train four skills: Smithing, Vigilance,
> Oratory and Endurance. Each week is a three-act run with a shop between acts and a parody
> tech-mogul boss at the end.
>
> We never read your code. We store counts and timestamps. Export or delete everything in one
> click. The App can't write to GitHub.

## Data safety answers (Play) / privacy labels (App Store)

| Data                                                                                         | Collected | Linked to user | Purpose                               |
| -------------------------------------------------------------------------------------------- | --------- | -------------- | ------------------------------------- |
| User ids (GitHub numeric id, login)                                                          | Yes       | Yes            | App functionality, account management |
| App activity (PR and review counts, timestamps)                                              | Yes       | Yes            | App functionality                     |
| Everything else (location, contacts, financial, health, messages, photos, files, device ids) | No        | —              | —                                     |

Not shared with third parties, encrypted in transit, deletable by the user in-app.

## Assets

- `icon-1024.png`: 1024×1024 store icon (hero sprite, rune tier).
- Still needed: phone screenshots (1080×1920) of Town, Combat Log and Character once those
  screens exist; a 1024×500 Play feature graphic.
