import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyPrincipal } from "@/lib/security/session";
import { tenantTable } from "@/lib/db/tenant-table";
import { handleApiError } from "@/lib/api-helpers";
import { reconcileClaim } from "@/lib/db/reconcile";

const schema = z.object({ operationId: z.string(), lines: z.array(z.object({ itemType: z.enum(["blankets", "jackets"]), returned: z.number().int().nonnegative(), lost: z.number().int().nonnegative() })).min(1).max(2) });
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await verifyPrincipal(request);
    if (!user || user.role !== "coordinator") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const parsed = schema.parse(await request.json());
    return NextResponse.json(await reconcileClaim({ ...parsed, claimId: (await context.params).id, actor: user.sub }, tenantTable(user.orgId)));
  } catch (error) { return handleApiError(error); }
}
