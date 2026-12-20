import { describe, expect, it } from "vitest";
import {
  resolveCloudWatchDisplay,
  resolveCognitoDisplay,
  resolveDynamoDisplay,
  resolveGsi1Display,
  resolveInvariantsDisplay,
  resolveOverallHealthBadge,
  resolveS3Display,
  resolveServiceStatusDisplay,
  type AwsHealthSnapshotShape,
} from "./health-status";

function baseSnapshot(overrides: Partial<AwsHealthSnapshotShape> = {}): AwsHealthSnapshotShape {
  return {
    ok: true,
    status: "healthy",
    region: "us-east-1",
    dynamodb: {
      tableName: "tenant-table",
      status: "ACTIVE",
      healthStatus: "healthy",
      billingMode: "PAY_PER_REQUEST",
      gsi1Status: "ACTIVE",
      error: null,
    },
    cognito: {
      configured: true,
      reachable: true,
      status: "healthy",
      userPoolId: null,
      error: null,
    },
    s3Archive: {
      configured: true,
      reachable: true,
      status: "healthy",
      bucket: null,
      privateAccessBlocked: null,
      error: null,
    },
    cloudwatch: {
      configured: true,
      status: "healthy",
      namespace: "BlanketRun/Operations",
      metricsLast3h: { ClaimReserved: 1 },
      error: null,
    },
    invariants: {
      checked: true,
      inventoryRecords: 4,
      requestLines: 6,
      violations: [],
      error: null,
    },
    checkedAt: "2026-12-20T12:00:00.000Z",
    ...overrides,
  };
}

