import { NextResponse } from "next/server";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== `http://${request.headers.get("host")}`) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const response = NextResponse.json({ ok: true });
  response.cookies.set("blanket_session", "", { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
