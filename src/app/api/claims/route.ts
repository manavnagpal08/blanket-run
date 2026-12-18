import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { createAtomicClaim } from "@/lib/db/repository";
import { createClaimSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createClaimSchema.parse(body);
    const result = await createAtomicClaim(parsed);
    return NextResponse.json(result, {
      status: result.idempotentReplay ? 200 : 201,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
