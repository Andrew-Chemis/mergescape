# Infrastructure

The whole AWS side of Mergescape is one CDK v2 stack written in TypeScript (Requirement 12): [`lib/mergescape-stack.ts`](lib/mergescape-stack.ts), started by [`bin/mergescape.ts`](bin/mergescape.ts). It replaced the SAM template of tasks 5 and 19 in task 25 with the same resources and the same IAM. At personal scale it runs inside the always-free allowances.

| Resource                                                                        | Construct (logical id prefix)        | Notes                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DynamoDB table `mergescape` (`mergescape-<stage>` when the stage is not `prod`) | `dynamodb.Table` (`Table`)           | PK/SK strings, provisioned 5/5, TTL on `ttl`, `GSI1` on `GSI1PK`/`GSI1SK` (projection INCLUDE, own 5/5), point-in-time recovery with a 35-day window. Retained when the stack is gone.                                                                                        |
| Lambda `ingest` + Function URL (auth NONE)                                      | `NodejsFunction` (`IngestFunction`)  | Node 22, 256 MB, 10 s, reserved concurrency 40 when `reservedConcurrency` is on. GitHub webhook target; the HMAC check is the security.                                                                                                                                       |
| Lambda `api` + Function URL (auth NONE, CORS)                                   | `NodejsFunction` (`ApiFunction`)     | 60 s, reserved concurrency 5 when `reservedConcurrency` is on. CORS allows only the Pages origin. Also runs the Monday 00:05 UTC rollover (`{"action":"rollover"}`) and the hourly webhook redelivery (`{"action":"redeliver"}`).                                             |
| Log groups, 14-day retention                                                    | `logs.LogGroup` (`*LogGroup`)        | `/aws/lambda/mergescape-<stage>-ingest` and `-api`. Deleted with the stack.                                                                                                                                                                                                   |
| EventBridge rule `cron(5 0 ? * MON *)`                                          | `events.Rule` (`RolloverRule`)       | Invokes `api` with `{"action":"rollover"}`.                                                                                                                                                                                                                                   |
| EventBridge rule `rate(1 hour)`                                                 | `events.Rule` (`RedeliverRule`)      | Invokes `api` with `{"action":"redeliver"}`: asks GitHub to redeliver webhook deliveries that failed for a reason a retry can fix. These two rules are the only event sources of either function.                                                                             |
| SNS topic `mergescape-alerts` with an e-mail subscription to `alertEmail`       | `sns.Topic` (`AlertTopic`)           | Only this account's CloudWatch alarms may publish to it, and only over TLS. No customer-managed key.                                                                                                                                                                          |
| Nine CloudWatch alarms                                                          | `cloudwatch.Alarm` (`*Alarm`)        | See "Alerts" below. Never more than 10, the always-free allowance.                                                                                                                                                                                                            |
| CloudFront distribution, cache policy, 404 function                             | `cloudfront.Distribution` (`Badge*`) | Origin is the `api` Function URL. `/badge/*` is cached 6 h (default TTL 21600, max 86400, nothing in the cache key); the origin's own `Cache-Control` wins inside that range, and it sends 5 minutes for the neutral `unranked` badge; every other path is a 404 at the edge. |
| AWS Budgets, 1 USD and 10 USD monthly                                           | `budgets.CfnBudget` (`Budget*Usd`)   | E-mail to `alertEmail` at 100 % of actual spend. Budgets cover the whole AWS account, not only this stack.                                                                                                                                                                    |

