import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { createCollectionPoint } from "@/lib/db/repository";
import { createCollectionPointSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createCollectionPointSchema.parse(body);
    const created = await createCollectionPoint(parsed);
    return NextResponse.json({ collectionPoint: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
