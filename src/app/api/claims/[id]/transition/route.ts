import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { emitOperationalMetric } from "@/lib/aws/telemetry";
import { transitionClaimStatus } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { claimTransitionSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request, {
      allowedRoles: ["coordinator", "volunteer"],
    });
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
    const parsed = claimTransitionSchema.parse(body);

    if (user.role === "volunteer" && parsed.targetStatus === "CANCELLED") {
      throw new Error("FORBIDDEN: Only coordinators can cancel claims.");
    }

    const claim = await transitionClaimStatus({
      claimId: id,
      targetStatus: parsed.targetStatus,
      actor: user.email,
      orgId: user.orgId,
      ownerSub: user.role === "volunteer" ? user.userId : undefined,
      acknowledgedByLabel: parsed.acknowledgedByLabel,
      acknowledgementNote: parsed.acknowledgementNote,
    }, tenantTable(user.orgId));

    if (parsed.targetStatus === "DELIVERED") {
      const deliveredUnits = claim.lines.reduce((s, l) => s + l.quantity, 0);
      await emitOperationalMetric({
        metricName: "UnitsDelivered",
        value: deliveredUnits,
        orgId: user.orgId,
      });
    }

    return NextResponse.json({ claim }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