Outputs: `TableName`, `IngestUrl` (the GitHub App webhook URL), `ApiUrl` (the client's `VITE_API_ORIGIN`), `BadgeDomain`.

The template has no other resource (CDK's `AWS::CDK::Metadata` is switched off) and one parameter, `BootstrapVersion`, which CDK adds so that CloudFormation refuses to run in an account whose bootstrap stack is too old.

## Alerts

The stack e-mails `alertEmail` through an SNS topic when the game breaks. **AWS sends a subscription confirmation e-mail to that address after the first deploy. Click its "Confirm subscription" link: until then no alert arrives.** The Budgets alerts use the same address but are a separate mechanism and need no confirmation.

Both handlers catch their errors and answer 500, so the Lambda `Errors` metric does not see those requests. The alarms therefore use the Function URL's own `Url5xxCount` (namespace `AWS/Lambda`, dimension `FunctionName`) as well as `Errors` and `Throttles`. Every alarm is one plain metric, because CloudWatch bills an alarm on a metric math expression for each metric in it; nine alarms are one under the 10 that CloudWatch gives for free. Missing data counts as healthy, except for the schedule alarm.

| Alarm (`mergescape-<stage>-` prefix) | Fires when                                                                             | Why that threshold                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ingest-5xx`                         | `Url5xxCount` of `ingest` is 1 or more in each of 2 hours running                      | The hourly redelivery heals a failed webhook. A second hour with the failure means a delivery failed again on its redelivery.                                                                                                                                                                                                             |
| `ingest-errors`                      | `Errors` of `ingest` (a crash or timeout) is 1 or more in each of 2 hours running      | Same reasoning.                                                                                                                                                                                                                                                                                                                           |
| `ingest-throttles`                   | `Throttles` of `ingest` is 1 or more in each of 2 hours running                        | Same reasoning: GitHub got a 429, and the redelivery tries again.                                                                                                                                                                                                                                                                         |
| `api-5xx`                            | `Url5xxCount` of `api` is 3 or more in 15 minutes                                      | Nothing heals a failed player request, but one stray 5xx is not an outage. One page load makes several requests.                                                                                                                                                                                                                          |
| `api-errors`                         | `Errors` of `api` is 1 or more in 5 minutes                                            | Alerts at once. The handler answers 500 itself, so an `Errors` datapoint is a crash or timeout, or a scheduled run that threw: a rollover that failed for a player, or a redelivery run that could not list or redeliver. Lambda retries such a run twice (about 1 and 2 minutes later) and each try counts.                              |
| `api-throttles`                      | `Throttles` of `api` is 5 or more in 15 minutes                                        | A flood, or a concurrency quota that is too low.                                                                                                                                                                                                                                                                                          |
| `table-write-throttles`              | `WriteThrottleEvents` of the table is 20 or more in each of 2 hours running            | The metric has the table name as its only dimension, so one alarm covers every operation (`ThrottledRequests` needs one alarm per operation). The SDK retries throttled writes, so only a sustained shortage alarms. Reads are not alarmed: what throttled reads do to players shows in `api-5xx`.                                        |
| `redelivery-abandoned`               | the `redelivery_abandoned` metric is 1 or more in an hour                              | Alerts at once. A webhook delivery failed five times and will not be tried again. It is counted once, in the run after its fifth attempt, so the alarm ends by itself and the next one alerts again.                                                                                                                                      |
| `redelivery-schedule-missing`        | the `Invocations` metric of the redelivery rule (`AWS/Events`) has no data for 3 hours | The rule is gone, disabled or cannot reach the function. The metric exists only while the rule fires, so this alarm treats missing data as missing and e-mails on its `INSUFFICIENT_DATA` state, not on `ALARM`. A new stack does not alarm before its first run. EventBridge delivers metrics on a best-effort basis, hence three hours. |

Each alarm's description says in plain words what broke and what to look at, and is the body of the e-mail. The topic policy lets only `cloudwatch.amazonaws.com` publish, only for alarms of this account (`aws:SourceAccount` and `aws:SourceArn`), and refuses a publish that is not over TLS. The topic has no customer-managed key (about 1 USD a month); the AWS managed key cannot be used, because CloudWatch alarms cannot publish to a topic that it encrypts. The messages hold an alarm's name and description, never player data. Checkov's `CKV_AWS_26` is skipped for that reason in [`.checkov.yaml`](.checkov.yaml).

The thresholds are constants in the stack (the `Timing` values and the `threshold` of each alarm); change one together with its test.

## Webhook redelivery

GitHub does not retry a webhook delivery that failed (a timeout, a throttle, a 5xx). Every hour the `api` function lists the App's recent deliveries (`GET /app/hook/deliveries`, authenticated as the App with a short-lived RS256 JWT built from the `github-app-private-key` and `github-oauth-client-id` parameters, so it needs no new permission) and asks GitHub to redeliver (`POST /app/hook/deliveries/{id}/attempts`) every GUID that has no success in the look-back, whose latest attempt failed with a timeout, 429 or 5xx, is older than 5 minutes and has fewer than 5 attempts. A redelivery keeps the GUID and the body, and `ingest` dedupes on both for 7 days, so a delivery that was processed before it timed out is not scored twice. GitHub can redeliver only the past 3 days, so the look-back is 66 hours. At most 20 are asked for per run. The run logs event names and counts only and counts `redelivered` and `redelivery_abandoned` through the embedded metrics. See [`backend/src/redeliver.ts`](../backend/src/redeliver.ts).

## Restore the table

The table has point-in-time recovery with the longest window DynamoDB offers, 35 days. A restore always creates a **new** table (the source stays available, and nothing is overwritten). Recovery bills by the size of the table, about 0.20 USD per GB-month, which at personal scale is cents. The table is also retained when the stack is deleted.

The commands below follow the AWS documentation ("Restoring a DynamoDB table to a point in time" in the DynamoDB Developer Guide, and the CLI reference). **They have not been rehearsed against this table:** practise once on a `staging` stage before you need them. Use the landing zone's Admin entitlement for the account (`aws login`), in the stack's region.

```sh
export AWS_REGION=us-east-1   # the stack's region
SOURCE=mergescape             # the table: mergescape-<stage> when the stage is not prod
RESTORED=mergescape-restored  # any new name

# 1. Check that recovery is on and what the window is (EarliestRestorableDateTime, LatestRestorableDateTime).
aws dynamodb describe-continuous-backups --table-name "$SOURCE"

# 2. Restore to a new table: the latest restorable moment (about 5 minutes ago) ...
aws dynamodb restore-table-to-point-in-time \
    --source-table-name "$SOURCE" --target-table-name "$RESTORED" \
    --use-latest-restorable-time
# ... or a moment before the damage, in epoch seconds (the example is 2026-12-20 09:30 UTC).
aws dynamodb restore-table-to-point-in-time \
    --source-table-name "$SOURCE" --target-table-name "$RESTORED" \
    --no-use-latest-restorable-time --restore-date-time 1797759000.0

# 3. Wait until TableStatus is ACTIVE (the time depends on the size of the table and its index).
aws dynamodb describe-table --table-name "$RESTORED"
```

A restore brings back the data, the global secondary index, the provisioned capacity and the encryption settings. It does **not** bring back Time to Live, point-in-time recovery, CloudWatch alarms, tags, IAM policies, auto scaling or stream settings. Turn on what the restored table needs:

```sh
aws dynamodb update-time-to-live --table-name "$RESTORED" \
    --time-to-live-specification Enabled=true,AttributeName=ttl
aws dynamodb update-continuous-backups --table-name "$RESTORED" \
    --point-in-time-recovery-specification PointInTimeRecoveryEnabled=True
```

Then compare and choose:

- **Compare.** Read the same `USER#<id>` partitions (and the `PR#...` and `INSTALL#...` items) in `$RESTORED` and in `$SOURCE`, for example in the DynamoDB console's "Explore items". The restored table is a past state: anything written after the restore point exists only in `$SOURCE`.
- **Copy items back.** This is the way that needs no change to the stack: write the items that were lost or damaged from `$RESTORED` into `$SOURCE` (the console's item editor for a few, a small script with the SDK for many), partition by partition. Do not copy `DELIVERY#...` items back: they are the dedupe records, and an old one would let a delivery that was already processed be scored again.
- **Point the stack at the restored table.** The stack has no setting for this: its table is created by the stack under the fixed name, and `TABLE_NAME` is that table. Using `$RESTORED` would mean changing the stack to import a table by name, which has not been designed or tried. Prefer copying items back.

## IAM

Each function has its own role: the managed `AWSLambdaBasicExecutionRole` (CloudWatch Logs) plus one inline policy with exactly these statements, no wildcard action and no `Resource: "*"`.

| Function | `TableAccess`: DynamoDB on the table and `index/GSI1`                       | `RolloverScan`                             | `ReadSecrets`: SSM                                           | `DecryptSecrets`: KMS                                             |
| -------- | --------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------ | ----------------------------------------------------------------- |
| `ingest` | `GetItem`, `PutItem`, `UpdateItem`, `Query`                                 | none                                       | `GetParameter`, `GetParameters` on `parameter${ssmPrefix}/*` | `Decrypt` on `key/*` only for alias `alias/aws/ssm`, only via SSM |
| `api`    | the same plus `DeleteItem`, `BatchWriteItem` (export and delete everything) | `Scan` on `index/GSI1` only (the rollover) | same                                                         | same                                                              |

The redelivery adds nothing here: it reads the `github-app-private-key` and `github-oauth-client-id` parameters, which the `ReadSecrets` statement of `api` already covers (every parameter under the prefix), and it calls GitHub, not AWS. The alarms, the topic and the second schedule add no statement to either role.

The KMS key ARN has to be a wildcard because the id of the AWS managed key `alias/aws/ssm` is not known at synth time; the two conditions are what narrow it. The secrets must therefore be stored with the default key (omit `--key-id`). The only open principals in the stack are the Function URL permissions (`lambda:InvokeFunctionUrl` and `lambda:InvokeFunction` with `InvokedViaFunctionUrl`), which is what an auth-NONE Function URL is.

## Where it deploys: the landing zone

Mergescape runs in its own AWS account, vended by the owner's landing zone (the `aws-landing-zone` repository), in **us-east-1**: the landing zone declares the account for that region only, and its bootstrap StackSet covers it. The landing zone has already done what this repository used to ask each operator to do:

- It **bootstrapped the account for CDK** in us-east-1 with the default qualifier `hnb659fds`. The bootstrap stack holds the staging bucket `cdk-hnb659fds-assets-<account>-us-east-1` and the roles `cdk-hnb659fds-{deploy,file-publishing,lookup,cfn-exec}-role-<account>-us-east-1`; the deploy and file-publishing roles trust the Infrastructure account's deploy role.
- It created the GitHub OIDC provider and the role **`lz-mergescape-deploy`** in the Infrastructure account (`324404179305`). Its trust requires the `sub` claim `repo:Andrew-Chemis@263069668/mergescape@1451656061:ref:refs/heads/main` (the immutable ids of the owner and of this repository) and the `job_workflow_ref` claim `Andrew-Chemis/mergescape/.github/workflows/deploy.yml@refs/heads/main`, and nothing else. Its only permission is `sts:AssumeRole` on `cdk-hnb659fds-*` roles in the Mergescape account, and the chained sessions CDK gets from it last at most one hour, which is ample for a deploy.

So the workflow holds no AWS permissions of its own and no keys: `cdk deploy` assumes the bootstrap deploy role, uploads the two Lambda bundles through the file-publishing role, and CloudFormation runs as the bootstrap execution role. Two consequences for this repository:

- The workflow file keeps its name and path, and the `stack` job never uses a GitHub `environment` (that would change the `sub` claim and the trust would stop matching).
- The account id is unknown until the landing zone vends the account, so it comes from the repository variable `AWS_ACCOUNT_ID`. The `stack` job is skipped while it is empty, and the stack takes it as the context value `accountId`. Without an account the stack is environment-agnostic: fine for `cdk synth`, but `cdk deploy` would then use the credentials' own account, so never deploy without it.

## Context

Everything configurable is CDK context: defaults in [`cdk.json`](cdk.json), overridden with `-c key=value`. Each value is validated at synth time with the pattern the SAM parameter had. Nothing is looked up in AWS, so `cdk synth` needs no credentials.

| Context          | Default                     | Meaning                                                                                                                                                                    | `deploy.yml` variable                                                              |
| ---------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `accountId`      | empty                       | The account the landing zone vended; empty means environment-agnostic (synth only).                                                                                        | `AWS_ACCOUNT_ID` (required)                                                        |
| `region`         | `us-east-1`                 | Region to deploy to. The landing zone declares the account for `us-east-1` only, so leave it.                                                                              | `AWS_REGION`                                                                       |
| `pagesOrigin`    | `https://example.github.io` | Origin of the Pages site: scheme and host only, **lowercase**. CORS and the handler's Origin check.                                                                        | `PAGES_ORIGIN` (required)                                                          |
| `alertEmail`     | `alerts@example.com`        | Receives the Budgets alerts and the CloudWatch alarms (after the SNS subscription is confirmed).                                                                           | `ALERT_EMAIL` (required)                                                           |
| `clientBasePath` | `/`                         | Path of the client on its Pages origin: `/` for a user site, `/<repository>/` for a project site. The api sends the browser to `pagesOrigin` plus this path after sign-in. | `CLIENT_BASE_PATH` (the workflow works it out from the repository name when empty) |
| `ssmPrefix`      | `/mergescape`               | Prefix of the five SecureString parameters.                                                                                                                                | `SSM_PREFIX`                                                                       |
| `stage`          | `prod`                      | Appears in resource names and `STAGE`. Stack and table are `mergescape` for `prod`, `mergescape-<stage>` otherwise.                                                        | `STAGE`                                                                            |

The two placeholders in `cdk.json` exist so that `cdk synth` and the tests run with no `-c`. When `accountId` is set, which is a deploy, the stack refuses them and asks for real values.

## Secrets: run once per account and region

**The short way.** `node tools/github-app/create.mjs`, run with AWS credentials for the stack's account after the first deploy, registers the GitHub App through GitHub's manifest flow with the live webhook and callback URLs and stores all five parameters without showing them. It opens one page on `localhost:8787`; press its button and confirm on GitHub. It then sets `APP_SLUG`. The rest of this section is the manual way.

Store the five parameters (App private key, webhook secret, client id, client secret, JWT key) as SecureString parameters under the prefix you deploy with (`ssmPrefix`, default `/mergescape`), in the account and region of the stack. They are put by hand with the landing zone's Admin entitlement for the Mergescape account (sign in with `aws login`; it is not an Identity Center permission set), because no pipeline may hold them. The functions read them at cold start and re-read the JWT key every 15 minutes, so rotating needs no redeploy: repeat the command with `--overwrite`.

```sh
SSM_PREFIX=/mergescape          # must equal the ssmPrefix context value
export AWS_REGION=us-east-1     # must equal the region you deploy to
export MSYS_NO_PATHCONV=1       # Git Bash on Windows only: stops it rewriting /mergescape/...

# 1. GitHub App private key (the .pem you generate on the App's settings page)
aws ssm put-parameter --type SecureString --name "$SSM_PREFIX/github-app-private-key" \
  --value file://github-app-private-key.pem

# 2. Webhook secret: generate it here, then paste the same value into the GitHub App's webhook settings
WEBHOOK_SECRET=$(openssl rand -hex 32); echo "$WEBHOOK_SECRET"
aws ssm put-parameter --type SecureString --name "$SSM_PREFIX/github-webhook-secret" \
  --value "$WEBHOOK_SECRET"

# 3. GitHub App client id (App settings page; not secret, but read the same way)
aws ssm put-parameter --type SecureString --name "$SSM_PREFIX/github-oauth-client-id" \
  --value '<client id>'

# 4. GitHub App OAuth client secret (App settings page, "Generate a new client secret")
aws ssm put-parameter --type SecureString --name "$SSM_PREFIX/github-oauth-client-secret" \
  --value '<client secret>'

# 5. Key that signs the session JWTs (HS256)
aws ssm put-parameter --type SecureString --name "$SSM_PREFIX/jwt-key" \
  --value "$(openssl rand -base64 48)"
```

## Deploy walkthrough

1. Have the landing zone vend the Mergescape account (it adds the app to its org config and deploys). It hands back the account id; the account is already CDK-bootstrapped and `lz-mergescape-deploy` can already reach it.
2. Register the GitHub App with the values in [`docs/github-app-manifest.json`](../../docs/github-app-manifest.json) (read-only `Pull requests` and `Metadata`, events `pull_request`, `pull_request_review`, `pull_request_review_comment`; GitHub sends `installation` and `installation_repositories` to every App on its own); note its client id and download the private key. Webhook URL, callback URL and Setup URL come in step 8.
3. Check Service Quotas in the new account (Lambda, Concurrent executions) as described under "Things to know", then run the five `aws ssm put-parameter` commands above, signed in with the Admin entitlement.
4. In the repository set the Actions variables `AWS_ACCOUNT_ID`, `PAGES_ORIGIN` (`https://<owner>.github.io`, all lowercase: both functions compare it with `new URL(origin).origin`, which is lowercase, and fail at cold start on a mismatch, so synthesis rejects an uppercase host and `deploy.yml` lowercases the variable) and `ALERT_EMAIL`. Optional: `AWS_REGION` (default `us-east-1`), `SSM_PREFIX` (`/mergescape`), `STAGE` (`prod`), `CLIENT_BASE_PATH` (the client's path on Pages; the workflow uses `/` for a repository named `<owner>.github.io` and `/<repository>/` otherwise), `APP_SLUG` (the slug of your App, for the install link; default `mergescape`) and `AWS_DEPLOY_ROLE_ARN` (default `arn:aws:iam::324404179305:role/lz-mergescape-deploy`, the landing zone's role; set it only outside the landing zone, see below).
5. In Settings, Pages, set the source to "GitHub Actions".
6. Push to `main`. When the CI workflow has finished successfully for that commit, `.github/workflows/deploy.yml` (triggered by `workflow_run`, and checking out the commit CI tested; it can also be started by hand with `workflow_dispatch`) assumes `lz-mergescape-deploy` through OIDC and runs `cdk deploy --require-approval never --all` with the variables as context. It bundles the two functions with esbuild, publishes the assets, creates or updates the stack, reads the outputs, builds the client with `VITE_API_ORIGIN` taken from `ApiUrl` and `VITE_BADGE_ORIGIN` from `BadgeDomain` and publishes it to Pages (skipped until the client produces `dist/index.html`). A last job, `verify`, then asks the live addresses five questions with [`scripts/verify-deploy.mjs`](scripts/verify-deploy.mjs) and fails the workflow if an answer is wrong (see "Post-deploy check").
7. Read the outputs: the `stack` job's summary lists them, or `aws cloudformation describe-stacks --stack-name mergescape --region us-east-1 --query "Stacks[0].Outputs"`.
8. In the GitHub App set the webhook URL to `IngestUrl`, the user authorization callback URL to `<ApiUrl>auth/callback` and the **Setup URL** to the site's own address (the Pages address, or the custom domain, with the client's base path and no `#/` route). The manifest supports this as `setup_url`, so a manifest registration only needs the placeholder replaced; by hand it is the "Setup URL" field. The client depends on it. After someone installs the App, or asks an organization administrator to approve it, GitHub sends the browser to the Setup URL with `?installation_id=<id>&setup_action=install` or `setup_action=request`. The client reads `setup_action` (only those two values), shows "Waiting for an administrator to approve" or asks a signed-in player to refresh the connection (the list of installs is read at sign-in), keeps the waiting state for the browser tab only, and removes both parameters from the address; the installation id is never stored or trusted. Keep "Request user authorization (OAuth) during installation" off, because GitHub does not use the Setup URL when it is on. Leave "Redirect on update" off: the client does not handle `setup_action=update`.
9. Check "Recent Deliveries" on the App's Advanced tab: a ping should return 200.
10. Open the e-mail AWS sent to `ALERT_EMAIL` ("AWS Notification - Subscription Confirmation") and click **Confirm subscription**. Until you do, no alarm e-mail arrives. The CloudWatch console lists the nine alarms (`mergescape-<stage>-...`); the schedule alarm starts in `INSUFFICIENT_DATA` and should turn `OK` once the first hourly redelivery has run.
11. Open the Pages site and sign in. Confirm in the Billing console that the two budgets exist.

To deploy from a machine instead of Actions: `pnpm install`, then `pnpm --filter @mergescape/infra exec cdk deploy -c accountId=<account> -c pagesOrigin=https://<owner>.github.io -c alertEmail=<you@example.com>`, with credentials that may assume the account's `cdk-hnb659fds-*` roles. `cdk diff` takes the same arguments.

### Outside the landing zone (a fork in your own account)

The landing zone is the owner's, so a fork brings its own equivalents, and they are small because CDK does the heavy lifting through its bootstrap roles:

1. Bootstrap the account once: `pnpm --filter @mergescape/infra exec cdk bootstrap aws://<ACCOUNT_ID>/us-east-1` (the default qualifier `hnb659fds`, which the stack expects).
2. Create the OIDC provider once per account: `aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com`.
3. Create a role that only your `main` branch can assume. Trust policy (replace `<ACCOUNT_ID>`, `<OWNER>` and `<REPO>`):

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": {
           "Federated": "arn:aws:iam::<ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com"
         },
         "Action": "sts:AssumeRoleWithWebIdentity",
         "Condition": {
           "StringEquals": {
             "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
             "token.actions.githubusercontent.com:sub": "repo:<OWNER>/<REPO>:ref:refs/heads/main"
           }
         }
       }
     ]
   }
   ```

   Its only permission is `sts:AssumeRole` on `arn:aws:iam::<ACCOUNT_ID>:role/cdk-hnb659fds-*`. That is far less than the CloudFormation, Lambda, IAM and CloudFront rights the SAM deploy role needed.

4. Set `AWS_ACCOUNT_ID` to your account and `AWS_DEPLOY_ROLE_ARN` to that role, then continue with the walkthrough from step 2.

## Post-deploy check

The last job of `deploy.yml`, `verify`, runs [`scripts/verify-deploy.mjs`](scripts/verify-deploy.mjs) (plain Node, no dependency, no AWS credentials, no secret) against the addresses the earlier jobs produced: the Pages `page_url`, the stack outputs `ApiUrl`, `IngestUrl` and `BadgeDomain`, and the `PAGES_ORIGIN` variable (the `Origin` the api accepts). It fails the workflow unless:

1. the site answers 200 with the title `Mergescape`;
2. `GET /auth/login` on the api redirects (302) to `https://github.com/login/oauth/authorize` with a `client_id`;
3. `GET /me` with the Pages origin and no token answers 401;
4. an unsigned `POST` to the ingest URL answers 401;
5. `GET /badge/deploy-check.svg` on the badge domain answers 200 with an SVG (an unknown login gets the neutral badge).

