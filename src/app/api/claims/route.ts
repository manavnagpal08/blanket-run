import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { createAtomicClaim } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClaimSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const user = await requireAuth(request, {
      allowedRoles: ["coordinator", "volunteer"],
    });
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
    const parsed = createClaimSchema.parse(body);
    // Derive claim ownership and actor exclusively from verified server session
    const result = await createAtomicClaim({
      ...parsed,
      ownerSub: user.userId,
      orgId: user.orgId,
      volunteerLabel: user.email,
    });
    return NextResponse.json(result, {
      status: result.idempotentReplay ? 200 : 201,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
