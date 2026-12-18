import { NextResponse } from "next/server";
import { principal } from "@/lib/security/session";
import { revokeSession } from "@/lib/security/session-store";
import { trustedRequestOrigin } from "@/lib/security/request-origin";

export async function POST(request: Request) {
  const trusted = trustedRequestOrigin(request.headers.get("host"), process.env.PUBLIC_HTTPS_ORIGIN);
  if (!trusted || request.headers.get("origin") !== trusted) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const user = principal(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try { await revokeSession(user.sid); } catch { return NextResponse.json({ error: "Unable to revoke session" }, { status: 503 }); }
  const response = NextResponse.json({ ok: true });
  response.cookies.set("blanket_session", "", { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
