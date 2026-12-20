import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { writeOffInventoryStock } from "@/lib/db/repository";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import { emitOperationalMetric } from "@/lib/aws/telemetry";
import { inventoryWriteOffSchema } from "@/lib/validation";
import {
  logEvent,
  resolveCorrelationId,
  withCorrelationHeader,
} from "@/lib/observability/logger";

export async function POST(request: Request) {
  const correlationId = resolveCorrelationId(request);
  let orgIdForLog: string | undefined;
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    orgIdForLog = user.orgId;
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.mutation,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return withCorrelationHeader(limited, correlationId);

    const body = await request.json();
    const parsed = inventoryWriteOffSchema.parse(body);
    const inventory = await writeOffInventoryStock({
      ...parsed,
      orgId: user.orgId,
      actor: user.email,
    }, tenantTable(user.orgId));
    logEvent("info", "inventory.written_off", {
      correlationId,
      orgId: user.orgId,
      collectionPointId: parsed.collectionPointId,
      itemType: parsed.itemType,
      quantity: parsed.quantity,
    });
    await emitOperationalMetric({
      metricName: "StockUpdated",
      value: 1,
      orgId: user.orgId,
      correlationId,
    });
    return withCorrelationHeader(
      NextResponse.json({ inventory }, { status: 200 }),
      correlationId
    );
  } catch (err) {
    return handleApiError(err, {
      correlationId,
      orgId: orgIdForLog,
      route: "POST /api/inventory/write-off",
    });
  }
}
