import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { rankTonightsCoverage } from "@/lib/coverage";
import { listLiveDashboardData } from "@/lib/db/repository";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await listLiveDashboardData();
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
      ...data,
      rankedCoverage,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
