import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { withdrawPendingNeedChange } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { itemTypeSchema } from "@/lib/validation";

const withdrawSchema = z.object({
  itemType: itemTypeSchema,
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    const body = await request.json();
    const parsed = withdrawSchema.parse(body);
    const result = await withdrawPendingNeedChange({
      requestId: id,
      itemType: parsed.itemType,
      actor: user.email,
      orgId: user.orgId,
    }, tenantTable(user.orgId));
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