describe("AWS configuration and health status display", () => {
  it("1. shows Configured · Health not checked when configuration exists but health was not checked", () => {
    expect(resolveServiceStatusDisplay({ configured: true, checked: false })).toEqual({
      label: "Configured · Health not checked",
      detail: "Live verification required",
      tone: "unknown",
    });

    // Legacy snapshot with configured: true but missing live health status
    const legacySnap = baseSnapshot({
      cognito: { configured: true, userPoolId: null },
      s3Archive: { configured: true, bucket: null, privateAccessBlocked: null },
      cloudwatch: { configured: true, namespace: "BlanketRun/Operations", metricsLast3h: null },
    });
    expect(resolveCognitoDisplay(legacySnap).label).toBe("Configured · Health not checked");
    expect(resolveS3Display(legacySnap).label).toBe("Configured · Health not checked");
    expect(resolveCloudWatchDisplay(legacySnap).label).toBe("Configured · Health not checked");
  });

  it("2. shows Configured · Healthy only when configuration exists and live check succeeds", () => {
    const snap = baseSnapshot();
    expect(resolveOverallHealthBadge(snap, false)).toEqual({ label: "HEALTHY", tone: "healthy" });
    expect(resolveDynamoDisplay(snap)).toMatchObject({
      label: "Configured · Healthy",
      tone: "healthy",
    });
    expect(resolveGsi1Display(snap)).toMatchObject({
      label: "Configured · Healthy",
      detail: "ACTIVE",
      tone: "healthy",
    });
    expect(resolveCognitoDisplay(snap)).toMatchObject({
      label: "Configured · Healthy",
      detail: "JWKS verified",
      tone: "healthy",
    });
    expect(resolveS3Display(snap)).toMatchObject({
      label: "Configured · Healthy",
      detail: "Reachable · Public access not verified",
      tone: "healthy",
    });
    expect(resolveCloudWatchDisplay(snap)).toMatchObject({
      label: "Configured · Healthy",
      detail: "BlanketRun/Operations",
      tone: "healthy",
    });
    expect(resolveInvariantsDisplay(snap)).toMatchObject({
      label: "Configured · Healthy",
      detail: "0 violations (4 inv, 6 req)",
      tone: "healthy",
    });
  });

  it("3. shows Configured · Degraded / Unavailable on failed live checks and rejects contradictory reachable=false", () => {
    const degraded = baseSnapshot({
      ok: false,
      status: "degraded",
      dynamodb: {
        tableName: "tenant-table",
        status: "ACTIVE",
        healthStatus: "degraded",
        billingMode: "PAY_PER_REQUEST",
        gsi1Status: "UPDATING",
        error: null,
      },
      cognito: {
        configured: true,
        reachable: true,
        status: "degraded",
        userPoolId: null,
        error: "Cognito JWKS response did not include signing keys.",
      },
      s3Archive: {
        configured: true,
        reachable: false,
        status: "unavailable",
        bucket: null,
        privateAccessBlocked: null,
        error: "S3 access denied.",
      },
      cloudwatch: {
        configured: true,
        status: "unavailable",
        namespace: "BlanketRun/Operations",
        metricsLast3h: null,
        error: "CloudWatch credentials unavailable.",
      },
      invariants: {
        checked: true,
        inventoryRecords: 2,
        requestLines: 2,
        violations: ["cp-1/blankets: mismatch"],
      },
    });
    expect(resolveOverallHealthBadge(degraded, false)).toEqual({ label: "DEGRADED", tone: "degraded" });
    expect(resolveDynamoDisplay(degraded).label).toBe("Configured · Degraded");
    expect(resolveGsi1Display(degraded).label).toBe("Configured · Degraded");
    expect(resolveCognitoDisplay(degraded)).toMatchObject({
      label: "Configured · Degraded",
      detail: "Cognito JWKS response did not include signing keys.",
      tone: "degraded",
    });
    expect(resolveS3Display(degraded)).toMatchObject({
      label: "Configured · Unavailable",
      detail: "S3 access denied.",
      tone: "unavailable",
    });
    expect(resolveCloudWatchDisplay(degraded)).toMatchObject({
      label: "Configured · Unavailable",
      detail: "CloudWatch credentials unavailable.",
      tone: "unavailable",
    });
    expect(resolveInvariantsDisplay(degraded)).toMatchObject({
      label: "Configured · Degraded",
      detail: "1 violations",
      tone: "degraded",
    });

    // Contradictory snapshot: status="healthy" but reachable=false must NOT show Healthy
    const contradictory = baseSnapshot({
      cognito: { configured: true, reachable: false, status: "healthy", userPoolId: null },
      s3Archive: { configured: true, reachable: false, status: "healthy", bucket: null, privateAccessBlocked: null },
    });
    expect(resolveCognitoDisplay(contradictory).label).toBe("Configured · Unavailable");
    expect(resolveS3Display(contradictory).label).toBe("Configured · Unavailable");
  });

  it("4. shows Not configured only when required configuration is genuinely missing", () => {
    const unconfigured = baseSnapshot({
      ok: false,
      status: "unavailable",
      dynamodb: {
        tableName: "unconfigured",
        status: "NOT_CONFIGURED",
        healthStatus: "not-configured",
        billingMode: "UNKNOWN",
        gsi1Status: "NONE",
        error: "Organization business table is not configured.",
      },
      cognito: { configured: false, reachable: false, status: "not-configured", userPoolId: null, error: null },
      s3Archive: { configured: false, reachable: false, status: "not-configured", bucket: null, privateAccessBlocked: null, error: null },
      cloudwatch: { configured: false, status: "not-configured", namespace: "BlanketRun/Operations", metricsLast3h: null, error: null },
      invariants: { checked: false, inventoryRecords: 0, requestLines: 0, violations: [], error: null },
    });
    expect(resolveDynamoDisplay(unconfigured)).toMatchObject({
      label: "Not configured",
      tone: "unconfigured",
    });
    expect(resolveGsi1Display(unconfigured).label).toBe("Not configured");
    expect(resolveCognitoDisplay(unconfigured).label).toBe("Not configured");
    expect(resolveS3Display(unconfigured).label).toBe("Not configured");
    expect(resolveCloudWatchDisplay(unconfigured)).toMatchObject({
      label: "Not configured",
      detail: "Metrics disabled",
      tone: "unconfigured",
    });
    expect(resolveInvariantsDisplay(unconfigured).label).toBe("Not configured");
  });

  it("5 & 6. Practice Mode without live health results reports Status unknown (never Not configured or CHECKING)", () => {
    expect(resolveOverallHealthBadge(null, false)).toEqual({
      label: "NOT CHECKED",
      tone: "unknown",
    });
    expect(resolveOverallHealthBadge(null, false, "Authenticated coordinator session required for live AWS health verification.")).toEqual({
      label: "AUTH REQUIRED",
      tone: "unknown",
    });
    expect(resolveOverallHealthBadge(null, false, "Unable to reach the health check endpoint.")).toEqual({
      label: "UNAVAILABLE",
      tone: "unavailable",
    });

    expect(resolveDynamoDisplay(null).label).toBe("Status unknown");
    expect(resolveGsi1Display(null).label).toBe("Status unknown");
    expect(resolveCognitoDisplay(null).label).toBe("Status unknown");
    expect(resolveS3Display(null).label).toBe("Status unknown");
    expect(resolveCloudWatchDisplay(null).label).toBe("Status unknown");
    expect(resolveInvariantsDisplay(null).label).toBe("Status unknown");

    // Ensure namespace alone without status never reports Healthy or Not configured
    const namespaceOnly = baseSnapshot({
      cloudwatch: { namespace: "BlanketRun/Operations", metricsLast3h: null },
    });
    expect(resolveCloudWatchDisplay(namespaceOnly).label).toBe("Status unknown");
  });

  it("7 & 8. handles unavailable DB in Live Mode and never exposes sensitive identifiers in display output", () => {
    const dbDown = baseSnapshot({
      ok: false,
      status: "unavailable",
      dynamodb: {
        tableName: "tenant-table",
        status: "UNAVAILABLE",
        healthStatus: "unavailable",
        billingMode: "UNKNOWN",
        gsi1Status: "NONE",
        error: "DynamoDB check timed out.",
      },
      invariants: { checked: false, inventoryRecords: 0, requestLines: 0, violations: [], error: null },
    });
    expect(resolveOverallHealthBadge(dbDown, false)).toEqual({ label: "UNAVAILABLE", tone: "unavailable" });
    expect(resolveDynamoDisplay(dbDown)).toMatchObject({
      label: "Configured · Unavailable",
      detail: "DynamoDB check timed out.",
      tone: "unavailable",
    });
    expect(resolveGsi1Display(dbDown).label).toBe("Configured · Unavailable");
    expect(resolveInvariantsDisplay(dbDown).label).toBe("Configured · Unavailable");

    const serialized = JSON.stringify([
      resolveDynamoDisplay(dbDown),
      resolveCognitoDisplay(dbDown),
      resolveS3Display(dbDown),
      resolveCloudWatchDisplay(dbDown),
    ]);
    expect(serialized).not.toContain("us-east-1_");
    expect(serialized).not.toContain("arn:aws");
    expect(serialized).not.toContain("blanket-run");
  });
});
