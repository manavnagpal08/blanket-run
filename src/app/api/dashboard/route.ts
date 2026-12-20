import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { rankTonightsCoverage } from "@/lib/coverage";
import { getTableName } from "@/lib/db/client";
import { listLiveDashboardData } from "@/lib/db/repository";
import { parsePaginationLimit } from "@/lib/db/query-helpers";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireAuth(request, {
      allowedRoles: ["coordinator", "volunteer"],
      requireCsrf: false,
    });
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.dashboard,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return limited;

    const url = new URL(request.url);
    const rawClaimsLimit = url.searchParams.get("claimsLimit");
    const rawClaimsCursor = url.searchParams.get("claimsCursor");
    const claimsLimit = rawClaimsLimit !== null ? parsePaginationLimit(rawClaimsLimit, 50, 200) : null;
    let claimsOffset = 0;
    if (rawClaimsCursor !== null) {
      try {
        const decoded = JSON.parse(Buffer.from(rawClaimsCursor, "base64url").toString("utf8")) as {
          offset?: unknown;
          orgId?: unknown;
        };
        if (decoded.orgId !== user.orgId) {
          throw new Error("FORBIDDEN: Pagination cursor does not match organization scope.");
        }
        if (typeof decoded.offset !== "number" || !Number.isSafeInteger(decoded.offset) || decoded.offset < 0) {
          throw new Error("INVALID_INPUT: Invalid pagination cursor.");
        }
        claimsOffset = decoded.offset;
      } catch (err) {
        if (err instanceof Error && (err.message.startsWith("FORBIDDEN:") || err.message.startsWith("INVALID_INPUT:"))) {
          throw err;
        }
        throw new Error("INVALID_INPUT: Invalid pagination cursor.");
      }
    }

    const data = await listLiveDashboardData(
      tenantTable(user.orgId),
      {
        orgId: user.orgId,
        role: user.role,
        userId: user.userId,
      },
      {
        includeAuditEvents: user.role === "coordinator",
        includeClaimHistory: true,
      }
    );
    const staleThresholdHours = Number(
      process.env.STALE_THRESHOLD_HOURS || "24"
    );
    const rankedCoverage = rankTonightsCoverage({
      requests: data.requests,
      shelters: data.shelters,
      collectionPoints: data.collectionPoints,
      inventory: data.inventory,
      now: new Date(),
      staleThresholdHours: Number.isFinite(staleThresholdHours)
        ? staleThresholdHours
        : 24,
    });

    const totalClaims = data.claims.length;
    const claims =
      claimsLimit !== null
        ? data.claims.slice(claimsOffset, claimsOffset + claimsLimit)
        : data.claims;
    const nextOffset = claimsLimit !== null ? claimsOffset + claimsLimit : totalClaims;
    const nextClaimsCursor =
      claimsLimit !== null && nextOffset < totalClaims
        ? Buffer.from(JSON.stringify({ offset: nextOffset, orgId: user.orgId }), "utf8").toString("base64url")
        : null;

    return NextResponse.json({
      dataSource: "dynamodb",
      user,
      ...data,
      claims,
      rankedCoverage,
      ...(claimsLimit !== null
        ? {
            pagination: {
              claims: {
                limit: claimsLimit,
                offset: claimsOffset,
                total: totalClaims,
                nextCursor: nextClaimsCursor,
              },
            },
          }
        : {}),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
