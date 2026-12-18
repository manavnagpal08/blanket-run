import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { createShelterRequest } from "@/lib/db/repository";
import { createRequestSchema } from "@/lib/validation";
import { principal } from "@/lib/security/session";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createRequestSchema.parse(body);
    const user = principal(request);
    if (!user || user.role !== "coordinator") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const created = await createShelterRequest({ ...parsed, actor: user.sub });
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
