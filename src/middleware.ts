import { NextRequest, NextResponse } from "next/server";

// Restricted single-operator demo gate, not multi-user authorization.
// Bind the server to loopback as well; Host checks alone do not verify the client IP.
export async function middleware(request: NextRequest) {
  const configured = process.env.LOCAL_DEMO_PASSWORD;
  const hostname = request.nextUrl.hostname.toLowerCase();
  const localOrigin = `http://${request.headers.get("host") || request.nextUrl.host}`;
  if (!["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname)) {
    return new NextResponse("Local demo only", { status: 403 });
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
      if (valid && typeof data.sub === "string" && ["coordinator", "volunteer"].includes(data.role) && typeof data.exp === "number" && data.exp > Date.now()/1000) {
        if (data.role === "volunteer" && path.startsWith("/api/") && !(path === "/api/dashboard" && request.method === "GET") && !(path === "/api/claims" && request.method === "POST") && !(/^\/api\/claims\/[^/]+\/transition$/.test(path) && request.method === "POST") && path !== "/api/auth/logout") return new NextResponse("Forbidden", { status: 403 });
        if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && request.headers.get("origin") !== localOrigin) return new NextResponse("Invalid origin", { status: 403 });
        const response = NextResponse.next(); response.headers.set("Cache-Control", "no-store"); return response;
      }
    } catch { /* reject invalid sessions */ }
  }
  // When Cognito is configured the shared Basic credential must not bypass it.
  if (process.env.COGNITO_USER_POOL_ID && process.env.COGNITO_CLIENT_ID) {
    return new NextResponse("Sign in required", { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const authorization = request.headers.get("authorization") ?? "";
  let supplied = "";
  try {
    if (authorization.startsWith("Basic ")) {
      const decoded = atob(authorization.slice(6));
      const colon = decoded.indexOf(":");
      if (colon >= 0 && decoded.slice(0, colon) === "coordinator") supplied = decoded.slice(colon + 1);
    }
  } catch { /* malformed credentials are unauthorized */ }
  const encoder = new TextEncoder();
  const expectedHash = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(configured)));
  const suppliedHash = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(supplied)));
  let difference = 0;
  for (let i = 0; i < expectedHash.length; i++) difference |= expectedHash[i] ^ suppliedHash[i];
  if (!supplied || difference !== 0) {
    return new NextResponse("Authentication required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Blanket Run local demo", charset="UTF-8"', "Cache-Control": "no-store" } });
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    const origin = request.headers.get("origin");
    if (!origin || origin !== localOrigin) return new NextResponse("Invalid origin", { status: 403 });
  }
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