Each check is tried up to 8 times, pausing 5, 10, 20 and then 30 seconds, because Pages and CloudFront take a while to show a new deploy. The output has names and statuses only, never an address, header or body. To run it by hand, set `SITE_URL`, `API_ORIGIN`, `INGEST_URL`, `BADGE_ORIGIN` (with `https://`) and `PAGES_ORIGIN` and run `node packages/infra/scripts/verify-deploy.mjs`.

## Local checks

```sh
pnpm --filter @mergescape/infra synth      # cdk synth --quiet --no-lookups -> dist/cdk.out/Mergescape.template.json
pnpm --filter @mergescape/infra validate   # synth, then cfn-lint and checkov when they are installed
pnpm --filter @mergescape/infra test       # assertions on the template, the esbuild bundles, the context, the snapshot
```

`validate` needs no AWS credentials: `pip install cfn-lint checkov` (CI pins `cfn-lint==1.60.0` and `checkov==3.4.3`) and it lints the synthesized template with [`.cfnlintrc.yaml`](.cfnlintrc.yaml) and [`.checkov.yaml`](.checkov.yaml). Extra arguments go to `cdk synth`, for example `validate -c stage=staging`.

`pnpm test` has these suites in `test/`:

- `stack.test.ts`: the 36 assertions of the old `validate.mjs`, made on the synthesized CloudFormation: the resource set, the table, provisioned throughput, TTL and the GSI projection, reserved concurrency, the exact CORS origin list, the exact IAM statements of each role, no wildcard action or `Resource: "*"`, `Scan` only for `api` and only on the index, 14-day retention, the cache policy, the alert topic, its policy and the nine alarms (never more than 10), the budgets and the outputs. It also compares the whole template with the snapshot `test/__snapshots__/mergescape.template.json`; after an intended change regenerate it with `pnpm --filter @mergescape/infra exec vitest run -u` and read the diff.
- `bundling.test.ts`: runs esbuild for real and checks the commands (minified, `node22`, no source map, nothing external) and the two bundles (one `index.js` each, self-contained, exporting `handler`).
- `settings.test.ts`: context defaults, validation and overrides, and that the stack targets the vended account and the `hnb659fds` bootstrap roles in us-east-1 with no lookups.
- `verify-deploy.test.ts`: the post-deploy script against fake addresses (each wrong answer fails its own check, the retries and pauses, names and statuses only) and against a real local server (the `Origin` header reaches it).
- `csp.test.ts` and `release.test.ts`: the client's CSP and the release-readiness facts of task 19.

