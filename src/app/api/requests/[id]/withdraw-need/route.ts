import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api-helpers";
import { withdrawPendingNeedChange } from "@/lib/db/repository";
import { itemTypeSchema } from "@/lib/validation";

const withdrawSchema = z.object({
  itemType: itemTypeSchema,
  actor: z.string().trim().min(1).max(80).default("Coordinator (Local Demo)"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = withdrawSchema.parse(body);
    const result = await withdrawPendingNeedChange({
      requestId: id,
      itemType: parsed.itemType,
      actor: parsed.actor,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
