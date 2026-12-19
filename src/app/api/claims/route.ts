import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { emitOperationalMetric } from "@/lib/aws/telemetry";
import { createAtomicClaim } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClaimSchema } from "@/lib/validation";

export async function POST(request: Request) {
  let orgIdForMetric: string | undefined;
  try {
    const user = await requireAuth(request, {
      allowedRoles: ["coordinator", "volunteer"],
    });
    orgIdForMetric = user.orgId;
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

    const body = await request.json();
    const parsed = createClaimSchema.parse(body);
    // Derive claim ownership and actor exclusively from verified server session
    const result = await createAtomicClaim({
      ...parsed,
      ownerSub: user.userId,
      orgId: user.orgId,
      volunteerLabel: user.email,
    }, tenantTable(user.orgId));

    if (!result.idempotentReplay) {
      await emitOperationalMetric({
        metricName: "ClaimReserved",
        value: 1,
        orgId: user.orgId,
      });
    }

    return NextResponse.json(result, {
      status: result.idempotentReplay ? 200 : 201,
    });
  } catch (err) {
    if (
      orgIdForMetric &&
      err instanceof Error &&
      err.message.startsWith("CONFLICT:")
    ) {
      await emitOperationalMetric({
        metricName: "ClaimConflictBlocked",
        value: 1,
        orgId: orgIdForMetric,
      });
    }
    return handleApiError(err);
  }
}
