import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { emitOperationalMetric } from "@/lib/aws/telemetry";
import { proposeRequestItemChange } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { proposeRequestChangeSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const rl = checkRateLimit({
      key: `mut:${user.userId}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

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

    if (result.reviewRequired) {
      await emitOperationalMetric({
        metricName: "NeedChangeException",
        value: 1,
        orgId: user.orgId,
      });
    }

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
