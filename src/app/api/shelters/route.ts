import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { createShelter } from "@/lib/db/repository";
import { createShelterSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createShelterSchema.parse(body);
    const created = await createShelter(parsed);
    return NextResponse.json({ shelter: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
