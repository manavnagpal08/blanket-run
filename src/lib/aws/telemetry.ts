import {
  CloudWatchClient,
  GetMetricDataCommand,
  PutMetricDataCommand,
  type StandardUnit,
} from "@aws-sdk/client-cloudwatch";
import { getAwsRegion } from "@/lib/db/client";

export const CLOUDWATCH_NAMESPACE = "BlanketRun/Operations";

export type OperationalMetricName =
  | "ClaimReserved"
  | "ClaimConflictBlocked"
  | "UnitsDelivered"
  | "NeedChangeException"
  | "HandoffArchived";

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
    console.warn(
      `[CloudWatch] Metric emit skipped (${params.metricName}): ${err instanceof Error ? err.message : "error"}`
    );
  }
}

export async function fetchOperationalMetrics(
  orgId: string
): Promise<Record<OperationalMetricName, number> | null> {
  if (process.env.ENABLE_CLOUDWATCH_METRICS !== "true") return null;
  const empty: Record<OperationalMetricName, number> = {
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
    const metricNames: OperationalMetricName[] = [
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
      })
    );

    for (let i = 0; i < metricNames.length; i += 1) {
      const result = res.MetricDataResults?.find((r) => r.Id === `m${i}`);
      const sum = (result?.Values ?? []).reduce((a, b) => a + b, 0);
      empty[metricNames[i]!] = sum;
    }
  } catch {
    return null;
  }

  return empty;
}
