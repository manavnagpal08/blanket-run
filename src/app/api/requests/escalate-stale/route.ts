import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { isRequestStale } from "@/lib/coverage";
import { getDynamoDocClient } from "@/lib/db/client";
import { tenantTable } from "@/lib/db/tenant-table";
import { listLiveDashboardData } from "@/lib/db/repository";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import { getOutstandingQuantity } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.heavyMutation,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return limited;

    const tableName = tenantTable(user.orgId);
    const data = await listLiveDashboardData(
      tableName,
      {
        orgId: user.orgId,
        role: user.role,
        userId: user.userId,
      },
      {
        entityTypes: ["REQUEST", "REQUEST_ITEM"],
        includeAuditEvents: false,
        includeClaimHistory: false,
      }
    );

    const now = new Date();
    const candidates = data.requests.filter((req) => {
      const hasOutstanding = req.items.some(
        (item) => getOutstandingQuantity(item) > 0
      );
      return (
        hasOutstanding &&
        isRequestStale(req.lastConfirmedAt, now, 18) &&
        req.priority !== "urgent"
      );
    });

    const escalatedRequestIds: string[] = [];
    for (const req of candidates) {
      const outstandingLine = req.items.find((item) => getOutstandingQuantity(item) > 0)!;
      try {
        await getDynamoDocClient().send(new TransactWriteCommand({ TransactItems: [{ Update: {
          TableName: tableName,
          Key: { PK: `REQUEST#${req.id}`, SK: "METADATA" },
          UpdateExpression: "SET priority = :urgent, updatedAt = :now, auditTrail = list_append(if_not_exists(auditTrail, :empty), :audit)",
          ConditionExpression: "attribute_exists(PK) AND priority = :previous AND lastConfirmedAt = :confirmed AND orgId = :org",
          ExpressionAttributeValues: {
            ":urgent": "urgent", ":previous": req.priority, ":confirmed": req.lastConfirmedAt,
            ":org": user.orgId, ":now": now.toISOString(), ":empty": [],
            ":audit": [{ at: now.toISOString(), actor: user.email, action: "REQUEST_ESCALATED", detail: "Stale request priority raised without reconfirming need" }],
          },
        } }, { ConditionCheck: {
          TableName: tableName,
          Key: { PK: `REQUEST#${req.id}`, SK: `ITEM#${outstandingLine.itemType}` },
          ConditionExpression: "attribute_exists(PK) AND outstanding > :zero",
          ExpressionAttributeValues: { ":zero": 0 },
        } }] }));
        escalatedRequestIds.push(req.id);
      } catch (error) {
        const e = error as { name?: string; CancellationReasons?: Array<{ Code?: string }> };
        if (e?.name !== "TransactionCanceledException" || !e.CancellationReasons?.some((r) => r.Code === "ConditionalCheckFailed")) throw error;
      }
    }

    return NextResponse.json(
      {
        escalatedCount: escalatedRequestIds.length,
        escalatedRequestIds,
      },
      { status: 200 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
