import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api-helpers";
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  createPersistedSession,
  generateCsrfToken,
  verifyCognitoIdToken,
} from "@/lib/auth/session";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { trustedRequestOrigin } from "@/lib/security/request-origin";
import { consumeLoginAttempt } from "@/lib/security/login-limiter";

const loginSchema = z.object({
  email: z.string().trim().min(1).max(120),
  password: z.string().min(8).max(128),
});

export async function POST(request: Request) {
  try {
    const trusted = trustedRequestOrigin(new URL(request.url).host, process.env.PUBLIC_HTTPS_ORIGIN);
    if (!trusted || request.headers.get("origin") !== trusted) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    const ip = getClientIp(request);
    const rl = checkRateLimit({
      key: `login:${ip}`,
      limit: 15,
      windowMs: 5 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts. Please wait and try again." },
        {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSeconds) },
        }
      );
    }

    const body = await request.json();
    const { email, password } = loginSchema.parse(body);
    if (!await consumeLoginAttempt(email)) return NextResponse.json({ error: "Try again later" }, { status: 429 });

    const region = process.env.AWS_REGION || "us-east-1";
    const clientId = process.env.COGNITO_CLIENT_ID;
    if (!clientId) {
      throw new Error("SERVER_CONFIG: COGNITO_CLIENT_ID missing.");
    }

    const cognito = new CognitoIdentityProviderClient({ region });
    let idToken: string | undefined;
    try {
      const authRes = await cognito.send(
        new InitiateAuthCommand({
          AuthFlow: "USER_PASSWORD_AUTH",
          ClientId: clientId,
          AuthParameters: {
            USERNAME: email,
            PASSWORD: password,
          },
        })
      );
      idToken = authRes.AuthenticationResult?.IdToken;
    } catch {
      throw new Error("UNAUTHORIZED: Invalid email or password.");
    }

    if (!idToken) {
      throw new Error("UNAUTHORIZED: Authentication did not return an ID token.");
    }

    const user = await verifyCognitoIdToken(idToken);
    const { token: sessionToken } = await createPersistedSession(user);
    const csrfToken = generateCsrfToken();
    const isProd = process.env.NODE_ENV === "production";

    const response = NextResponse.json({ user }, { status: 200 });
    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    response.cookies.set(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });

    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
