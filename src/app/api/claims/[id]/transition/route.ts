import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { transitionClaimStatus } from "@/lib/db/repository";
import { claimTransitionSchema } from "@/lib/validation";
import { principal } from "@/lib/security/session";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = principal(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await context.params;
    const body = await request.json();
    const parsed = claimTransitionSchema.parse(body);
    const claim = await transitionClaimStatus({
      claimId: id,
      targetStatus: parsed.targetStatus,
      actor: user.sub,
      ...(user.role === "volunteer" ? { ownerSub: user.sub } : {}),
    });
    return NextResponse.json({ claim }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
