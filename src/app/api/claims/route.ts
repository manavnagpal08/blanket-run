import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { createAtomicClaim } from "@/lib/db/repository";
import { createClaimSchema } from "@/lib/validation";
import { principal } from "@/lib/security/session";

export async function POST(request: Request) {
  try {
    const user = principal(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const body = await request.json();
    const parsed = createClaimSchema.parse(body);
    const result = await createAtomicClaim({ ...parsed, ownerSub: user.sub, volunteerLabel: user.sub });
    return NextResponse.json(result, {
      status: result.idempotentReplay ? 200 : 201,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
