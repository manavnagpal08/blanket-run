import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { writeOffInventoryStock } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { inventoryWriteOffSchema } from "@/lib/validation";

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
    const parsed = inventoryWriteOffSchema.parse(body);
    const inventory = await writeOffInventoryStock({
      ...parsed,
      orgId: user.orgId,
      actor: user.email,
    }, tenantTable(user.orgId));
    return NextResponse.json({ inventory }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
