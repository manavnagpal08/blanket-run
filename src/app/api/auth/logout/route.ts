import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  revokePersistedSession,
  requireAuth,
} from "@/lib/auth/session";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  try {
    const session = await requireAuth(request);
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.logout,
      key: `${session.orgId}:${session.userId}`,
    });
    if (limited) return limited;

    if (session?.sid) {
      await revokePersistedSession(session.sid);
    }

    const isProd = process.env.NODE_ENV === "production";
    const response = NextResponse.json({ ok: true }, { status: 200 });
    response.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: 0,
    });
    response.cookies.set(CSRF_COOKIE_NAME, "", {
      httpOnly: false,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
