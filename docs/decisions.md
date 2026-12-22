# Decisions

Short records of implementation choices that `.kiro/specs/mergescape/` left open or that task 1 had to make.

## Client framework: Svelte 5 + Vite

Chosen from the open choices in `research.md` section 8, item 1. The client has ten screens that share state and components, which suits Svelte's component model and runes better than hand-rolled DOM code. Vite is the standard build tool for it and produces the static bundle GitHub Pages serves. The client is TypeScript, targets ES2022, uses a minimal hash router (hash routes need no server rewrites on GitHub Pages) and is type-checked with `svelte-check`. Not to be revisited.

## Infrastructure: AWS CDK, replacing SAM (task 25)

Tasks 5 and 19 built the stack as one SAM template and recorded "SAM stays; CDK was considered and not adopted". Task 25 reverses that: **the stack is a CDK v2 app in TypeScript (`packages/infra`: `bin/mergescape.ts`, `lib/mergescape-stack.ts`), with the same resources and the same IAM as the template had.** It deploys with `cdk deploy` from `deploy.yml`. Why:

- **The landing zone grants deploys only through CDK bootstrap roles.** The owner's AWS organization is managed by a landing zone. Every app gets its own account, CDK-bootstrapped in us-east-1 with the default qualifier `hnb659fds`, and GitHub Actions can assume only `lz-<app>-deploy` in the Infrastructure account, whose single permission is `sts:AssumeRole` on the `cdk-hnb659fds-*` roles of that app's account. `sam deploy` needs CloudFormation, S3, IAM, Lambda, DynamoDB, CloudFront and Budgets rights in the target account, which no role in that setup has; `cdk deploy` works entirely through the bootstrap roles.
- **The owner's other projects are CDK.** One toolchain and one set of conventions. `aws-cdk-lib`, `aws-cdk` and `constructs` are pinned to the versions the landing zone pins (2.270.0, 2.1142.0, 10.8.1), so the CLI matches the version of the bootstrap template.

The reasons for SAM, revisited:

- **Two functions and one table.** Still a small stack, and the stack file is about as long as the template was (a few hundred lines). The typed constructs catch a misspelled property at `tsc` time instead of at deploy time.
- **Validation with no AWS access.** Kept. `cdk synth --no-lookups` needs no credentials, `cfn-lint` and `checkov` read the synthesized template, and `aws-cdk-lib/assertions` tests replace `validate.mjs`. They are stronger: they see exactly what CloudFormation receives, including the roles and permissions CDK generates, and a committed snapshot shows every change to the template in review.
- **No bootstrap stack.** No longer a cost: the landing zone bootstraps the accounts, and the bootstrap roles are what shrink the deploy role from "manage the stack's resources" to `sts:AssumeRole`. A self-hoster outside the landing zone runs `cdk bootstrap` once (documented).
- **esbuild bundling is built in.** `NodejsFunction` runs the same esbuild with the same settings (minified, no source map, `node22`, everything bundled, the AWS SDK too); a test checks the command and the bundles.

Choices inside the CDK app:

