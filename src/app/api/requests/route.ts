import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { createShelterRequest } from "@/lib/db/repository";
import { createRequestSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createRequestSchema.parse(body);
    const created = await createShelterRequest(parsed);
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
