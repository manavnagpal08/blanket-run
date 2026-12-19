import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import {
  archiveShiftHandoffToS3,
  listShiftHandoffsFromS3,
} from "@/lib/aws/s3-archive";
import { emitOperationalMetric } from "@/lib/aws/telemetry";
import { getTableName } from "@/lib/db/client";
import { listLiveDashboardData } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  assertInventoryInvariant,
  assertRequestLineInvariant,
} from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const rl = checkRateLimit({
      key: `read:${user.userId}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const result = await listShiftHandoffsFromS3({
      orgId: user.orgId,
      limit: 10,
      expiresInSeconds: 60,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const rl = checkRateLimit({
      key: `mut:${user.userId}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const data = await listLiveDashboardData(tenantTable(user.orgId), {
      orgId: user.orgId,
      role: user.role,
      userId: user.userId,
    });

    const violations: string[] = [];
    for (const inv of data.inventory) {
      try {
        assertInventoryInvariant(inv);
      } catch (e) {
        violations.push(e instanceof Error ? e.message : "inventory invariant");
      }
    }
    for (const req of data.requests) {
      for (const line of req.items) {
        try {
          assertRequestLineInvariant(line);
        } catch (e) {
          violations.push(e instanceof Error ? e.message : "request invariant");
        }
      }
    }

    const totals = data.inventory.reduce(
      (acc, inv) => ({
        available: acc.available + inv.available,
        reserved: acc.reserved + inv.reserved,
        delivered: acc.delivered + inv.delivered,
        writtenOff: acc.writtenOff + (inv.writtenOff ?? 0),
      }),
      { available: 0, reserved: 0, delivered: 0, writtenOff: 0 }
    );

    const archived = await archiveShiftHandoffToS3({
      orgId: user.orgId,
      actor: user.email,
      snapshot: {
        collectionPointsCount: data.collectionPoints.length,
        sheltersCount: data.shelters.length,
        activeRequestsCount: data.requests.length,
        claimsCount: data.claims.length,
        totals,
        invariantViolations: violations.length,
      },
    });

    await emitOperationalMetric({
      metricName: "HandoffArchived",
      value: 1,
      orgId: user.orgId,
    });

    return NextResponse.json(archived, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