The Lambda code is bundled by `NodejsFunction` running the esbuild that is a pinned devDependency of this package (`pnpm exec esbuild`, so run `cdk` through `pnpm exec`); there is no Docker step. The entry points are `packages/backend/src/handlers/ingest.ts` and `api.ts`, esbuild follows the pnpm workspace links to `@mergescape/shared`, and the AWS SDK is bundled so that the Lambda runs the SDK version pinned in the catalog.

## Things to know

- **Check the Lambda concurrency quota before the first deploy.** Lambda always keeps 100 executions unreserved, so the account's quota for concurrent executions must be at least 100 and, for the 40 + 5 reserved here, in fact 145. A brand-new account can still be at 10; the usual default of 1000 is fine. Look in Service Quotas (Lambda, Concurrent executions) and request an increase. Until it is granted, deploy with `-c reservedConcurrency=false` (the `RESERVED_CONCURRENCY` repository variable, which `deploy.yml` defaults to `false`); with it on and the quota too low, the deploy fails on the function. `cdk.json` keeps it on, so synth, the tests and checkov check the capped template.
- **The table survives `cdk destroy`** (`RemovalPolicy.RETAIN`) so player data is never lost by accident. Redeploying a deleted stack with the same name then fails on the existing table; delete the table by hand or deploy another `stage`. The log groups are deleted with the stack.
- **`GSI1` projects only `login`, `level`, `xp`, `renown`, `vocation`, `pinned_feats`, `old_coin` and `badge_public`** (`INCLUDE`, the constant `GSI1_PROJECTED_ATTRIBUTES` in the stack): the badge reads them from the index (the pinned Feats and the Old Coin came with task 22, `badge_public`, the player's choice to keep the badge from showing them, with task 24), and the rollover scan needs only the keys. A new attribute goes into the constant, the stack test, the snapshot and the backend tests' fake table (`GSI1_PROJECTED_ATTRIBUTES` in `packages/backend/test/fake-dynamo.ts`, which a stack test compares) together. DynamoDB cannot change a deployed index's projection in place, so a table deployed with another projection needs the index dropped and re-created in two deploys.
- **The `api` function has a 60 s timeout** because the Monday rollover walks every profile in it. The scan is paged (100 per page) and four profiles are rolled at a time, so a few hundred players take seconds; at 5 write units the SDK retries throttled writes with back-off.
- **Lint.** CI runs `cfn-lint` and `checkov` on the synthesized template. `cfn-lint` ignores one warning, `W3005` (CDK writes the function's role into `DependsOn` next to its `Role` property on every Lambda it makes). `checkov` skips ten checks, each explained beside its entry in [`.checkov.yaml`](.checkov.yaml); they are skipped by design because each one costs money or does not apply to a public Function URL: no customer-managed KMS keys for the table, the log groups, the Lambda environment and the alert topic, no Lambda DLQ or VPC, auth-NONE Function URLs (HMAC and JWT protect them), no CloudFront access logging or WAF, and the default CloudFront certificate's TLS floor. The IAM, CORS and concurrency checks pass.
- **`clientBasePath`** (default `/`) is where the client lives on its Pages origin. The api sends the browser to `pagesOrigin` plus this path after sign-in, so a project site (`https://<owner>.github.io/<repository>/`) needs `/<repository>/`; `deploy.yml` works it out from the repository name.
- **From the SAM stack.** The CDK stack has different logical ids and is meant for a new account, so nothing is imported and the table starts empty. A deployment that has data in a SAM-built table can copy it with a DynamoDB export and import; the item layout did not change.
