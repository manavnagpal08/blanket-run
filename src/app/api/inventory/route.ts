import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { addInventoryStock } from "@/lib/db/repository";
import { inventoryUpdateSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = inventoryUpdateSchema.parse(body);
    const inventory = await addInventoryStock(parsed);
    return NextResponse.json({ inventory }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
