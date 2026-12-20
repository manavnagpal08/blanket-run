import { CognitoIdentityProviderClient, RespondToAuthChallengeCommand } from "@aws-sdk/client-cognito-identity-provider";
import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api-helpers";
import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, createPersistedSession, generateCsrfToken, verifyCognitoIdToken } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { trustedRequestOrigin } from "@/lib/security/request-origin";

const schema = z.object({ username: z.string().min(1).max(128), session: z.string().min(1).max(4096), password: z.string().min(8).max(128) });
export async function POST(request: Request) {
  try {
    const trusted = trustedRequestOrigin(new URL(request.url).host, process.env.PUBLIC_HTTPS_ORIGIN);
    if (!trusted || request.headers.get("origin") !== trusted) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    const limited = await enforceRateLimit({ scope: "complete-invitation", key: "global", limit: 60, windowMs: 5 * 60_000 });
    if (limited) return limited;
    const input = schema.parse(await request.json());
    const clientId = process.env.COGNITO_CLIENT_ID;
    if (!clientId) throw new Error("SERVER_CONFIG: Sign-in is not configured.");
    const client = new CognitoIdentityProviderClient({ region: process.env.AWS_REGION || "us-east-1" });
    let idToken: string | undefined;
    try {
      const response = await client.send(new RespondToAuthChallengeCommand({ ClientId: clientId, ChallengeName: "NEW_PASSWORD_REQUIRED", Session: input.session, ChallengeResponses: { USERNAME: input.username, NEW_PASSWORD: input.password } }));
      idToken = response.AuthenticationResult?.IdToken;
    } catch { throw new Error("INVALID_INPUT: Could not set the password. Check the password requirements or request a new invitation."); }
    if (!idToken) throw new Error("UNAUTHORIZED: Could not complete sign-in.");
    const user = await verifyCognitoIdToken(idToken);
    const { token } = await createPersistedSession(user);
    const response = NextResponse.json({ user }, { headers: { "Cache-Control": "no-store" } });
    const secure = process.env.NODE_ENV === "production";
    response.cookies.set(SESSION_COOKIE_NAME, token, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: SESSION_TTL_SECONDS });
    response.cookies.set(CSRF_COOKIE_NAME, generateCsrfToken(), { httpOnly: false, sameSite: "lax", secure, path: "/", maxAge: SESSION_TTL_SECONDS });
    return response;
  } catch (error) { return handleApiError(error); }
}
