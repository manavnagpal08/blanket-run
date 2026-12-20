import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import {
  checkCloudWatchHealth,
  checkCognitoHealth,
  checkDynamoHealth,
  checkS3Health,
  deriveOverallHealth,
  type ServiceHealthStatus,
} from "@/lib/aws/health-checks";
import { CLOUDWATCH_NAMESPACE } from "@/lib/aws/telemetry";
import { getAwsRegion } from "@/lib/db/client";
import { listLiveDashboardData } from "@/lib/db/repository";
import { tenantTable } from "@/lib/db/tenant-table";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import {
  assertInventoryInvariant,
  assertRequestLineInvariant,
} from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let session;
  try {
    session = await requireAuth(request, {
      allowedRoles: ["coordinator"],
      requireCsrf: false,
    });
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.health,
      key: `${session.orgId}:${session.userId}`,
    });
    if (limited) return limited;
  } catch (error) {
    return handleApiError(error);
  }

  const region = getAwsRegion();

  let resolvedTableName: string | null = null;
  let tenantConfigError: string | null = null;
  try {
    resolvedTableName = tenantTable(session.orgId);
  } catch {
    tenantConfigError = "Organization business table is not configured.";
  }

  const [dynamo, cognito, s3, cloudwatch] = await Promise.all([
    resolvedTableName
      ? checkDynamoHealth(resolvedTableName)
      : Promise.resolve({
          healthStatus: "not-configured" as ServiceHealthStatus,
          status: "NOT_CONFIGURED",
          billingMode: "UNKNOWN",
          gsi1Status: "NONE",
          error: tenantConfigError,
        }),
    checkCognitoHealth(),
    checkS3Health(session.orgId),
    checkCloudWatchHealth(session.orgId),
  ]);

  let invariantCheck: {
    checked: boolean;
    inventoryRecords: number;
    requestLines: number;
    violations: string[];
    error?: string | null;
  } = {
    checked: false,
    inventoryRecords: 0,
    requestLines: 0,
    violations: [],
    error: null,
  };

  if (resolvedTableName && dynamo.healthStatus === "healthy") {
    try {
      const data = await listLiveDashboardData(
        resolvedTableName,
        {
          orgId: session.orgId,
          role: session.role,
          userId: session.userId,
        },
        {
          entityTypes: ["COLLECTION_POINT", "INVENTORY", "REQUEST", "REQUEST_ITEM"],
          includeAuditEvents: false,
          includeClaimHistory: false,
        }
      );
      const violations: string[] = [];
      let requestLines = 0;

      for (const inv of data.inventory) {
        try {
          assertInventoryInvariant(inv);
        } catch (e) {
          violations.push(
            `${inv.collectionPointId}/${inv.itemType}: ${e instanceof Error ? e.message : "invalid"}`
          );
        }
      }
      for (const req of data.requests) {
        for (const line of req.items) {
          requestLines += 1;
          try {
            assertRequestLineInvariant(line);
          } catch (e) {
            violations.push(
              `${req.id}/${line.itemType}: ${e instanceof Error ? e.message : "invalid"}`
            );
          }
        }
      }

      invariantCheck = {
        checked: true,
        inventoryRecords: data.inventory.length,
        requestLines,
        violations,
        error: null,
      };
    } catch {
      invariantCheck = {
        checked: false,
        inventoryRecords: 0,
        requestLines: 0,
        violations: [],
        error: "Invariant verification failed.",
      };
    }
  }

  let overallStatus = deriveOverallHealth([
    dynamo.healthStatus === "not-configured" ? "unavailable" : dynamo.healthStatus,
    cognito.status,
    s3.status,
    cloudwatch.status,
  ]);
  if (
    overallStatus === "healthy" &&
    (!invariantCheck.checked || invariantCheck.violations.length > 0)
  ) {
    overallStatus = "degraded";
  }

  return NextResponse.json(
    {
      ok: overallStatus === "healthy",
      status: overallStatus,
      region,
      dynamodb: {
        // Mask raw internal table name while preserving schema compatibility.
        tableName: resolvedTableName ? "tenant-table" : "unconfigured",
        status: dynamo.status,
        healthStatus: dynamo.healthStatus,
        billingMode: dynamo.billingMode,
        gsi1Status: dynamo.gsi1Status,
        error: dynamo.error,
      },
      cognito: {
        configured: cognito.configured,
        reachable: cognito.reachable,
        status: cognito.status,
        userPoolId: null, // Do not expose Cognito pool identifier.
        error: cognito.error,
      },
      s3Archive: {
        configured: s3.configured,
        reachable: s3.reachable,
        status: s3.status,
        bucket: null, // Do not expose bucket identifier.
        privateAccessBlocked: s3.privateAccessBlocked,
        error: s3.error,
      },
      cloudwatch: {
        configured: cloudwatch.configured,
        status: cloudwatch.status,
        namespace: CLOUDWATCH_NAMESPACE,
        metricsLast3h: cloudwatch.metricsLast3h,
        error: cloudwatch.error,
      },
      security: {
        httpOnlyCookies: true,
        csrfProtection: true,
        rbacRoles: ["coordinator", "volunteer"],
        orgIsolation: null, // A status endpoint cannot certify tenant isolation.
        sessionRevocationInDynamo: true,
      },
      invariants: invariantCheck,
      checkedAt: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