- **Region.** `us-east-1`: the landing zone declares the Mergescape account for that region only and its bootstrap StackSet covers it (the guardrails would also allow `us-west-2`; CloudFront and Budgets are global). The SAM stack defaulted to `us-east-1` too.
- **Context, not CloudFormation parameters.** `accountId`, `region`, `pagesOrigin`, `alertEmail`, `stage`, `ssmPrefix` and `clientBasePath` come from `cdk.json` defaults and `-c` overrides, validated with the patterns the SAM parameters had. Defaults for `pagesOrigin` and `alertEmail` are placeholders so that `cdk synth` works with no `-c`; once an account is set, which is a deploy, the stack refuses them.
- **The account id is a repository variable** (`AWS_ACCOUNT_ID`) because the account does not exist until the landing zone vends it. `deploy.yml` skips the stack job while it is empty. `AWS_DEPLOY_ROLE_ARN` is gone as a required variable (the role is the landing zone's `lz-mergescape-deploy`) and stays as an optional override for a fork that brings its own role.
- **Same resources.** `AWS::CDK::Metadata` is switched off so that the template holds nothing the SAM one did not; the log groups are still deleted with the stack and the table is still `RETAIN` (CDK's own default for log groups is retain). The only parameter is CDK's `BootstrapVersion`.
- **Function URLs** get both permissions AWS now requires for auth NONE (`lambda:InvokeFunctionUrl` and `lambda:InvokeFunction` with `InvokedViaFunctionUrl`); SAM's version of this was implicit.
- **Output** goes to `packages/infra/dist/cdk.out`, a directory that git, ESLint and Prettier already ignore.
- **Lint.** `checkov` now sees the Function URLs as `AWS::Lambda::Url` and flags auth NONE (`CKV_AWS_258`), which the design requires (HMAC on ingest, JWT and an Origin check on api); it joins the skip list of nine, each entry explained in `.checkov.yaml`. `cfn-lint` ignores `W3005`, the redundant `DependsOn` that CDK writes on every function.
- **The spec text** said "SAM template" in Requirement 12.1 and tasks 5 and 6, describing the v0 plan. Task 24 rewrote those to say "one CDK stack"; the history stays here and in tasks 5 and 25.

Revisit if the stack grows (guild raids in v2 add queues and more functions): CDK is already the right tool for that.

## Feel and content (task 24)

- **Sound is synthesised, not sampled.** The tasks asked for nine samples "generated or CC0". Generating them in the browser with the Web Audio API (`client/src/lib/sound.ts`) means no audio files to ship, license or attribute, no extra request, and sounds that are plain data a test can measure (each under a second and a half, quiet, oscillators only). The cost is a plainer timbre than recorded samples. Sound is off by default; the preference is `sound` in the existing consent store (`mergescape.consent`), never inferred from the browser, so reduced motion does not turn it on. No `AudioContext` exists while it is off, and nothing plays before a gesture.
- **One cue per moment, plus four.** The ticker (a tick per term, climbing), level-up, loot flip, loot glint (rare cards), Feat unlock, Mogul reveal, shop purchase, act clear and expedition return are the nine. Under reduced motion the ticker and the loot reveal give one cue instead of a sequence, since their animation is one fade.
- **The three new Charms and two new Pledges** (Whetstone, Familiar Path, Long Lens; Fine Comb, Well Reviewed) were chosen to reach the v1 budget of 12 and 8 while passing the section 8.3 audit; docs/content-inventory.md says what each rewards and why none can be farmed. A Charm for reviews of week-old PRs was dropped because it would reward sitting on a review.
- **A player can hide the public badge.** `badge_public` lives on the profile (absent means public), is projected on GSI1 so the badge reads it in the same single query, and a hidden badge is the very SVG an unknown login gets, so the badge cannot be used to tell whether an account exists. It is set with `POST /settings` through the existing depth-mutation path, so it has the same week lock and replay protection as the other writes. DynamoDB cannot change a deployed index's projection in place, so an account that already has the table needs the index dropped and re-created in two deploys; the new CDK stack is meant for a fresh account.
- **Onboarding was measured, not changed.** Fixture weeks run through the real rules show a modest first week clears the Scout and the Raid and reaches the Boss act (and clears it in 5 of 6 Mogul draws), and the Boss falls by week 2 for every draw. No constant moved. Game-design.md sections 2 and 10 disagree about whether the first Renown is in week 1 or week 2; the numbers and the options are in docs/content-inventory.md for the owner to settle.

## Gameplay loop pass (2026-12-22)

Six rule changes, made before anyone has played, so there is no data to migrate:

- Act targets follow past work (XP before Zone) instead of past XP, at 40%, 65% and 90% of the base.
- A Boss-act Mogul's modifier is on for the whole Boss fight, from the moment the Raid clears, instead of on fixed weekdays.
- The Zone exponent is 1.25 (1.30 with Overclock), down from 1.6 (1.65).
- The Tidy Pledge counts self-merged PRs.
- Regions open at Renown 0, 2, 5, 9, 14, 20, 28 and 38.
- Oracle only reveals next week's Boss, a new character's first Mogul is never The Founder, and the first Boss may fall in week 1.

Two fixes in the same change bring the code back to game-design.md: a new character's first scored event now grants the free Common Charm (sections 2 and 10), and a missed week pauses the weekly streak instead of resetting it (pillar 4).

Why the rules changed: the Boss went from being beaten in about 90% of early weeks to about 24 to 38% of later ones; four Moguls' twists usually came after the win; levels came about four times too fast; and solo players could finish no starter Pledge.

The Zone exponent should not change once people have levels.

## What a player wears shows on the character (2026-12-22)

- **One composer, one component.** `heroArt` in `client/src/lib/hero.ts` builds the hero from layers and `Hero.svelte` draws it on Town, Character (header and tier ladder), Expedition, Landing, the Combat Log and the Shop keeper. The old `hero` and `hero-asleep` sprites in the sheet are gone, so there is no second path. `paintLayers` in `sprites.ts` is the one painter for every sprite.
- **The body takes the body piece's tier.** With no body piece it falls back to the highest tier among the other worn pieces (as before, except that the pet no longer counts: it stands beside the hero now), and with nothing worn to the level's tier. A weapon or cape of a higher tier no longer recolours a lower-tier body.
- **The hand holds a real weapon.** The three crafted shapes (dagger, sword, greatsword) are drawn for the hand, and so is a shape for each of the six named unique weapons (sprig, pickaxe, plumb on a pole, pen, scalpel, three-bladed axe). Colours come from the same palette as the icon, so a piece is the same colours in the satchel and in the hand. With no weapon the hand keeps the plain staff the hero always had, so a bare hero is pixel for pixel what it was.
- **Pets are redrawn at 8 pixels** so they stand beside the hero at the hero's own pixel size; the canvas is 24 wide with a pet and 16 without. Nothing else is scaled. The five Feat pets that had no art got one for the same reason.
- **Vocation marks are on the head, in colours of their own.** design.md used to say the Vocation changes the held item; the hand now belongs to the weapon, so the Vocation is a mark on the head rows and nothing else is drawn there. Journeyman has a mark too (a cloth band), so a player with no Vocation yet is not special-cased; a caller that passes no Vocation, such as the tier ladder, draws none.
- **Unknown things never throw.** An unknown weapon is a Leather dagger, an unknown trinket a belt charm, an unknown pet a round critter, an unknown Vocation no mark, an unknown tier palette Rags.
- **The cape takes its colour from the piece.** A dye still wins; without one the cape is the cloth colour of the piece's sprite, so a Hermit's Hood is green-brown instead of Leather brown.
- **Reclaimed gear's light tone is brighter** (`#9470c8`) so it reads against the dark scenes.

## Other choices made in task 1

- **TypeScript 5.9, not 7.** `tasks.md` specifies TypeScript 5.x. `typescript-eslint` also only supports TypeScript below 6.1. Revisit when that range widens.
- **`tsconfig.base.json` with `strict`.** Every package extends it. Backend targets ES2023 (the language level of Node 22); client targets ES2022 with DOM libraries. Module resolution is `Bundler` everywhere because esbuild (Lambda) and Vite (client) bundle all code.
- **`shared` is consumed as TypeScript source.** Its `exports` point at `src/index.ts`, so `typecheck` and `test` need no prior build and Vite, esbuild and Vitest compile it where it is imported.
- **`build` is a compile check for `shared`, `backend` and `infra`.** It runs `tsc --noEmit` over production sources only (tests excluded). Lambda bundles are produced by CDK's `NodejsFunction` (esbuild) when the stack is synthesized (task 25); the client build is `vite build`.
- **Pinned versions live in one place.** `pnpm-workspace.yaml` has a `catalog:` of exact versions that every `package.json` references.
- **Svelte files are type-checked, linted and format-checked.** `svelte-check` types them, `eslint-plugin-svelte` lints them and `prettier-plugin-svelte` formats them (added in task 9, pinned in the catalog). Task 1 had left both plugins out to keep dependencies minimal until real components existed.
- **`@eslint/js`** is the only dependency beyond the agreed list. It supplies ESLint's recommended rule set for the flat config.

## Backend tests on the AWS Emulator (2026-12-22)

Requirement 18.3 asks for the backend tests to run against a real DynamoDB. They run against the AWS Emulator, not DynamoDB Local: it is a native program, so nobody needs Docker or Java, and it behaves more like the service (it enforces throughput, item size and TTL).

- **One suite, two ways to run it.** `FakeDynamo` stays, so `pnpm test` works anywhere. With the emulator running, each call goes to both, the handlers get the emulator's answer, and any difference fails the test. That tests the handlers on DynamoDB and proves the stand-in for the runs without it. The first run found the stand-in wrong about full pages, 1 MB pages, item size, index key types and undefined attributes.
- **The table comes from the CDK template snapshot**, with two changes: high capacity, because the emulator throttles at the stack's 5 units, and no TTL, because it expires items by the real clock while the tests' clock is a fixed week.
- **Tests on fake timers get the stand-in's answers**, and the emulator's are compared afterwards, because a real socket does not wait for a simulated clock.
- **CI pins the version and SHA-256**, and runs it with telemetry off.

Calls go to the emulator one at a time, in the order the stand-in took them, so races are tested as interleaved requests, not as simultaneous writes inside DynamoDB.

## Release readiness (task 19)

- **Coverage is enforced from the root.** Under Vitest projects the coverage options are root-level only, so `vitest.config.ts` has glob-scoped thresholds per package and `pnpm test` runs with `--coverage`. Floors: `shared` 95 % lines and 100 % branches on `score.ts` (Requirement 4.10), `backend` 90 % lines, `client` 90 % lines. They sit a few points under the numbers at the time of writing so a real drop fails CI without blocking small changes; raise them as the packages grow.
- **Release checks that span packages live in `packages/infra/test/`.** They build the client and compare its CSP meta tag with Requirement 12.6, check the App manifest against Requirement 1.1 and check that the README links what Requirement 18.4 asks for.
- **`installation` and `installation_repositories` are not in the manifest's `default_events`.** GitHub delivers both to every App and does not let an App subscribe to them, so the manifest lists the three pull request events and the README says the App receives five.
- **`clientBasePath` is a stack setting** (a template parameter, `ClientBasePath`, until task 25; now a CDK context value). The api redirects the browser to the client after sign-in, and a Pages project site lives under `/<repository>/`, so the path must reach the Lambda. `deploy.yml` derives it from the repository name unless the variable `CLIENT_BASE_PATH` is set.
- **Checkov runs with a skip list** in `packages/infra/.checkov.yaml`, each entry a known gap that costs money or does not apply (see the file). Since task 25 both linters read the template that `cdk synth` writes, and cfn-lint ignores one warning (see the infrastructure decision above).

## Ops safety: redelivery, alerts, backups, post-deploy check (task 26)

- **Redelivery runs in the `api` function, hourly.** GitHub never retries a failed webhook delivery, and a timeout or a throttle on `ingest` would lose that activity. A scheduled input `{"action":"redeliver"}` (recognised only without a `requestContext`, like the rollover) lists the App's deliveries and asks for the ones a retry can fix. It authenticates as the App with an RS256 JWT built from `node:crypto` (no new dependency), `iss` the client id (GitHub accepts it), and needs no new IAM or GitHub permission: `GET /app/hook/deliveries` and `POST .../attempts` are App-level and take only the JWT. The details (66-hour look-back, 5 attempts, 20 a run, 5 minutes of age, the page limit and the GUID whose first attempt was not read) are in `redeliver.ts` and design.md section 9.
- **Delivery ids are kept as strings.** An id can exceed 2^53, which `JSON.parse` rounds. The list is read as text and the `"id"` values are quoted before parsing, and the id goes into the redeliver URL only if it is digits.
- **A late event is scored at its arrival, not at the time in its payload.** `processDelivery` reads the handler clock for the scorer, the daily caps, the act window, the week of the run and the Combat Log row. A delivery redelivered after midnight UTC, or after the Monday rollover, therefore counts toward the new day or week. This was found while checking the redelivery and left alone: changing it is a scoring decision (it needs the payload's time for each event kind and a rule for events older than the open week).
- **Alarms are single-metric, nine of them.** CloudWatch's free allowance is 10 alarm metrics and an alarm on a metric math expression is billed for each metric in it. The handlers catch errors and answer 500, so the Lambda `Errors` metric misses them: each function also gets an alarm on the Function URL's `Url5xxCount`. The table alarm uses `WriteThrottleEvents` (one dimension, the table) so that one alarm covers every operation. The ingest alarms need a second hour with the failure, because the hourly redelivery heals the first; a failed `api` run and an abandoned delivery alarm at once. The abandoned delivery is counted once, in the run after its last attempt, so its alarm ends by itself.
- **The schedule alarm e-mails on `INSUFFICIENT_DATA`.** A rule that is gone or disabled emits no `Invocations` metric, and an alarm that treats missing data as breaching would also fire on a new stack before the first run. So it treats missing data as missing and sends its e-mail on that state.
- **The alert topic has no key of its own.** The AWS managed SNS key cannot be used (CloudWatch alarms cannot publish to a topic it encrypts) and a customer-managed key costs about 1 USD a month. `CKV_AWS_26` is skipped in `.checkov.yaml`. `CKV_AWS_28` (point-in-time recovery) is no longer skipped: recovery is on, 35 days, and costs about 0.20 USD per GB-month.
- **The post-deploy check is a plain Node script** (`packages/infra/scripts/verify-deploy.mjs`, run by the `verify` job of `deploy.yml` with no install, no AWS credentials, no secret). Its addresses are job outputs and repository variables, never constants. `GET /me` is sent with the Pages origin because the api checks `Origin` before the token. It prints names and statuses only.
