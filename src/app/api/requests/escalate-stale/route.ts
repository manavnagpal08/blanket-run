import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { isRequestStale } from "@/lib/coverage";
import { getTableName } from "@/lib/db/client";
import {
  listLiveDashboardData,
  reconfirmShelterRequest,
} from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getOutstandingQuantity } from "@/lib/validation";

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

    const data = await listLiveDashboardData(getTableName(), {
      orgId: user.orgId,
      role: user.role,
      userId: user.userId,
    });

    const now = new Date();
    const candidates = data.requests.filter((req) => {
      const hasOutstanding = req.items.some(
        (item) => getOutstandingQuantity(item) > 0
      );
      return (
        hasOutstanding &&
        isRequestStale(req.lastConfirmedAt, now, 18) &&
        req.priority !== "urgent"
      );
    });

    const escalatedRequestIds: string[] = [];
    for (const req of candidates) {
      await reconfirmShelterRequest({
        requestId: req.id,
        priority: "urgent",
        actor: user.email,
        orgId: user.orgId,
      });
      escalatedRequestIds.push(req.id);
    }

    return NextResponse.json(
      {
        escalatedCount: escalatedRequestIds.length,
        escalatedRequestIds,
      },
      { status: 200 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
