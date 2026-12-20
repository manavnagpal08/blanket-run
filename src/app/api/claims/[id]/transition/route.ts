import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { emitOperationalMetric } from "@/lib/aws/telemetry";
import { transitionClaimStatus } from "@/lib/db/repository";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import { claimTransitionSchema } from "@/lib/validation";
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
  const startedAt = Date.now();
  let orgIdForLog: string | undefined;
  let claimIdForLog: string | undefined;
  try {
    const user = await requireAuth(request, {
      allowedRoles: ["coordinator", "volunteer"],
    });
    orgIdForLog = user.orgId;
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.mutation,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return withCorrelationHeader(limited, correlationId);

    const { id } = await context.params;
    claimIdForLog = id;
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

    const unitCount = Array.isArray(claim?.lines)
      ? claim.lines.reduce((s, l) => s + l.quantity, 0)
      : 0;
    logEvent("info", "claim.transitioned", {
      correlationId,
      orgId: user.orgId,
      claimId: id,
      targetStatus: parsed.targetStatus,
      unitCount,
      durationMs: Date.now() - startedAt,
    });

    if (parsed.targetStatus === "DELIVERED") {
      await Promise.all([
        emitOperationalMetric({
          metricName: "UnitsDelivered",
          value: unitCount,
          orgId: user.orgId,
          correlationId,
        }),
        emitOperationalMetric({
          metricName: "DeliveryCompleted",
          value: 1,
          orgId: user.orgId,
          correlationId,
        }),
      ]);
    }

    return withCorrelationHeader(
      NextResponse.json({ claim }, { status: 200 }),
      correlationId
    );
  } catch (err) {
    if (orgIdForLog && err instanceof Error) {
      if (err.message.startsWith("CONFLICT:")) {
        logEvent("warn", "claim.transition_conflict", {
          correlationId,
          orgId: orgIdForLog,
          claimId: claimIdForLog,
          route: "POST /api/claims/[id]/transition",
          durationMs: Date.now() - startedAt,
        });
        await emitOperationalMetric({
          metricName: "ClaimConflictBlocked",
          value: 1,
          orgId: orgIdForLog,
          correlationId,
        });
      } else if (
        !err.message.startsWith("INVALID_INPUT:") &&
        !err.message.startsWith("UNAUTHORIZED:") &&
        !err.message.startsWith("FORBIDDEN:") &&
        !err.message.startsWith("NOT_FOUND:") &&
        err.name !== "ZodError"
      ) {
        logEvent("error", "transaction.failed", {
          correlationId,
          orgId: orgIdForLog,
          claimId: claimIdForLog,
          route: "POST /api/claims/[id]/transition",
          errorName: err.name || "Error",
          durationMs: Date.now() - startedAt,
        });
        await emitOperationalMetric({
          metricName: "TransactionFailed",
          value: 1,
          orgId: orgIdForLog,
          correlationId,
        });
      }
    }
    return handleApiError(err, {
      correlationId,
      orgId: orgIdForLog,
      route: "POST /api/claims/[id]/transition",
    });
  }
}
