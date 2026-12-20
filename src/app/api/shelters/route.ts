import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { createShelter } from "@/lib/db/repository";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import { createShelterSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.mutation,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return limited;

    const body = await request.json();
    const parsed = createShelterSchema.parse(body);
    const created = await createShelter({ ...parsed, orgId: user.orgId }, tenantTable(user.orgId));
    return NextResponse.json({ shelter: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
