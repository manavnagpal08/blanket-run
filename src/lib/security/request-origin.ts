import { parseHttpsOrigin } from "./origin-policy";

/** Configuration gate only: callers must also enforce tenant access in every handler. */
function strictPublicConfiguration(): boolean {
  if (process.env.PUBLIC_HTTPS_ENABLED !== "true" || process.env.REQUIRE_ORGANIZATION_MEMBERSHIP !== "true") return false;
  try {
    const mapping: unknown = JSON.parse(process.env.ORG_TABLE_MAP ?? "");
    if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) return false;
    const entries = Object.entries(mapping);
    const authTable = process.env.DYNAMODB_TABLE_NAME || "blanket-run";
    return entries.length > 0 && entries.every(([id, table]) => /^[a-zA-Z0-9_-]{1,64}$/.test(id) && typeof table === "string" && /^[A-Za-z0-9_.-]{3,255}$/.test(table) && table !== authTable) && new Set(entries.map(([, table]) => table)).size === entries.length;
  } catch { return false; }
}

export function trustedRequestOrigin(host: string | null, configuredHttpsOrigin?: string): string | null {
  if (configuredHttpsOrigin) {
    const origin = parseHttpsOrigin(configuredHttpsOrigin);
    if (!strictPublicConfiguration() || !origin) return null;
    return host === new URL(origin).host ? origin : null;
  }
  if (!host || !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)) return null;
  return `http://${host}`;
}
