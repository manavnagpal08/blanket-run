import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { reconfirmShelterRequest } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { isoTimestampSchema, prioritySchema } from "@/lib/validation";

const reconfirmSchema = z.object({
  priority: prioritySchema.optional(),
  neededBy: isoTimestampSchema.optional(),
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
    const raw = await request.text();
    const body = raw ? JSON.parse(raw) : {};
    const parsed = reconfirmSchema.parse(body);
    const updated = await reconfirmShelterRequest({
      requestId: id,
      priority: parsed.priority,
      neededBy: parsed.neededBy,
      actor: user.email,
      orgId: user.orgId,
    }, tenantTable(user.orgId));
    return NextResponse.json({ request: updated }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
