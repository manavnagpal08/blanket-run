import { tenantTable } from "@/lib/db/tenant-table";
import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api-helpers";
import { fetchOperationalMetrics } from "@/lib/aws/telemetry";
import { getAwsRegion, getDynamoDocClient, getTableName } from "@/lib/db/client";
import { listLiveDashboardData } from "@/lib/db/repository";
import {
  assertInventoryInvariant,
  assertRequestLineInvariant,
} from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let session;
  try {
    session = await requireAuth(request, { allowedRoles: ["coordinator"], requireCsrf: false });
  } catch (error) {
    return handleApiError(error);
  }
  const region = getAwsRegion();
  const tableName = getTableName();
  const cognitoPoolId = process.env.COGNITO_USER_POOL_ID || null;

  let dynamoStatus = "UNKNOWN";
  let gsi1Status = "NONE";
  let billingMode = "UNKNOWN";
  let dynamoError: string | null = null;

  try {
    const doc = getDynamoDocClient();
    const desc = await doc.send(
      new DescribeTableCommand({ TableName: tableName })
    );
    dynamoStatus = desc.Table?.TableStatus ?? "UNKNOWN";
    billingMode = desc.Table?.BillingModeSummary?.BillingMode ?? "UNKNOWN";
    const gsi1 = desc.Table?.GlobalSecondaryIndexes?.find(
      (g) => g.IndexName === "GSI1"
    );
    gsi1Status = gsi1?.IndexStatus ?? "NONE";
  } catch (err) {
    dynamoStatus = "ERROR";
    dynamoError = err instanceof Error ? err.message : "DynamoDB check failed";
  }

  let invariantCheck: {
    checked: boolean;
    inventoryRecords: number;
    requestLines: number;
    violations: string[];
  } = {
    checked: false,
    inventoryRecords: 0,
    requestLines: 0,
    violations: [],
  };

  // Run live invariant audit only when authenticated (scoped to user's orgId)
  if (session) {
    const data = await listLiveDashboardData(tenantTable(session.orgId), {
      orgId: session.orgId,
      role: session.role,
      userId: session.userId,
    });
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
    };
  }

  const cloudwatchMetrics = session
    ? await fetchOperationalMetrics(session.orgId)
    : null;

  return NextResponse.json({
    ok: dynamoStatus === "ACTIVE" && invariantCheck.violations.length === 0,
    region,
    dynamodb: {
      tableName,
      status: dynamoStatus,
      billingMode,
      gsi1Status,
      error: dynamoError,
    },
    cognito: {
      configured: Boolean(cognitoPoolId && process.env.COGNITO_CLIENT_ID),
      userPoolId: cognitoPoolId,
    },
    s3Archive: {
      configured: Boolean(process.env.S3_ARCHIVE_BUCKET),
      bucket: process.env.S3_ARCHIVE_BUCKET || null,
      privateAccessBlocked: null, // Bucket public-access settings have not been queried.
    },
    cloudwatch: {
      namespace: "BlanketRun/Operations",
      metricsLast3h: cloudwatchMetrics,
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
  });
}
