import { NextResponse } from "next/server";
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  getOptionalSession,
  revokePersistedSession,
} from "@/lib/auth/session";

export async function POST(request: Request) {
  const session = await getOptionalSession(request);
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
}
