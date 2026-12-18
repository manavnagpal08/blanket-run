import { NextResponse } from "next/server";
import { CognitoIdentityProviderClient, InitiateAuthCommand } from "@aws-sdk/client-cognito-identity-provider";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { createHmac, randomUUID } from "node:crypto";
import { createSession } from "@/lib/security/session-store";

// Single-process local demo protection; not a distributed rate limiter.
let failedAttempts = 0;
let blockedUntil = 0;

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== `http://${request.headers.get("host")}`) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  if (Date.now() < blockedUntil) return NextResponse.json({ error: "Try again later" }, { status: 429 });
  const pool = process.env.COGNITO_USER_POOL_ID, clientId = process.env.COGNITO_CLIENT_ID, secret = process.env.LOCAL_DEMO_PASSWORD;
  if (!pool || !clientId || !secret || secret.length < 24) return NextResponse.json({ error: "Login not configured" }, { status: 503 });
  try {
    const body = await request.json();
    if (typeof body.username !== "string" || typeof body.password !== "string" || body.username.length > 128 || body.password.length > 256) throw new Error("Invalid credentials");
    const client = new CognitoIdentityProviderClient({ region: process.env.AWS_REGION });
    const result = await client.send(new InitiateAuthCommand({ AuthFlow: "USER_PASSWORD_AUTH", ClientId: clientId, AuthParameters: { USERNAME: body.username, PASSWORD: body.password } }));
    const idToken = result.AuthenticationResult?.IdToken;
    if (!idToken) throw new Error("Authentication incomplete");
    const verifier = CognitoJwtVerifier.create({ userPoolId: pool, tokenUse: "id", clientId });
    const claims = await verifier.verify(idToken);
    const groups = claims["cognito:groups"];
    if (!Array.isArray(groups)) throw new Error("Access denied");
    const role = groups.includes("coordinator") ? "coordinator" : groups.includes("volunteer") ? "volunteer" : null;
    if (!role) throw new Error("Access denied");
    const sid = randomUUID();
    const exp = Math.min(claims.exp, Math.floor(Date.now()/1000) + 1800);
    await createSession(sid, claims.sub, role, exp);
    const payload = Buffer.from(JSON.stringify({ sub: claims.sub, role, exp, sid })).toString("base64url");
    const sig = createHmac("sha256", secret).update(payload).digest("base64url");
    const response = NextResponse.json({ ok: true });
    response.cookies.set("blanket_session", `${payload}.${sig}`, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 1800 });
    response.headers.set("Cache-Control", "no-store");
    failedAttempts = 0;
    return response;
  } catch { failedAttempts++; if (failedAttempts >= 5) { blockedUntil = Date.now() + 60000; failedAttempts = 0; } return NextResponse.json({ error: "Unable to sign in" }, { status: 401 }); }
}
