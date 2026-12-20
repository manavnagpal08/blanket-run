import {
  CloudWatchClient,
  GetMetricDataCommand,
  PutMetricDataCommand,
  type StandardUnit,
} from "@aws-sdk/client-cloudwatch";
import { getAwsRegion } from "@/lib/db/client";
import { logEvent } from "@/lib/observability/logger";

export const CLOUDWATCH_NAMESPACE = "BlanketRun/Operations";

export type OperationalMetricName =
  | "ClaimReserved"
  | "ClaimConflictBlocked"
  | "UnitsDelivered"
  | "NeedChangeException"
  | "HandoffArchived"
  | "DeliveryCompleted"
  | "TransactionFailed"
  | "ReconciliationCompleted"
  | "PartialReceiptRecorded"
  | "StockUpdated";

/**
 * Recommended CloudWatch alarm & log metric filter definitions for production operations.
 * Log-based filters work even when ENABLE_CLOUDWATCH_METRICS is false to control costs.
 */
export const RECOMMENDED_CLOUDWATCH_ALARMS = [
  {
    name: "BlanketRun-RepeatedTransactionFailures",
    source: "metric",
    namespace: CLOUDWATCH_NAMESPACE,
    metricName: "TransactionFailed",
    statistic: "Sum",
    periodSeconds: 300,
    evaluationPeriods: 1,
    threshold: 5,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    logFilterPattern: '{ $.level = "error" && $.event = "transaction.failed" }',
  },
  {
    name: "BlanketRun-HighClaimConflicts",
    source: "metric",
    namespace: CLOUDWATCH_NAMESPACE,
    metricName: "ClaimConflictBlocked",
    statistic: "Sum",
    periodSeconds: 300,
    evaluationPeriods: 2,
    threshold: 10,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    logFilterPattern: '{ $.level = "warn" && $.event = "claim.conflict" }',
  },
  {
    name: "BlanketRun-NeedChangeExceptionsSpike",
    source: "metric",
    namespace: CLOUDWATCH_NAMESPACE,
    metricName: "NeedChangeException",
    statistic: "Sum",
    periodSeconds: 900,
    evaluationPeriods: 1,
    threshold: 5,
    comparisonOperator: "GreaterThanOrEqualToThreshold",
    logFilterPattern: '{ $.event = "request.need_change_proposed" && $.reviewRequired = true }',
  },
] as const;

const globalForCw = globalThis as unknown as {
  cloudWatchClient?: CloudWatchClient;
};

function getCloudWatchClient(): CloudWatchClient {
  if (!globalForCw.cloudWatchClient) {
    globalForCw.cloudWatchClient = new CloudWatchClient({
      region: getAwsRegion(),
    });
  }
  return globalForCw.cloudWatchClient;
}

/**
 * Emits an operational metric to Amazon CloudWatch. Never logs PII/secrets
 * and never fails the primary DynamoDB transaction if CloudWatch is throttled.
 */
export async function emitOperationalMetric(params: {
  metricName: OperationalMetricName;
  value: number;
  unit?: StandardUnit;
  orgId: string;
  correlationId?: string;
}): Promise<void> {
  if (process.env.VITEST || process.env.ENABLE_CLOUDWATCH_METRICS !== "true") return;
  try {
    const cw = getCloudWatchClient();
    await cw.send(
      new PutMetricDataCommand({
        Namespace: CLOUDWATCH_NAMESPACE,
        MetricData: [
          {
            MetricName: params.metricName,
            Value: params.value,
            Unit: params.unit ?? "Count",
            Timestamp: new Date(),
            Dimensions: [{ Name: "OrgId", Value: params.orgId }],
          },
        ],
      })
    );
  } catch (err) {
    logEvent("warn", "cloudwatch.metric_emit_skipped", {
      correlationId: params.correlationId,
      orgId: params.orgId,
      metricName: params.metricName,
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
  }
}

export type CoreOperationalMetricName =
  | "ClaimReserved"
  | "ClaimConflictBlocked"
  | "UnitsDelivered"
  | "NeedChangeException"
  | "HandoffArchived";

export async function probeOperationalMetrics(
  orgId: string,
  abortSignal?: AbortSignal
): Promise<{
  ok: boolean;
  metrics: Record<CoreOperationalMetricName, number> | null;
  error: unknown;
}> {
  if (process.env.ENABLE_CLOUDWATCH_METRICS !== "true") {
    return { ok: false, metrics: null, error: null };
  }
  const empty: Record<CoreOperationalMetricName, number> = {
    ClaimReserved: 0,
    ClaimConflictBlocked: 0,
    UnitsDelivered: 0,
    NeedChangeException: 0,
    HandoffArchived: 0,
  };

  try {
    const cw = getCloudWatchClient();
    const endTime = new Date();
    const startTime = new Date(endTime.getTime() - 3 * 60 * 60 * 1000);
    const metricNames: CoreOperationalMetricName[] = [
      "ClaimReserved",
      "ClaimConflictBlocked",
      "UnitsDelivered",
      "NeedChangeException",
      "HandoffArchived",
    ];

    const res = await cw.send(
      new GetMetricDataCommand({
        StartTime: startTime,
        EndTime: endTime,
        MetricDataQueries: metricNames.map((name, idx) => ({
          Id: `m${idx}`,
          MetricStat: {
            Metric: {
              Namespace: CLOUDWATCH_NAMESPACE,
              MetricName: name,
              Dimensions: [{ Name: "OrgId", Value: orgId }],
            },
            Period: 10800,
            Stat: "Sum",
          },
        })),
      }),
      abortSignal ? { abortSignal } : undefined
    );

    for (let i = 0; i < metricNames.length; i += 1) {
      const result = res.MetricDataResults?.find((r) => r.Id === `m${i}`);
      const sum = (result?.Values ?? []).reduce((a, b) => a + b, 0);
      empty[metricNames[i]!] = sum;
    }
    return { ok: true, metrics: empty, error: null };
  } catch (error) {
    return { ok: false, metrics: null, error };
  }
}

export async function fetchOperationalMetrics(
  orgId: string
): Promise<Record<CoreOperationalMetricName, number> | null> {
  const probe = await probeOperationalMetrics(orgId);
  return probe.ok ? probe.metrics : null;
}
