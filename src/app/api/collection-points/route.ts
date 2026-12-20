import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { createCollectionPoint } from "@/lib/db/repository";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import { createCollectionPointSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.mutation,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return limited;

    const body = await request.json();
    const parsed = createCollectionPointSchema.parse(body);
    const created = await createCollectionPoint({
      ...parsed,
      orgId: user.orgId,
    }, tenantTable(user.orgId));
    return NextResponse.json({ collectionPoint: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
