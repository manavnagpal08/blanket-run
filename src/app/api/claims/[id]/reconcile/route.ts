import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { tenantTable } from "@/lib/db/tenant-table";
import { handleApiError } from "@/lib/api-helpers";
import { reconcileClaim } from "@/lib/db/reconcile";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import { emitOperationalMetric } from "@/lib/aws/telemetry";
import {
  logEvent,
  resolveCorrelationId,
  withCorrelationHeader,
} from "@/lib/observability/logger";

const schema = z.object({ operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/), lines: z.array(z.object({ itemType: z.enum(["blankets", "jackets"]), returned: z.number().int().nonnegative(), lost: z.number().int().nonnegative() })).min(1).max(2) });
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const correlationId = resolveCorrelationId(request);
  const startedAt = Date.now();
  let orgIdForLog: string | undefined;
  let claimIdForLog: string | undefined;
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    orgIdForLog = user.orgId;
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.mutation,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return withCorrelationHeader(limited, correlationId);
    const parsed = schema.parse(await request.json());
    const { id } = await context.params;
    claimIdForLog = id;
    const result = await reconcileClaim(
      { ...parsed, claimId: id, actor: user.userId, orgId: user.orgId },
      tenantTable(user.orgId)
    );
    const returnedUnits = parsed.lines.reduce((s, l) => s + l.returned, 0);
    const lostUnits = parsed.lines.reduce((s, l) => s + l.lost, 0);
    logEvent("info", result.replay ? "claim.reconcile_replay" : "claim.reconciled", {
      correlationId,
      orgId: user.orgId,
      claimId: id,
      returnedUnits,
      lostUnits,
      durationMs: Date.now() - startedAt,
    });
    if (!result.replay) {
      await emitOperationalMetric({
        metricName: "ReconciliationCompleted",
        value: 1,
        orgId: user.orgId,
        correlationId,
      });
    }
    return withCorrelationHeader(NextResponse.json(result), correlationId);
  } catch (error) {
    if (orgIdForLog && error instanceof Error) {
      if (error.message.startsWith("CONFLICT:")) {
        logEvent("warn", "claim.reconcile_conflict", {
          correlationId,
          orgId: orgIdForLog,
          claimId: claimIdForLog,
          route: "POST /api/claims/[id]/reconcile",
        });
      } else if (
        !error.message.startsWith("INVALID_INPUT:") &&
        !error.message.startsWith("UNAUTHORIZED:") &&
        !error.message.startsWith("FORBIDDEN:") &&
        !error.message.startsWith("NOT_FOUND:") &&
        error.name !== "ZodError"
      ) {
        logEvent("error", "transaction.failed", {
          correlationId,
          orgId: orgIdForLog,
          claimId: claimIdForLog,
          route: "POST /api/claims/[id]/reconcile",
          errorName: error.name || "Error",
        });
        await emitOperationalMetric({
          metricName: "TransactionFailed",
          value: 1,
          orgId: orgIdForLog,
          correlationId,
        });
      }
    }
    return handleApiError(error, {
      correlationId,
      orgId: orgIdForLog,
      route: "POST /api/claims/[id]/reconcile",
    });
  }
}
