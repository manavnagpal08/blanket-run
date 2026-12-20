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
import {
  RATE_LIMIT_POLICIES,
  enforceRateLimit,
  getTrustedClientIp,
  rateLimitResponse,
} from "@/lib/security/rate-limit";
import { trustedRequestOrigin } from "@/lib/security/request-origin";
import { consumeLoginAttemptWithRetry } from "@/lib/security/login-limiter";

const LOGIN_RATE_LIMIT_MESSAGE =
  "Too many login attempts. Please wait and try again.";

const loginSchema = z.object({
  email: z.string().trim().min(1).max(120),
  password: z.string().min(8).max(128),
});

export async function POST(request: Request) {
  try {
    const trusted = trustedRequestOrigin(new URL(request.url).host, process.env.PUBLIC_HTTPS_ORIGIN);
    if (!trusted || request.headers.get("origin") !== trusted) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });

    const clientIp = getTrustedClientIp(request);
    const ipLimitRes = await enforceRateLimit(
      clientIp.trusted
        ? {
            ...RATE_LIMIT_POLICIES.loginTrustedIp,
            key: clientIp.ip,
            message: LOGIN_RATE_LIMIT_MESSAGE,
          }
        : {
            ...RATE_LIMIT_POLICIES.loginUntrustedSource,
            key: "shared",
            message: LOGIN_RATE_LIMIT_MESSAGE,
          }
    );
    if (ipLimitRes) return ipLimitRes;

    const globalLimitRes = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.loginGlobal,
      key: "all",
      message: LOGIN_RATE_LIMIT_MESSAGE,
    });
    if (globalLimitRes) return globalLimitRes;

    const body = await request.json();
    const { email, password } = loginSchema.parse(body);

    let accountLimit: { allowed: boolean; retryAfterSeconds: number };
    try {
      accountLimit = await consumeLoginAttemptWithRetry(email);
    } catch {
      throw new Error(
        "SERVICE_UNAVAILABLE: Rate limit verification is temporarily unavailable."
      );
    }
    if (!accountLimit.allowed) {
      return rateLimitResponse(
        accountLimit.retryAfterSeconds,
        LOGIN_RATE_LIMIT_MESSAGE
      );
    }

    const region = process.env.AWS_REGION || "us-east-1";
    const clientId = process.env.COGNITO_CLIENT_ID;
    if (!clientId) {
      throw new Error("SERVER_CONFIG: COGNITO_CLIENT_ID missing.");
    }

    const cognito = new CognitoIdentityProviderClient({ region });
    let idToken: string | undefined;
    let challenge: { session: string; username: string } | undefined;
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
      if (authRes.ChallengeName === "NEW_PASSWORD_REQUIRED" && authRes.Session) {
        const required = authRes.ChallengeParameters?.requiredAttributes;
        if (required && required !== "[]") throw new Error("Additional account attributes required.");
        challenge = { session: authRes.Session, username: authRes.ChallengeParameters?.USER_ID_FOR_SRP || email };
      }
    } catch {
      throw new Error("UNAUTHORIZED: Invalid email or password.");
    }

    if (challenge) return NextResponse.json({ challenge: "NEW_PASSWORD_REQUIRED", ...challenge }, { headers: { "Cache-Control": "no-store" } });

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
