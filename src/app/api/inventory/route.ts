import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { addInventoryStock } from "@/lib/db/repository";
import { inventoryUpdateSchema } from "@/lib/validation";
import { principal } from "@/lib/security/session";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = inventoryUpdateSchema.parse(body);
    const user = principal(request);
    if (!user || user.role !== "coordinator") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const inventory = await addInventoryStock(parsed);
    return NextResponse.json({ inventory }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
