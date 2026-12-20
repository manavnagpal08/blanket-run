import type { ServiceHealthStatus } from "./health-checks";

export type HealthDisplayTone =
  | "healthy"
  | "degraded"
  | "unavailable"
  | "unconfigured"
  | "unknown";

export interface HealthDisplayItem {
  label: string;
  detail: string | null;
  tone: HealthDisplayTone;
}

export interface AwsHealthSnapshotShape {
  ok: boolean;
  status?: "healthy" | "degraded" | "unavailable";
  region: string;
  dynamodb: {
    tableName: string;
    status: string;
    healthStatus?: ServiceHealthStatus;
    billingMode: string;
    gsi1Status: string;
    error: string | null;
  };
  cognito: {
    configured: boolean;
    reachable?: boolean;
    status?: ServiceHealthStatus;
    userPoolId: string | null;
    error?: string | null;
  };
  s3Archive?: {
    configured: boolean;
    reachable?: boolean;
    status?: ServiceHealthStatus;
    bucket: string | null;
    privateAccessBlocked: boolean | null;
    error?: string | null;
  };
  cloudwatch?: {
    configured?: boolean;
    status?: ServiceHealthStatus;
    namespace: string;
    metricsLast3h: Record<string, number> | null;
    error?: string | null;
  };
  invariants: {
    checked: boolean;
    inventoryRecords: number;
    requestLines: number;
    violations: string[];
    error?: string | null;
  };
  checkedAt: string;
}

export function resolveServiceStatusDisplay(params: {
  configured?: boolean;
  status?: ServiceHealthStatus;
  checked: boolean;
  error?: string | null;
  detailWhenHealthy?: string | null;
  detailWhenUnconfigured?: string | null;
}): HealthDisplayItem {
  const {
    configured,
    status,
    checked,
    error = null,
    detailWhenHealthy = null,
    detailWhenUnconfigured = null,
  } = params;

  if (!checked) {
    if (configured === true) {
      return {
        label: "Configured · Health not checked",
        detail: "Live verification required",
        tone: "unknown",
      };
    }
    if (configured === false) {
      return {
        label: "Not configured",
        detail: detailWhenUnconfigured,
        tone: "unconfigured",
      };
    }
    return {
      label: "Status unknown",
      detail: "Live verification required",
      tone: "unknown",
    };
  }

  if (status === "not-configured" || configured === false) {
    return {
      label: "Not configured",
      detail: error ?? detailWhenUnconfigured,
      tone: "unconfigured",
    };
  }
  if (status === "healthy") {
    return {
      label: "Configured · Healthy",
      detail: detailWhenHealthy,
      tone: "healthy",
    };
  }
  if (status === "degraded") {
    return {
      label: "Configured · Degraded",
      detail: error,
      tone: "degraded",
    };
  }
  if (status === "unavailable") {
    return {
      label: "Configured · Unavailable",
      detail: error,
      tone: "unavailable",
    };
  }
  if (configured === true) {
    return {
      label: "Configured · Health not checked",
      detail: error,
      tone: "unknown",
    };
  }
  return {
    label: "Status unknown",
    detail: error,
    tone: "unknown",
  };
}

export function resolveOverallHealthBadge(
  health: AwsHealthSnapshotShape | null,
  healthLoading: boolean,
  healthError?: string | null
): { label: string; tone: HealthDisplayTone } {
  if (healthLoading) {
    return { label: "CHECKING", tone: "unknown" };
  }
  if (!health) {
    if (healthError) {
      return healthError.toLowerCase().includes("session required")
        ? { label: "AUTH REQUIRED", tone: "unknown" }
        : { label: "UNAVAILABLE", tone: "unavailable" };
    }
    return { label: "NOT CHECKED", tone: "unknown" };
  }

  if (health.status === "healthy") return { label: "HEALTHY", tone: "healthy" };
  if (health.status === "degraded") return { label: "DEGRADED", tone: "degraded" };
  if (health.status === "unavailable") return { label: "UNAVAILABLE", tone: "unavailable" };

  // Fallback for snapshots lacking top-level `status`
  if (health.dynamodb.healthStatus === "unavailable" || health.dynamodb.status === "UNAVAILABLE") {
    return { label: "UNAVAILABLE", tone: "unavailable" };
  }
  if (health.dynamodb.healthStatus === "not-configured" || health.dynamodb.status === "NOT_CONFIGURED") {
    return { label: "NOT CONFIGURED", tone: "unconfigured" };
  }
  if (health.ok && health.dynamodb.status === "ACTIVE") {
    return { label: "HEALTHY", tone: "healthy" };
  }
  return { label: "DEGRADED", tone: "degraded" };
}

export function resolveDynamoDisplay(
  health: AwsHealthSnapshotShape | null
): HealthDisplayItem {
  if (!health) {
    return {
      label: "Status unknown",
      detail: "Live verification required",
      tone: "unknown",
    };
  }
  const db = health.dynamodb;
  const derivedStatus: ServiceHealthStatus | undefined =
    db.healthStatus ??
    (db.status === "NOT_CONFIGURED"
      ? "not-configured"
      : db.status === "ACTIVE"
        ? "healthy"
        : db.status === "UNAVAILABLE"
          ? "unavailable"
          : db.status === "UPDATING"
            ? "degraded"
            : undefined);

  const configured =
    derivedStatus === "not-configured" || db.tableName === "unconfigured"
      ? false
      : derivedStatus !== undefined
        ? true
        : undefined;

  const billingDetail =
    db.billingMode && db.billingMode !== "UNKNOWN" ? db.billingMode : null;
  const healthyDetail =
    db.tableName && db.tableName !== "unconfigured"
      ? [db.tableName, billingDetail].filter(Boolean).join(" · ")
      : billingDetail;

  return resolveServiceStatusDisplay({
    configured,
    status: derivedStatus,
    checked: true,
    error: db.error,
    detailWhenHealthy: healthyDetail,
  });
}

