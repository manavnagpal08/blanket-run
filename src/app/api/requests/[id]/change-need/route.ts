import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { proposeRequestItemChange } from "@/lib/db/repository";
import { proposeRequestChangeSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = proposeRequestChangeSchema.parse(body);
    const result = await proposeRequestItemChange({
      requestId: id,
      itemType: parsed.itemType,
      proposedRequested: parsed.proposedRequested,
      actor: parsed.actor,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
