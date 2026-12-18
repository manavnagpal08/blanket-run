import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { createShelter } from "@/lib/db/repository";
import { createShelterSchema } from "@/lib/validation";
import { principal } from "@/lib/security/session";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createShelterSchema.parse(body);
    const user = principal(request);
    if (!user || user.role !== "coordinator") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const created = await createShelter(parsed);
    return NextResponse.json({ shelter: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
