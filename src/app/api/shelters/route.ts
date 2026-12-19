import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { createShelter } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createShelterSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const rl = checkRateLimit({
      key: `mut:${user.userId}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await request.json();
    const parsed = createShelterSchema.parse(body);
    const created = await createShelter({ ...parsed, orgId: user.orgId }, tenantTable(user.orgId));
    return NextResponse.json({ shelter: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
