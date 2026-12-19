import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api-helpers";
import { recordPartialReceipt } from "@/lib/db/partial-receipts";
import { requireAuth } from "@/lib/auth/session";
import { tenantTable } from "@/lib/db/tenant-table";

const schema = z.object({
  operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/),
  discrepancy: z.string().max(300).optional(),
  lines: z.array(z.object({ itemType: z.enum(["blankets", "jackets"]), quantity: z.number().int().min(0).max(100000) })).min(1).max(2),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const input = schema.parse(await request.json());
    const { id } = await context.params;
    const result = await recordPartialReceipt({ ...input, claimId: id, actor: user.userId }, tenantTable(user.orgId));
    return NextResponse.json(result);
  } catch (error) { return handleApiError(error); }
}
