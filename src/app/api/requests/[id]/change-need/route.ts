import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { emitOperationalMetric } from "@/lib/aws/telemetry";
import { proposeRequestItemChange } from "@/lib/db/repository";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import { proposeRequestChangeSchema } from "@/lib/validation";
import {
  logEvent,
  resolveCorrelationId,
  withCorrelationHeader,
} from "@/lib/observability/logger";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    const body = await request.json();
    const parsed = proposeRequestChangeSchema.parse(body);
    const result = await proposeRequestItemChange({
      requestId: id,
      itemType: parsed.itemType,
      proposedRequested: parsed.proposedRequested,
      actor: user.email,
      orgId: user.orgId,
    }, tenantTable(user.orgId));

    logEvent(result.reviewRequired ? "warn" : "info", "request.need_change_proposed", {
      correlationId,
      orgId: user.orgId,
      requestId: id,
      itemType: parsed.itemType,
      applied: result.applied,
      reviewRequired: result.reviewRequired,
    });

    if (result.reviewRequired) {
      await emitOperationalMetric({
        metricName: "NeedChangeException",
        value: 1,
        orgId: user.orgId,
        correlationId,
      });
    }

    return withCorrelationHeader(
      NextResponse.json(result, { status: 200 }),
      correlationId
    );
  } catch (err) {
    return handleApiError(err, {
      correlationId,
      orgId: orgIdForLog,
      route: "POST /api/requests/[id]/change-need",
    });
  }
}
