import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { rankTonightsCoverage } from "@/lib/coverage";
import { getTableName } from "@/lib/db/client";
import { listLiveDashboardData } from "@/lib/db/repository";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireAuth(request, {
      allowedRoles: ["coordinator", "volunteer"],
      requireCsrf: false,
    });
    const data = await listLiveDashboardData(tenantTable(user.orgId), {
      orgId: user.orgId,
      role: user.role,
      userId: user.userId,
    });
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

    return NextResponse.json({
      dataSource: "dynamodb",
      user,
      ...data,
      rankedCoverage,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
