# CLAUDE.md

Mergescape is a browser idle RPG whose characters grow only from real GitHub pull-request and review activity. It is a public repository, run by one person, on close to zero AWS spend.

## Where things are written down

- `.kiro/specs/mergescape/` is the source of truth for what the game does. `game-design.md` wins where the files disagree. `tasks.md` is mostly a record of finished work, so a detail in a ticked task can be superseded by the other files.
- `docs/decisions.md` records implementation choices and why. Add to it when you make one the spec leaves open.
- `docs/api-contract.md` holds the exact shapes the backend and the client share.
- `CONTRIBUTING.md` has the setup, the check commands, the firm rules and the commit format. `packages/infra/README.md` covers deploys.

When a decision changes the game, update every affected spec file and `mocks.html` in the same change. The scoring numbers, the worked examples and the tests that pin them move together.

## How work gets done here

- Plan with Opus. Hand well-defined specs and tasks to Sonnet subagents at high effort, and point each one at the spec files and sections it needs, because it starts without this conversation.
- To finish a code change: run simplify, open a pull request, review it, and fix what the review finds. Lint, typecheck, tests and build must pass in CI before a merge.

## Game design

- Balatro is the model for the shop and the collectible cards only. Its poker words (blind, ante, chips, mult) stay out of the game's copy and code, because the owner found them meaningless in a dungeon; the game's words are Points, Power, Zone, act and Renown.
- Bosses are invented parody archetypes. Real names, likenesses and companies carry legal risk.
- Check every new Charm, Pledge, Feat or boss modifier against the incentive audit in `game-design.md` section 8.3. A reward with any mechanical effect must not favour rubber-stamp reviews, raw volume or working at night (cosmetic jokes about them are fine), and closing a pull request unmerged never costs anything.

## Security and privacy

- The GitHub App stays read-only, with the two permissions in Requirement 1.1.
- Store only the fields in Requirements 3.1 and 3.2, and never log a webhook payload. People install this on private repositories on the strength of that promise.
- Analytics stay off until the player has consented.

## Infrastructure

Use AWS CDK (`packages/infra`) and stay inside the always-free allowances where possible. AWS accounts are requested through the `aws-landing-zone` repository.

## Baton Board

Track work on the Baton board (project `mergescape`) with the `baton` skill from
the `chemis@skills` plugin: `baton take` a card before editing, `baton pass` it
when done. Record anything worth keeping (a win, friction, a bug) in
the owner's Baton field log; a session that cannot reach it leaves the
note as a `baton comment` on the card, prefixed `[field-log]`.
