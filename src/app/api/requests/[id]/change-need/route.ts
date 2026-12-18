import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { proposeRequestItemChange } from "@/lib/db/repository";
import { proposeRequestChangeSchema } from "@/lib/validation";
import { principal } from "@/lib/security/session";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = proposeRequestChangeSchema.parse(body);
    const user = principal(request);
    if (!user || user.role !== "coordinator") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const result = await proposeRequestItemChange({
      requestId: id,
      itemType: parsed.itemType,
      proposedRequested: parsed.proposedRequested,
      actor: user.sub,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
