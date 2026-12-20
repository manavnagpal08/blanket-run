import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { createShelterRequest } from "@/lib/db/repository";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";
import { createRequestSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.mutation,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return limited;

    const body = await request.json();
    const parsed = createRequestSchema.parse(body);
    const created = await createShelterRequest({
      ...parsed,
      actor: user.email,
      orgId: user.orgId,
    }, tenantTable(user.orgId));
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
