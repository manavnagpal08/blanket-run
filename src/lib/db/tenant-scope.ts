import { membershipRequired } from "@/lib/security/membership-mode";

const ORG_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

/** True whenever strict multi-organisation isolation is enabled. */
export function isStrictOrgMode(): boolean {
  return membershipRequired() || Boolean(process.env.ORG_TABLE_MAP);
}

/** Validates an explicit organisation identifier. */
export function isValidOrgId(value: unknown): value is string {
  return typeof value === "string" && ORG_ID_PATTERN.test(value);
}

/**
 * Resolves the organisation stored on a DynamoDB record.
 * - Strict multi-org mode: unscoped records return null (rejected; never defaulted).
 * - Loopback-only legacy demo mode: missing orgId falls back to "org-north".
 */
export function resolveStoredOrg(itemOrg: unknown): string | null {
  if (typeof itemOrg === "string" && itemOrg.length > 0) {
    return itemOrg;
  }
  return isStrictOrgMode() ? null : "org-north";
}

/** Returns true only when the record belongs to expectedOrgId (rejects unscoped in strict mode). */
export function matchesExpectedOrg(itemOrg: unknown, expectedOrgId: string): boolean {
  const stored = resolveStoredOrg(itemOrg);
  return stored !== null && stored === expectedOrgId;
}

/** Throws FORBIDDEN if strict mode is active without a valid orgId. */
export function assertOrgScopeRequired(orgId: string | undefined): void {
  if (isStrictOrgMode() && !isValidOrgId(orgId)) {
    throw new Error("FORBIDDEN: Organization membership required.");
  }
}

/** Throws FORBIDDEN when a record is missing orgId (in strict mode) or belongs to another org. */
export function assertItemBelongsToOrg(
  itemOrg: unknown,
  expectedOrgId: string | undefined,
  entityLabel = "record"
): void {
  if (!expectedOrgId) {
    assertOrgScopeRequired(expectedOrgId);
    return;
  }
  if (!isValidOrgId(expectedOrgId)) {
    throw new Error("FORBIDDEN: Invalid organization identifier.");
  }
  const stored = resolveStoredOrg(itemOrg);
  if (stored === null) {
    throw new Error(`FORBIDDEN: Unscoped ${entityLabel} rejected in multi-organization mode.`);
  }
  if (stored !== expectedOrgId) {
    throw new Error("FORBIDDEN: Cross-organization access denied.");
  }
}

/**
 * Builds a DynamoDB ConditionExpression fragment ensuring a mutated or checked record
 * still belongs to expectedOrgId atomically at write time (preventing TOCTOU).
 */
export function orgConditionClause(expectedOrgId: string | undefined): {
  expr: string;
  values: Record<string, string>;
} | null {
  if (!expectedOrgId) {
    assertOrgScopeRequired(expectedOrgId);
    return null;
  }
  if (!isValidOrgId(expectedOrgId)) {
    throw new Error("FORBIDDEN: Invalid organization identifier.");
  }
  // Strict mode (or any non-legacy org) requires an explicit matching orgId attribute.
  if (isStrictOrgMode() || expectedOrgId !== "org-north") {
    return {
      expr: "orgId = :expectedOrgId",
      values: { ":expectedOrgId": expectedOrgId },
    };
  }
  return {
    expr: "(orgId = :expectedOrgId OR attribute_not_exists(orgId))",
    values: { ":expectedOrgId": expectedOrgId },
  };
}

/** 7-day retention window for idempotency guard records (epoch seconds, TTL-compatible). */
export const IDEMPOTENCY_TTL_SECONDS = 7 * 24 * 60 * 60;

export function idempotencyExpiresAt(nowMs = Date.now()): number {
  return Math.floor(nowMs / 1000) + IDEMPOTENCY_TTL_SECONDS;
}

/** Fail closed if an existing idempotency record has passed its expiry timestamp. */
export function assertIdempotencyNotExpired(
  item: Record<string, unknown>,
  nowSec = Math.floor(Date.now() / 1000)
): void {
  if (typeof item.expiresAt === "number" && item.expiresAt <= nowSec) {
    throw new Error(
      "CONFLICT: Idempotency key has expired; generate a new key for a new operation."
    );
  }
}
