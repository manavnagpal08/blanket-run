import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { emitOperationalMetric } from "@/lib/aws/telemetry";
import { createAtomicClaim } from "@/lib/db/repository";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import { createClaimSchema } from "@/lib/validation";
import {
  logEvent,
  resolveCorrelationId,
  withCorrelationHeader,
} from "@/lib/observability/logger";

export async function POST(request: Request) {
  const correlationId = resolveCorrelationId(request);
  const startedAt = Date.now();
  let orgIdForMetric: string | undefined;
  try {
    const user = await requireAuth(request, {
      allowedRoles: ["coordinator", "volunteer"],
    });
    orgIdForMetric = user.orgId;
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.mutation,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return withCorrelationHeader(limited, correlationId);

    const body = await request.json();
    const parsed = createClaimSchema.parse(body);
    // Derive claim ownership and actor exclusively from verified server session
    const result = await createAtomicClaim({
      ...parsed,
      ownerSub: user.userId,
      orgId: user.orgId,
      volunteerLabel: user.email,
    }, tenantTable(user.orgId));

    const lines = Array.isArray(result.claim?.lines) ? result.claim.lines : [];
    const unitCount = lines.reduce((sum, l) => sum + l.quantity, 0);
    logEvent("info", result.idempotentReplay ? "claim.idempotent_replay" : "claim.reserved", {
      correlationId,
      orgId: user.orgId,
      claimId: result.claim?.id,
      collectionPointId: parsed.collectionPointId,
      shelterId: parsed.shelterId,
      requestId: parsed.requestId,
      lineCount: lines.length,
      unitCount,
      durationMs: Date.now() - startedAt,
    });

    if (!result.idempotentReplay) {
      await emitOperationalMetric({
        metricName: "ClaimReserved",
        value: 1,
        orgId: user.orgId,
        correlationId,
      });
    }

    return withCorrelationHeader(
      NextResponse.json(result, {
        status: result.idempotentReplay ? 200 : 201,
      }),
      correlationId
    );
  } catch (err) {
    if (orgIdForMetric && err instanceof Error) {
      if (err.message.startsWith("CONFLICT:")) {
        logEvent("warn", "claim.conflict", {
          correlationId,
          orgId: orgIdForMetric,
          route: "POST /api/claims",
          durationMs: Date.now() - startedAt,
        });
        await emitOperationalMetric({
          metricName: "ClaimConflictBlocked",
          value: 1,
          orgId: orgIdForMetric,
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
          orgId: orgIdForMetric,
          route: "POST /api/claims",
          errorName: err.name || "Error",
          durationMs: Date.now() - startedAt,
        });
        await emitOperationalMetric({
          metricName: "TransactionFailed",
          value: 1,
          orgId: orgIdForMetric,
          correlationId,
        });
      }
    }
    return handleApiError(err, {
      correlationId,
      orgId: orgIdForMetric,
      route: "POST /api/claims",
    });
  }
}
