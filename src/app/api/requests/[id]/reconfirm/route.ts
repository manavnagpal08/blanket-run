import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api-helpers";
import { reconfirmShelterRequest } from "@/lib/db/repository";
import { isoTimestampSchema, prioritySchema } from "@/lib/validation";
import { principal } from "@/lib/security/session";

const reconfirmSchema = z.object({
  priority: prioritySchema.optional(),
  neededBy: isoTimestampSchema.optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const raw = await request.text();
    const body = raw ? JSON.parse(raw) : {};
    const parsed = reconfirmSchema.parse(body);
    const user = principal(request);
    if (!user || user.role !== "coordinator") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const updated = await reconfirmShelterRequest({
      requestId: id,
      priority: parsed.priority,
      neededBy: parsed.neededBy,
      actor: user.sub,
    });
    return NextResponse.json({ request: updated }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
