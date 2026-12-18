import { createHmac, timingSafeEqual } from "node:crypto";

export function principal(request: Request): { sub: string; role: "coordinator" | "volunteer"; sid: string } | null {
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
    return { sub: data.sub, role: data.role, sid: data.sid };
  } catch { return null; }
}
