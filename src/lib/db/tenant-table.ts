import { getTableName } from "./client";

/** Resolve a business table only from a verified server-side organization identity. */
export function tenantTable(orgId?: string): string {
  const strict = process.env.REQUIRE_ORGANIZATION_MEMBERSHIP === "true" || !!process.env.PUBLIC_HTTPS_ORIGIN || !!process.env.ORG_TABLE_MAP;
  if (!strict) return getTableName(); // Existing loopback-only demo; never a public tenant boundary.
  if (!orgId || !/^[a-zA-Z0-9_-]{1,64}$/.test(orgId)) throw new Error("FORBIDDEN: Organization membership required.");
  let parsed: unknown;
  try { parsed = JSON.parse(process.env.ORG_TABLE_MAP ?? ""); } catch { throw new Error("FORBIDDEN: Tenant table configuration unavailable."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("FORBIDDEN: Invalid tenant configuration.");
  const values = Object.values(parsed);
  if (values.some((name) => typeof name !== "string" || !/^[A-Za-z0-9_.-]{3,255}$/.test(name) || name === getTableName()) || new Set(values).size !== values.length) throw new Error("FORBIDDEN: Tenant tables must be distinct from each other and the auth table.");
  if (!Object.prototype.hasOwnProperty.call(parsed, orgId)) throw new Error("FORBIDDEN: Organization not configured.");
  return (parsed as Record<string, string>)[orgId];
}
