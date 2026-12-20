import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { tenantTable } from "@/lib/db/tenant-table";
import { accessRequestSchema, listAccessRequests, submitAccessRequest } from "@/lib/security/access-requests";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { trustedRequestOrigin } from "@/lib/security/request-origin";

export async function POST(request: Request) {
  try {
    const trusted = trustedRequestOrigin(new URL(request.url).host, process.env.PUBLIC_HTTPS_ORIGIN);
    if (!trusted || request.headers.get("origin") !== trusted) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    const limited = await enforceRateLimit({ scope: "access-request-global", limit: 60, windowMs: 60 * 60_000, key: "all" });
    if (limited) return limited;
    const input = accessRequestSchema.parse(await request.json());
    const addressKey = createHash("sha256").update(input.email).digest("hex");
    const emailLimit = await enforceRateLimit({ scope: "access-request-email", limit: 3, windowMs: 60 * 60_000, key: addressKey });
    if (emailLimit) return emailLimit;
    // Unknown organization codes receive the same response without storing a request.
    try { tenantTable(input.organizationId); } catch { return NextResponse.json({ received: true }, { status: 202 }); }
    await submitAccessRequest(input);
    return NextResponse.json({ received: true }, { status: 202 });
  } catch (error) { return handleApiError(error); }
}

export async function GET(request: Request) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"], requireCsrf: false });
    const limited = await enforceRateLimit({ scope: "access-request-list", limit: 30, windowMs: 60_000, key: `${user.orgId}:${user.userId}` });
    if (limited) return limited;
    return NextResponse.json({ requests: await listAccessRequests(user.orgId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleApiError(error); }
}
