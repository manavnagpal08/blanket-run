import { createHmac, timingSafeEqual } from "node:crypto";
import { sessionActive } from "./session-store";
import { resolveVerifiedMembership } from "./verified-membership";
import { membershipRequired } from "./membership-mode";

export function principal(request: Request): { sub: string; role: "coordinator" | "volunteer"; sid: string; orgId?: string } | null {
  const secret = process.env.LOCAL_DEMO_PASSWORD;
  const value = request.headers.get("cookie")?.split(";").map(v => v.trim()).find(v => v.startsWith("blanket_session="))?.slice("blanket_session=".length);
  if (!secret || secret.length < 24 || !value) return null;
  try {
    const [payload, signature, extra] = value.split(".");
    if (!payload || !signature || extra) return null;
    const expected = createHmac("sha256", secret).update(payload).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof data.sid !== "string" || !data.sid || typeof data.sub !== "string" || !data.sub || !["coordinator", "volunteer"].includes(data.role) || typeof data.exp !== "number" || data.exp <= Date.now() / 1000) return null;
    if (membershipRequired() && (typeof data.orgId !== "string" || !data.orgId)) return null;
    return { sub: data.sub, role: data.role, sid: data.sid, ...(typeof data.orgId === "string" ? { orgId: data.orgId } : {}) };
  } catch { return null; }
}

/** Recheck revocation and current membership at the server route boundary. */
export async function verifyPrincipal(request: Request): Promise<ReturnType<typeof principal>> {
  const user = principal(request);
  if (!user) return null;
  try {
    if (!(await sessionActive(user.sid, user.sub, user.role))) return null;
    if (membershipRequired() && (!user.orgId || await resolveVerifiedMembership(user.sub, user.role) !== user.orgId)) return null;
    return user;
  } catch { return null; }
}
