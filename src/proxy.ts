import { NextRequest, NextResponse } from "next/server";
import { sessionActive } from "@/lib/security/session-store";
import { trustedRequestOrigin } from "@/lib/security/request-origin";
import { resolveVerifiedMembership } from "@/lib/security/verified-membership";
import { membershipRequired } from "@/lib/security/membership-mode";

// Restricted single-operator demo gate, not multi-user authorization.
// Bind the server to loopback as well; Host checks alone do not verify the client IP.
export async function proxy(request: NextRequest) {
  const configured = process.env.LOCAL_DEMO_PASSWORD;
  const hostname = request.nextUrl.hostname.toLowerCase();
  const localOrigin = trustedRequestOrigin(request.nextUrl.host, process.env.PUBLIC_HTTPS_ORIGIN);
  if (!localOrigin || (!process.env.PUBLIC_HTTPS_ORIGIN && !["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname))) {
    return new NextResponse("Local demo only", { status: 403 });
  }

  // When Cognito + SESSION_SECRET are active (and not running legacy LOCAL_DEMO_PASSWORD mode),
  // allow page routes to render the Cognito Sign-In / Sample UI while API routes enforce requireAuth().
  const cognitoActive = Boolean(
    process.env.COGNITO_USER_POOL_ID && process.env.SESSION_SECRET && !configured
  );
  if (cognitoActive) {
    const reqOrigin = request.headers.get("origin");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      reqOrigin &&
      reqOrigin !== localOrigin
    ) {
      return new NextResponse("Invalid origin", { status: 403 });
    }
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  if (!configured || configured.length < 24) {
    return new NextResponse("Set LOCAL_DEMO_PASSWORD to at least 24 characters before starting the local demo.", { status: 503 });
  }
  const path = request.nextUrl.pathname;
  if (path === "/login" || path === "/api/auth/login") return NextResponse.next();
  const session = request.cookies.get("blanket_session")?.value;
  if (session) {
    const [payload, signature, extra] = session.split(".");
    try {
      if (!payload || !signature || extra) throw new Error("invalid");
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(configured), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
      const raw = signature.replace(/-/g, "+").replace(/_/g, "/");
      const bytes = Uint8Array.from(atob(raw.padEnd(Math.ceil(raw.length / 4) * 4, "=")), c => c.charCodeAt(0));
      const valid = await crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(payload));
      const decoded = payload.replace(/-/g, "+").replace(/_/g, "/");
      const data = JSON.parse(atob(decoded.padEnd(Math.ceil(decoded.length / 4) * 4, "=")));
      if (valid && typeof data.sid === "string" && typeof data.sub === "string" && ["coordinator", "volunteer"].includes(data.role) && typeof data.exp === "number" && data.exp > Date.now()/1000 && await sessionActive(data.sid, data.sub, data.role)) {
        if (membershipRequired() && (typeof data.orgId !== "string" || data.orgId !== await resolveVerifiedMembership(data.sub, data.role))) return new NextResponse("Forbidden", { status: 403 });
        if (data.role === "volunteer" && path.startsWith("/api/") && !(path === "/api/dashboard" && request.method === "GET") && !(path === "/api/claims" && request.method === "POST") && !(/^\/api\/claims\/[^/]+\/transition$/.test(path) && request.method === "POST") && path !== "/api/auth/logout") return new NextResponse("Forbidden", { status: 403 });
        if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && request.headers.get("origin") !== localOrigin) return new NextResponse("Invalid origin", { status: 403 });
        const response = NextResponse.next(); response.headers.set("Cache-Control", "no-store"); return response;
      }
    } catch { /* Fail closed if the session check is unavailable. */ }
  }
  return new NextResponse("Sign in required", { status: 401, headers: { "Cache-Control": "no-store" } });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
