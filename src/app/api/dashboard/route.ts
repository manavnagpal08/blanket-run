import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { rankTonightsCoverage } from "@/lib/coverage";
import { listLiveDashboardData } from "@/lib/db/repository";
import { principal } from "@/lib/security/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = principal(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const data = await listLiveDashboardData();
    if (user.role === "volunteer") data.claims = data.claims.filter((claim) => claim.ownerSub === user.sub);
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
      viewerRole: user.role,
      viewerSubject: user.sub,
      ...data,
      rankedCoverage,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
