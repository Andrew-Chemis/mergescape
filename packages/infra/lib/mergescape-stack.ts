/**
 * The whole AWS side of Mergescape as one CDK stack (Requirement 12): the ingest and api Lambdas behind
 * Function URLs, one provisioned DynamoDB table with point-in-time recovery, a CloudFront distribution for the
 * badge path, the weekly rollover and hourly redelivery schedules, an alert topic with nine alarms and two cost
 * budgets. It is the CDK form of the SAM template it replaced (task 25), with
 * the same resources and the same IAM.
 */
import { fileURLToPath } from 'node:url';
import { ArnFormat, CfnOutput, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import type { StackProps } from 'aws-cdk-lib';
import * as budgets from 'aws-cdk-lib/aws-budgets';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatchActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import type { Construct } from 'constructs';
import { baseNameFor } from './settings';
import type { Settings } from './settings';

/** The handlers' sources, bundled by esbuild into one file each. */
const handlerEntry = (name: 'ingest' | 'api'): string =>
  fileURLToPath(new URL(`../../backend/src/handlers/${name}.ts`, import.meta.url));

/** The workspace's lock file marks the project root: esbuild runs there and follows the pnpm links to `shared`. */
const LOCK_FILE = fileURLToPath(new URL('../../../pnpm-lock.yaml', import.meta.url));

/**
 * Attributes of a profile that GSI1 carries: the badge reads them from the index (login, level, vocation and
 * Renown, plus the pinned Feats and the Old Coin of task 22, and `badge_public`, the player's choice to keep
 * the badge from showing them, of task 24) and so does the rollover's scan.
 */
export const GSI1_PROJECTED_ATTRIBUTES = [
  'login',
  'level',
  'xp',
  'renown',
  'vocation',
  'pinned_feats',
  'old_coin',
  'badge_public',
] as const;

export const INGEST_TABLE_ACTIONS = [
  'dynamodb:PutItem',
  'dynamodb:GetItem',
  'dynamodb:UpdateItem',
  'dynamodb:Query',
] as const;

export const API_TABLE_ACTIONS = [
  ...INGEST_TABLE_ACTIONS,
  'dynamodb:DeleteItem',
  'dynamodb:BatchWriteItem',
] as const;

/** The CloudWatch namespace of the functions' embedded metrics (backend/src/metrics.ts; a test compares). */
export const METRICS_NAMESPACE = 'Mergescape';

/** How long and how often an alarm looks: `datapointsToAlarm` of the last `evaluationPeriods` periods must breach. */
interface Timing {
  readonly period: Duration;
  readonly evaluationPeriods: number;
  readonly datapointsToAlarm: number;
}

/** The most alarms the stack may have: CloudWatch's always-free allowance is 10 alarm metrics. */
export const MAX_ALARMS = 10;

/** Days the table can be restored to any second of: the most DynamoDB offers. */
export const POINT_IN_TIME_RECOVERY_DAYS = 35;

export interface MergescapeStackProps extends StackProps {
  readonly settings: Settings;
}

export class MergescapeStack extends Stack {
  readonly table: dynamodb.Table;
  readonly ingestFunction: nodejs.NodejsFunction;
  readonly apiFunction: nodejs.NodejsFunction;
  readonly distribution: cloudfront.Distribution;
  readonly alertTopic: sns.Topic;
  readonly alarms: cloudwatch.Alarm[] = [];

  constructor(scope: Construct, id: string, props: MergescapeStackProps) {
    super(scope, id, props);
    const { pagesOrigin, clientBasePath, ssmPrefix, stage, alertEmail, reservedConcurrency } =
      props.settings;
    const name = baseNameFor(stage);

    // ---------------------------------------------------------------------------------------------
    // Data
    // ---------------------------------------------------------------------------------------------
    this.table = new dynamodb.Table(this, 'Table', {
      tableName: name,
      billingMode: dynamodb.BillingMode.PROVISIONED,
      readCapacity: 5,
      writeCapacity: 5,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      timeToLiveAttribute: 'ttl',
      // Restore to any second of the last 35 days (see "Restore the table" in the infra README). It bills
      // by the size of the table, about 0.20 USD per GB-month, which at personal scale is cents.
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: true,
        recoveryPeriodInDays: POINT_IN_TIME_RECOVERY_DAYS,
      },
      // Player data outlives the stack. Delete the table by hand when decommissioning.
      removalPolicy: RemovalPolicy.RETAIN,
    });
    // The badge and the weekly rollover's scan read only these; the rest of the profile is fetched from the
    // table. Add an attribute here, in the stack test and in the snapshot together.
    this.table.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.INCLUDE,
      nonKeyAttributes: [...GSI1_PROJECTED_ATTRIBUTES],
      readCapacity: 5,
      writeCapacity: 5,
    });
    const indexArn = `${this.table.tableArn}/index/GSI1`;

    // ---------------------------------------------------------------------------------------------
    // Functions. Each has its log group (14-day retention) and exactly the permissions below.
    // ---------------------------------------------------------------------------------------------
    const environment = {
      TABLE_NAME: this.table.tableName,
      SSM_PREFIX: ssmPrefix,
      PAGES_ORIGIN: pagesOrigin,
      CLIENT_BASE_PATH: clientBasePath,
      STAGE: stage,
    };

    const functionBase = (
      logicalId: 'Ingest' | 'Api',
      handler: 'ingest' | 'api',
    ): nodejs.NodejsFunctionProps => ({
      entry: handlerEntry(handler),
      depsLockFilePath: LOCK_FILE,
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      memorySize: 256,
      timeout: Duration.seconds(10),
      tracing: lambda.Tracing.DISABLED,
      functionName: `mergescape-${stage}-${handler}`,
      environment,
      logGroup: new logs.LogGroup(this, `${logicalId}LogGroup`, {
        logGroupName: `/aws/lambda/mergescape-${stage}-${handler}`,
        retention: logs.RetentionDays.TWO_WEEKS,
        // The SAM log groups were deleted with the stack; CDK's default would keep them.
        removalPolicy: RemovalPolicy.DESTROY,
      }),
      bundling: {
        minify: true,
        sourceMap: false,
        target: 'node22',
        // Everything is bundled, the AWS SDK too, so the Lambda runs the SDK version pinned in the catalog.
        bundleAwsSDK: true,
      },
    });

    this.ingestFunction = new nodejs.NodejsFunction(this, 'IngestFunction', {
      ...functionBase('Ingest', 'ingest'),
      description: 'Verifies GitHub webhook signatures, scores events and writes the results.',
      // Off only while the account's concurrency quota is below 145 (see Settings.reservedConcurrency).
      ...(reservedConcurrency ? { reservedConcurrentExecutions: 40 } : {}),
    });
    this.apiFunction = new nodejs.NodejsFunction(this, 'ApiFunction', {
      ...functionBase('Api', 'api'),
      description:
        'OAuth callback, JWT-protected game API, badge SVG, the weekly rollover and the hourly redelivery.',
      // The Monday rollover walks every profile in this function, so it gets a longer limit than the
      // 10 s of the request paths.
      timeout: Duration.seconds(60),
      ...(reservedConcurrency ? { reservedConcurrentExecutions: 5 } : {}),
    });

    const secretsArn = this.formatArn({
      service: 'ssm',
      resource: 'parameter',
      resourceName: `${ssmPrefix.slice(1)}/*`,
      arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
    });
    const anyKeyArn = this.formatArn({
      service: 'kms',
      resource: 'key',
      resourceName: '*',
      arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
    });

    const readSecrets = (): iam.PolicyStatement[] => [
      new iam.PolicyStatement({
        sid: 'ReadSecrets',
        actions: ['ssm:GetParameter', 'ssm:GetParameters'],
        resources: [secretsArn],
      }),
      // SecureString parameters use the AWS managed key alias/aws/ssm. Its key id is not known at synth time,
      // so the key ARN is a wildcard that the conditions narrow to that one key, used through SSM only.
      new iam.PolicyStatement({
        sid: 'DecryptSecrets',
        actions: ['kms:Decrypt'],
        resources: [anyKeyArn],
        conditions: {
          'ForAnyValue:StringEquals': { 'kms:ResourceAliases': 'alias/aws/ssm' },
          StringEquals: { 'kms:ViaService': `ssm.${this.region}.amazonaws.com` },
        },
      }),
    ];

    const tableAccess = (actions: readonly string[]): iam.PolicyStatement =>
      new iam.PolicyStatement({
        sid: 'TableAccess',
        actions: [...actions],
        resources: [this.table.tableArn, indexArn],
      });

    for (const statement of [tableAccess(INGEST_TABLE_ACTIONS), ...readSecrets()]) {
      this.ingestFunction.addToRolePolicy(statement);
    }
    for (const statement of [
      tableAccess(API_TABLE_ACTIONS),
      // The weekly rollover pages through every profile with a Scan of the sparse GSI1, which holds only
      // profiles. The table itself can never be scanned.
      new iam.PolicyStatement({
        sid: 'RolloverScan',
        actions: ['dynamodb:Scan'],
        resources: [indexArn],
      }),
      ...readSecrets(),
    ]) {
      this.apiFunction.addToRolePolicy(statement);
    }

    // ---------------------------------------------------------------------------------------------
    // Function URLs. Both are auth NONE: ingest is protected by the HMAC check inside the handler, api
    // by its JWT and the Origin check.
    // ---------------------------------------------------------------------------------------------
    const ingestUrl = this.ingestFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
    });
    const apiUrl = this.apiFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      cors: {
        allowedOrigins: [pagesOrigin],
        allowedMethods: [lambda.HttpMethod.GET, lambda.HttpMethod.POST],
        allowedHeaders: ['authorization', 'content-type'],
        maxAge: Duration.seconds(600),
      },
    });

    // ---------------------------------------------------------------------------------------------
    // Weekly run rollover: Monday 00:05 UTC
    // ---------------------------------------------------------------------------------------------
    new events.Rule(this, 'RolloverRule', {
      description: 'Monday 00:05 UTC weekly run rollover',
      schedule: events.Schedule.expression('cron(5 0 ? * MON *)'),
      enabled: true,
      targets: [
        new targets.LambdaFunction(this.apiFunction, {
          event: events.RuleTargetInput.fromObject({ action: 'rollover' }),
        }),
      ],
    });

    // ---------------------------------------------------------------------------------------------
    // Hourly redelivery of failed webhook deliveries. GitHub never retries one itself, so a delivery that
    // ingest missed is lost without this. The api function lists the App's recent deliveries and asks GitHub
    // to redeliver the ones that failed for a reason a retry can fix (backend/src/redeliver.ts).
    // ---------------------------------------------------------------------------------------------
    // A failed run is retried twice by Lambda's asynchronous invocation (about 1 and 2 minutes later, the
    // defaults). That is harmless here: the retry finds the first run's redeliveries too young to repeat.
    const redeliverRule = new events.Rule(this, 'RedeliverRule', {
      description: 'Hourly redelivery of failed GitHub webhook deliveries',
      schedule: events.Schedule.rate(Duration.hours(1)),
      enabled: true,
      targets: [
        new targets.LambdaFunction(this.apiFunction, {
          event: events.RuleTargetInput.fromObject({ action: 'redeliver' }),
        }),
      ],
    });

    // ---------------------------------------------------------------------------------------------
    // CloudFront in front of the api Function URL, for /badge/* only (Requirement 11.2)
    // ---------------------------------------------------------------------------------------------
    const badgeCachePolicy = new cloudfront.CachePolicy(this, 'BadgeCachePolicy', {
      cachePolicyName: `${this.stackName}-${this.region}-badge`,
      comment: 'Badges are cached for 6 hours unless the origin says otherwise.',
      minTtl: Duration.seconds(0),
      defaultTtl: Duration.seconds(21600),
      maxTtl: Duration.seconds(86400),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
    });

    // Anything outside /badge/* gets a 404 at the edge and never reaches the api.
    const notFound = new cloudfront.Function(this, 'BadgeNotFoundFunction', {
      functionName: `${this.stackName}-${this.region}-not-found`,
      comment: 'Return 404 for every path that is not a badge.',
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      autoPublish: true,
      code: cloudfront.FunctionCode.fromInline(
        "function handler() {\n  return { statusCode: 404, statusDescription: 'Not Found' };\n}\n",
      ),
    });

    const apiOrigin = new origins.FunctionUrlOrigin(apiUrl);
    this.distribution = new cloudfront.Distribution(this, 'BadgeDistribution', {
      comment: `Mergescape ${stage} badges`,
      enabled: true,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      enableIpv6: true,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: apiOrigin,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        compress: false,
        functionAssociations: [
          { eventType: cloudfront.FunctionEventType.VIEWER_REQUEST, function: notFound },
        ],
      },
      additionalBehaviors: {
        '/badge/*': {
          origin: apiOrigin,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
          cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
          cachePolicy: badgeCachePolicy,
          compress: true,
        },
      },
    });

    // ---------------------------------------------------------------------------------------------
    // Cost guards. Budgets cover the whole AWS account, not just this stack.
    // ---------------------------------------------------------------------------------------------
    for (const [logicalId, amount] of [
      ['Budget1Usd', 1],
      ['Budget10Usd', 10],
    ] as const) {
      new budgets.CfnBudget(this, logicalId, {
        budget: {
          budgetName: `mergescape-${stage}-monthly-${amount}-usd`,
          budgetType: 'COST',
          timeUnit: 'MONTHLY',
          budgetLimit: { amount, unit: 'USD' },
        },
        notificationsWithSubscribers: [
          {
            notification: {
              notificationType: 'ACTUAL',
              comparisonOperator: 'GREATER_THAN',
              threshold: 100,
              thresholdType: 'PERCENTAGE',
            },
            subscribers: [{ subscriptionType: 'EMAIL', address: alertEmail }],
          },
        ],
      });
    }

    // ---------------------------------------------------------------------------------------------
    // Alerts: an SNS topic that e-mails `alertEmail`, and nine alarms on it (at most MAX_ALARMS, the
    // always-free allowance). AWS sends a confirmation e-mail that must be clicked before any alert arrives.
    // ---------------------------------------------------------------------------------------------
    // No customer-managed key (about 1 USD a month), and the AWS managed key cannot be used here at all:
    // CloudWatch alarms cannot publish to a topic that is encrypted with it. The messages hold an alarm's name
    // and description and a count, never player data.
    this.alertTopic = new sns.Topic(this, 'AlertTopic', {
      topicName: `${name}-alerts`,
      displayName: `Mergescape ${stage} alerts`,
      // Refuses a publish that is not over TLS.
      enforceSSL: true,
    });
    // Only this account's alarms may publish. The condition pair is the one the CloudWatch docs prescribe
    // against the confused-deputy problem.
    this.alertTopic.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'AllowAlarmsOfThisAccount',
        actions: ['sns:Publish'],
        principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')],
        resources: [this.alertTopic.topicArn],
        conditions: {
          StringEquals: { 'aws:SourceAccount': this.account },
          ArnLike: {
            'aws:SourceArn': this.formatArn({
              service: 'cloudwatch',
              resource: 'alarm',
              resourceName: '*',
              arnFormat: ArnFormat.COLON_RESOURCE_NAME,
            }),
          },
        },
      }),
    );
    this.alertTopic.addSubscription(new subscriptions.EmailSubscription(alertEmail));
    const alertAction = new cloudwatchActions.SnsAction(this.alertTopic);

    const alarm = (
      id: string,
      name: string,
      props: {
        /** Plain words: what broke, and where to look. It is the body of the e-mail. */
        description: string;
        metric: cloudwatch.IMetric;
        threshold: number;
        timing: Timing;
        /** The default is at or above the threshold. */
        comparison?: cloudwatch.ComparisonOperator;
        /** The default is not breaching: a quiet metric is a healthy one. */
        treatMissingData?: cloudwatch.TreatMissingData;
      },
    ): cloudwatch.Alarm => {
      const created = new cloudwatch.Alarm(this, id, {
        alarmName: `mergescape-${stage}-${name}`,
        alarmDescription: props.description,
        metric: props.metric,
        threshold: props.threshold,
        comparisonOperator:
          props.comparison ?? cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        evaluationPeriods: props.timing.evaluationPeriods,
        datapointsToAlarm: props.timing.datapointsToAlarm,
        treatMissingData: props.treatMissingData ?? cloudwatch.TreatMissingData.NOT_BREACHING,
      });
      created.addAlarmAction(alertAction);
      this.alarms.push(created);
      return created;
    };

    const sum = (metric: cloudwatch.Metric, period: Duration): cloudwatch.Metric =>
      metric.with({ statistic: 'Sum', period });
    const logGroupOf = (fn: 'ingest' | 'api'): string => `/aws/lambda/mergescape-${stage}-${fn}`;

    // A failed webhook delivery is redelivered within the hour (the schedule above), so ingest alarms wait
    // for a second hour with the same failure: that is a delivery that failed again on its redelivery, not
    // a blip that the redelivery has already healed.
    const ingestFailing: Timing = {
      period: Duration.hours(1),
      evaluationPeriods: 2,
      datapointsToAlarm: 2,
    };
    // The api has nothing to heal a failed request, but one stray 5xx is not an outage.
    const apiFailing: Timing = {
      period: Duration.minutes(15),
      evaluationPeriods: 1,
      datapointsToAlarm: 1,
    };
    // Things that must be seen at once.
    const atOnce: Timing = {
      period: Duration.minutes(5),
      evaluationPeriods: 1,
      datapointsToAlarm: 1,
    };

    // Both handlers catch what they throw and answer 500, so the Lambda `Errors` metric does not see those
    // requests. The Function URL's own `Url5xxCount` does.
    alarm('Ingest5xxAlarm', 'ingest-5xx', {
      description:
        'Webhooks are failing: the ingest function answered 5xx in two hours running, so GitHub deliveries ' +
        `are being lost or are failing again on redelivery. Look at the error lines in ${logGroupOf('ingest')}.`,
      metric: sum(this.ingestFunction.metric('Url5xxCount'), ingestFailing.period),
      threshold: 1,
      timing: ingestFailing,
    });
    alarm('IngestErrorsAlarm', 'ingest-errors', {
      description:
        'The ingest function crashed or timed out in two hours running (the handler itself answers 500 ' +
        `for what it catches). Look at ${logGroupOf('ingest')} for a timeout or out-of-memory report.`,
      metric: sum(this.ingestFunction.metricErrors(), ingestFailing.period),
      threshold: 1,
      timing: ingestFailing,
    });
    alarm('IngestThrottlesAlarm', 'ingest-throttles', {
      description:
        'Webhooks are being turned away: the ingest function was throttled in two hours running, so GitHub ' +
        'got 429 for deliveries. Check the account concurrency quota and the reserved concurrency of the ' +
        'ingest function (the RESERVED_CONCURRENCY setting).',
      metric: sum(this.ingestFunction.metricThrottles(), ingestFailing.period),
      threshold: 1,
      timing: ingestFailing,
    });
    alarm('Api5xxAlarm', 'api-5xx', {
      description:
        'The game is failing: the api function answered 5xx three times or more in 15 minutes, so players ' +
        `see errors. Look at the error lines in ${logGroupOf('api')}.`,
      metric: sum(this.apiFunction.metric('Url5xxCount'), apiFailing.period),
      threshold: 3,
      timing: apiFailing,
    });
    // An Errors datapoint here is a crash or timeout, or a scheduled run that threw: a week that failed to roll
    // over for some player, or a redelivery run that could not list or redeliver. Lambda retries such a run
    // twice (the Errors metric counts each try), and the next hourly run starts again anyway.
    alarm('ApiErrorsAlarm', 'api-errors', {
      description:
        'The api function failed: a crash or timeout, or a scheduled run that threw (the Monday rollover, ' +
        `or the hourly redelivery of webhooks). Look at ${logGroupOf('api')} for rollover.failed or redeliver.failed.`,
      metric: sum(this.apiFunction.metricErrors(), atOnce.period),
      threshold: 1,
      timing: atOnce,
    });
    alarm('ApiThrottlesAlarm', 'api-throttles', {
      description:
        'The api function was throttled five times or more in 15 minutes, so players got 429. Check the ' +
        'account concurrency quota and the reserved concurrency of the api function.',
      metric: sum(this.apiFunction.metricThrottles(), apiFailing.period),
      threshold: 5,
      timing: apiFailing,
    });
    // WriteThrottleEvents has the table name as its only dimension, so one alarm covers every operation (the
    // ThrottledRequests metric needs one per operation). Reads on a 5 unit table throttle too, but the api
    // alarms above show what that does to players.
    alarm('TableWriteThrottlesAlarm', 'table-write-throttles', {
      description:
        'The DynamoDB table is throttling writes: 20 or more throttled writes in each of two hours running. ' +
        "The functions retry, but the table is short of write capacity. Look at the table's write capacity " +
        'and throttle graphs; raise the provisioned write units (they are free up to 25 in total).',
      metric: sum(
        new cloudwatch.Metric({
          namespace: 'AWS/DynamoDB',
          metricName: 'WriteThrottleEvents',
          dimensionsMap: { TableName: this.table.tableName },
        }),
        ingestFailing.period,
      ),
      threshold: 20,
      timing: ingestFailing,
    });
    // The redelivery counts a delivery as abandoned once, in the run after its fifth attempt, so this alarm
    // ends by itself and the next abandoned delivery alerts again.
    alarm('RedeliveryAbandonedAlarm', 'redelivery-abandoned', {
      description:
        'A GitHub webhook delivery failed five times, or was refused, and will not be tried again, so that ' +
        "activity is lost to the game. Look at the App's Advanced tab, Recent Deliveries, for its status. A " +
        '401 means the webhook secret in Parameter Store does not match the App.',
      metric: sum(
        new cloudwatch.Metric({
          namespace: METRICS_NAMESPACE,
          metricName: 'redelivery_abandoned',
          dimensionsMap: { Service: 'api' },
        }),
        Duration.hours(1),
      ),
      threshold: 1,
      timing: { period: Duration.hours(1), evaluationPeriods: 1, datapointsToAlarm: 1 },
    });
    // The one alarm where silence is the failure. The rule's Invocations metric only exists while it fires, so
    // three hours without it mean the rule is gone, disabled or not reaching the function. The data is missing
    // rather than breaching, so a new stack does not alarm before the first run; the alarm goes to
    // INSUFFICIENT_DATA, which also sends the e-mail.
    const missingSchedule = alarm('RedeliveryScheduleMissingAlarm', 'redelivery-schedule-missing', {
      description:
        'The hourly redelivery has not run for three hours, so failed GitHub webhook deliveries are not being ' +
        'retried. Check that the EventBridge rule for redelivery exists and is enabled, and that it can ' +
        'invoke the api function.',
      metric: sum(
        new cloudwatch.Metric({
          namespace: 'AWS/Events',
          metricName: 'Invocations',
          dimensionsMap: { RuleName: redeliverRule.ruleName },
        }),
        Duration.hours(1),
      ),
      // The count is at least 1 in every hour in which the rule fires.
      comparison: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
      threshold: 1,
      timing: { period: Duration.hours(1), evaluationPeriods: 3, datapointsToAlarm: 3 },
      treatMissingData: cloudwatch.TreatMissingData.MISSING,
    });
    missingSchedule.addInsufficientDataAction(alertAction);

    // ---------------------------------------------------------------------------------------------
    // Outputs
    // ---------------------------------------------------------------------------------------------
    new CfnOutput(this, 'TableName', {
      description: 'DynamoDB table name.',
      value: this.table.tableName,
    });
    new CfnOutput(this, 'IngestUrl', {
      description: 'Function URL of the ingest Lambda. Set it as the GitHub App webhook URL.',
      value: ingestUrl.url,
    });
    new CfnOutput(this, 'ApiUrl', {
      description: 'Function URL of the api Lambda. Used as VITE_API_ORIGIN for the client build.',
      value: apiUrl.url,
    });
    new CfnOutput(this, 'BadgeDomain', {
      description: 'CloudFront domain that serves /badge/{login}.svg.',
      value: this.distribution.distributionDomainName,
    });
  }
}
