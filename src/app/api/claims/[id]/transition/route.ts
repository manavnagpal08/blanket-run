import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { transitionClaimStatus } from "@/lib/db/repository";
import { claimTransitionSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = claimTransitionSchema.parse(body);
    const claim = await transitionClaimStatus({
      claimId: id,
      targetStatus: parsed.targetStatus,
      actor: parsed.actor,
    });
    return NextResponse.json({ claim }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