export function resolveGsi1Display(
  health: AwsHealthSnapshotShape | null
): HealthDisplayItem {
  if (!health) {
    return { label: "Status unknown", detail: null, tone: "unknown" };
  }
  const db = health.dynamodb;
  if (db.healthStatus === "not-configured" || db.status === "NOT_CONFIGURED") {
    return { label: "Not configured", detail: null, tone: "unconfigured" };
  }
  if (db.healthStatus === "unavailable" || db.status === "UNAVAILABLE") {
    return {
      label: "Configured · Unavailable",
      detail: "Table unreachable",
      tone: "unavailable",
    };
  }
  if (db.gsi1Status === "ACTIVE") {
    return { label: "Configured · Healthy", detail: "ACTIVE", tone: "healthy" };
  }
  if (db.gsi1Status === "NONE") {
    return { label: "Not configured", detail: "Not present", tone: "unconfigured" };
  }
  if (db.gsi1Status) {
    return {
      label: "Configured · Degraded",
      detail: db.gsi1Status,
      tone: "degraded",
    };
  }
  return { label: "Status unknown", detail: null, tone: "unknown" };
}

export function resolveCognitoDisplay(
  health: AwsHealthSnapshotShape | null
): HealthDisplayItem {
  if (!health) {
    return resolveServiceStatusDisplay({ checked: false });
  }
  const effectiveStatus =
    health.cognito.status === "healthy" && health.cognito.reachable === false
      ? "unavailable"
      : health.cognito.status;
  return resolveServiceStatusDisplay({
    configured: health.cognito.configured,
    status: effectiveStatus,
    checked: true,
    error: health.cognito.error ?? null,
    detailWhenHealthy: health.cognito.reachable ? "JWKS verified" : null,
  });
}

export function resolveS3Display(
  health: AwsHealthSnapshotShape | null
): HealthDisplayItem {
  if (!health || !health.s3Archive) {
    return resolveServiceStatusDisplay({ checked: false });
  }
  const effectiveStatus =
    health.s3Archive.status === "healthy" && health.s3Archive.reachable === false
      ? "unavailable"
      : health.s3Archive.status;
  const healthyDetail =
    health.s3Archive.privateAccessBlocked === true
      ? "Reachable · Private access blocked"
      : "Reachable · Public access not verified";
  return resolveServiceStatusDisplay({
    configured: health.s3Archive.configured,
    status: effectiveStatus,
    checked: true,
    error: health.s3Archive.error ?? null,
    detailWhenHealthy: healthyDetail,
  });
}

export function resolveCloudWatchDisplay(
  health: AwsHealthSnapshotShape | null
): HealthDisplayItem {
  if (!health || !health.cloudwatch) {
    return resolveServiceStatusDisplay({ checked: false });
  }
  const cw = health.cloudwatch;
  const configured =
    typeof cw.configured === "boolean"
      ? cw.configured
      : cw.status === "not-configured"
        ? false
        : cw.status
          ? true
          : undefined;
  return resolveServiceStatusDisplay({
    configured,
    status: cw.status,
    checked: true,
    error: cw.error ?? null,
    detailWhenHealthy: cw.namespace || null,
    detailWhenUnconfigured: "Metrics disabled",
  });
}

export function resolveInvariantsDisplay(
  health: AwsHealthSnapshotShape | null
): HealthDisplayItem {
  if (!health) {
    return {
      label: "Status unknown",
      detail: "Coordinator session required",
      tone: "unknown",
    };
  }
  if (health.invariants.checked) {
    if (health.invariants.violations.length === 0) {
      return {
        label: "Configured · Healthy",
        detail: `0 violations (${health.invariants.inventoryRecords} inv, ${health.invariants.requestLines} req)`,
        tone: "healthy",
      };
    }
    return {
      label: "Configured · Degraded",
      detail: `${health.invariants.violations.length} violations`,
      tone: "degraded",
    };
  }
  if (health.invariants.error) {
    return {
      label: "Configured · Unavailable",
      detail: health.invariants.error,
      tone: "unavailable",
    };
  }
  if (
    health.dynamodb.healthStatus === "not-configured" ||
    health.dynamodb.status === "NOT_CONFIGURED"
  ) {
    return {
      label: "Not configured",
      detail: "Table not configured",
      tone: "unconfigured",
    };
  }
  if (
    health.dynamodb.healthStatus === "unavailable" ||
    health.dynamodb.status === "UNAVAILABLE"
  ) {
    return {
      label: "Configured · Unavailable",
      detail: "Table unreachable",
      tone: "unavailable",
    };
  }
  return {
    label: "Status unknown",
    detail: "Not verified",
    tone: "unknown",
  };
}
