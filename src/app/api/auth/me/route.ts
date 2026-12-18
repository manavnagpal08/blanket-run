import { NextResponse } from "next/server";
import { getOptionalSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getOptionalSession(request);
  return NextResponse.json({ user }, { status: 200 });
}
