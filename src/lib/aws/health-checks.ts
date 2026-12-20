import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { getAwsRegion, getDynamoDocClient } from "@/lib/db/client";
import { probeOperationalMetrics } from "./telemetry";

export type ServiceHealthStatus =
  | "healthy"
  | "degraded"
  | "unavailable"
  | "not-configured";

export const HEALTH_CHECK_TIMEOUT_MS = 4000;

function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs = HEALTH_CHECK_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return operation(controller.signal).finally(() => clearTimeout(timer));
}

function classifySafeError(err: unknown, label: string): string {
  if (err && typeof err === "object") {
    const name = "name" in err && typeof err.name === "string" ? err.name : "";
    if (name === "AbortError" || name === "TimeoutError") {
      return `${label} check timed out.`;
    }
    if (name === "AccessDenied" || name === "AccessDeniedException" || name === "UnauthorizedOperation") {
      return `${label} access denied.`;
    }
    if (name === "CredentialsProviderError" || name === "ExpiredTokenException") {
      return `${label} credentials unavailable.`;
    }
    if (name === "ResourceNotFoundException" || name === "NotFound") {
      return `${label} resource not found.`;
    }
  }
  return `${label} check failed.`;
}

export async function checkDynamoHealth(tableName: string): Promise<{
  healthStatus: ServiceHealthStatus;
  status: string;
  billingMode: string;
  gsi1Status: string;
  error: string | null;
}> {
  try {
    const doc = getDynamoDocClient();
    const desc = await withTimeout((signal) =>
      doc.send(new DescribeTableCommand({ TableName: tableName }), {
        abortSignal: signal,
      })
    );
    const tableStatus = desc.Table?.TableStatus ?? "UNKNOWN";
    const billingMode = desc.Table?.BillingModeSummary?.BillingMode ?? "UNKNOWN";
    const gsi1 = desc.Table?.GlobalSecondaryIndexes?.find(
      (g) => g.IndexName === "GSI1"
    );
    const gsi1Status = gsi1?.IndexStatus ?? "NONE";

    if (tableStatus === "ACTIVE") {
      return {
        healthStatus: gsi1Status === "NONE" || gsi1Status === "ACTIVE" ? "healthy" : "degraded",
        status: tableStatus,
        billingMode,
        gsi1Status,
        error: null,
      };
    }
    return {
      healthStatus: tableStatus === "UPDATING" ? "degraded" : "unavailable",
      status: tableStatus,
      billingMode,
      gsi1Status,
      error: `DynamoDB table status is ${tableStatus}.`,
    };
  } catch (err) {
    return {
      healthStatus: "unavailable",
      status: "UNAVAILABLE",
      billingMode: "UNKNOWN",
      gsi1Status: "NONE",
      error: classifySafeError(err, "DynamoDB"),
    };
  }
}

export async function checkCognitoHealth(): Promise<{
  status: ServiceHealthStatus;
  configured: boolean;
  reachable: boolean;
  error: string | null;
}> {
  const userPoolId = process.env.COGNITO_USER_POOL_ID;
  const clientId = process.env.COGNITO_CLIENT_ID;
  if (!userPoolId || !clientId) {
    return {
      status: "not-configured",
      configured: false,
      reachable: false,
      error: null,
    };
  }
  const region = getAwsRegion();
  const jwksUrl = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}/.well-known/jwks.json`;
  try {
    const res = await withTimeout((signal) =>
      fetch(jwksUrl, { method: "GET", cache: "no-store", signal })
    );
    if (!res.ok) {
      return {
        status: "unavailable",
        configured: true,
        reachable: false,
        error: `Cognito JWKS endpoint returned HTTP ${res.status}.`,
      };
    }
    const body = (await res.json()) as { keys?: unknown };
    if (!Array.isArray(body?.keys) || body.keys.length === 0) {
      return {
        status: "degraded",
        configured: true,
        reachable: true,
        error: "Cognito JWKS response did not include signing keys.",
      };
    }
    return {
      status: "healthy",
      configured: true,
      reachable: true,
      error: null,
    };
  } catch (err) {
    return {
      status: "unavailable",
      configured: true,
      reachable: false,
      error: classifySafeError(err, "Cognito"),
    };
  }
}

export async function checkS3Health(orgId: string): Promise<{
  status: ServiceHealthStatus;
  configured: boolean;
  reachable: boolean;
  privateAccessBlocked: boolean | null;
  error: string | null;
}> {
  const bucket = process.env.S3_ARCHIVE_BUCKET;
  if (!bucket) {
    return {
      status: "not-configured",
      configured: false,
      reachable: false,
      privateAccessBlocked: null,
      error: null,
    };
  }
  try {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(orgId)) throw new Error("Invalid organization.");
    const s3 = new S3Client({ region: getAwsRegion() });
    await withTimeout((signal) =>
      s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `handoffs/${orgId}/`, MaxKeys: 1 }), {
        abortSignal: signal,
      })
    );
    return {
      status: "healthy",
      configured: true,
      reachable: true,
      privateAccessBlocked: null, // Listing confirms scoped access, not public-access-block policy.
      error: null,
    };
  } catch (err) {
    return {
      status: "unavailable",
      configured: true,
      reachable: false,
      privateAccessBlocked: null,
      error: classifySafeError(err, "S3"),
    };
  }
}

export async function checkCloudWatchHealth(orgId: string): Promise<{
  status: ServiceHealthStatus;
  configured: boolean;
  metricsLast3h: Record<string, number> | null;
  error: string | null;
}> {
  if (process.env.ENABLE_CLOUDWATCH_METRICS !== "true") {
    return {
      status: "not-configured",
      configured: false,
      metricsLast3h: null,
      error: null,
    };
  }
  try {
    const probe = await withTimeout((signal) =>
      probeOperationalMetrics(orgId, signal)
    );
    if (!probe.ok) {
      return {
        status: "unavailable",
        configured: true,
        metricsLast3h: null,
        error: classifySafeError(probe.error, "CloudWatch"),
      };
    }
    return {
      status: "healthy",
      configured: true,
      metricsLast3h: probe.metrics,
      error: null,
    };
  } catch (err) {
    return {
      status: "unavailable",
      configured: true,
      metricsLast3h: null,
      error: classifySafeError(err, "CloudWatch"),
    };
  }
}

export function deriveOverallHealth(statuses: ServiceHealthStatus[]): "healthy" | "degraded" | "unavailable" {
  // Primary database (index 0) controls unavailable immediately.
  if (statuses[0] === "unavailable") return "unavailable";
  if (statuses.some((s) => s === "unavailable" || s === "degraded")) {
    return "degraded";
  }
  return "healthy";
}
