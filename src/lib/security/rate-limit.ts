import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { NextResponse } from "next/server";
import { getDynamoDocClient, getTableName } from "@/lib/db/client";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export const RATE_LIMIT_POLICIES = {
  loginTrustedIp: { scope: "login-ip", limit: 15, windowMs: 5 * 60_000 },
  loginUntrustedSource: { scope: "login-ip-untrusted", limit: 60, windowMs: 5 * 60_000 },
  loginGlobal: { scope: "login-global", limit: 200, windowMs: 5 * 60_000 },
  mutation: { scope: "mut", limit: 60, windowMs: 60_000 },
  heavyMutation: { scope: "mut-heavy", limit: 30, windowMs: 60_000 },
  seedDemo: { scope: "seed", limit: 10, windowMs: 60_000 },
  heavyRead: { scope: "read-heavy", limit: 60, windowMs: 60_000 },
  dashboard: { scope: "dashboard", limit: 120, windowMs: 60_000 },
  health: { scope: "health", limit: 30, windowMs: 60_000 },
  logout: { scope: "logout", limit: 30, windowMs: 60_000 },
} as const;

const ALLOWED_TRUSTED_IP_HEADERS = new Set([
  "cloudfront-viewer-address",
  "x-amzn-waf-client-ip",
  "x-real-ip",
  "cf-connecting-ip",
]);

function normalizeIpCandidate(raw: string, stripRequiredPort = false): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return null;

  // CloudFront-Viewer-Address always appends :port, even on unbracketed IPv6 (e.g. 2001:db8::1:443).
  if (stripRequiredPort) {
    const bracketPortMatch = /^\[([0-9a-fA-F:]+)\]:(\d{1,5})$/.exec(trimmed);
    if (bracketPortMatch) {
      const addr = bracketPortMatch[1]!;
      const port = Number(bracketPortMatch[2]);
      return isIP(addr) === 6 && port >= 1 && port <= 65535 ? addr.toLowerCase() : null;
    }
    const lastColon = trimmed.lastIndexOf(":");
    if (lastColon <= 0) return null;
    const maybeAddr = trimmed.slice(0, lastColon);
    const maybePort = trimmed.slice(lastColon + 1);
    if (!/^\d{1,5}$/.test(maybePort)) return null;
    const port = Number(maybePort);
    if (port < 1 || port > 65535) return null;
    return isIP(maybeAddr) !== 0 ? maybeAddr.toLowerCase() : null;
  }

  if (isIP(trimmed) !== 0) {
    return trimmed.toLowerCase();
  }

  // Handle [IPv6] or [IPv6]:port
  const bracketMatch = /^\[([0-9a-fA-F:]+)\](?::(\d{1,5}))?$/.exec(trimmed);
  if (bracketMatch) {
    const addr = bracketMatch[1]!;
    const port = bracketMatch[2] ? Number(bracketMatch[2]) : null;
    if (isIP(addr) === 6 && (port === null || (port >= 1 && port <= 65535))) {
      return addr.toLowerCase();
    }
    return null;
  }

  // Handle IPv4:port
  const v4PortMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(trimmed);
  if (v4PortMatch) {
    const addr = v4PortMatch[1]!;
    const port = Number(v4PortMatch[2]);
    if (isIP(addr) === 4 && port >= 1 && port <= 65535) {
      return addr;
    }
    return null;
  }

  return null;
}

function parseTrustedProxyHops(): number | null {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return null;
  const hops = Number(raw);
  if (!Number.isSafeInteger(hops) || hops < 1 || hops > 10) return null;
  return hops;
}

/**
 * Extract client IP only from explicitly trusted edge configuration.
 * Never trusts client-supplied leftmost X-Forwarded-For values.
 */
export function getTrustedClientIp(request: Request): {
  ip: string;
  trusted: boolean;
} {
  const configuredHeader = process.env.TRUSTED_CLIENT_IP_HEADER?.trim().toLowerCase();
  if (configuredHeader && ALLOWED_TRUSTED_IP_HEADERS.has(configuredHeader)) {
    const headerValue = request.headers.get(configuredHeader);
    if (headerValue) {
      const normalized = normalizeIpCandidate(
        headerValue.split(",")[0] ?? "",
        configuredHeader === "cloudfront-viewer-address"
      );
      if (normalized) {
        return { ip: normalized, trusted: true };
      }
    }
    return { ip: "unknown", trusted: false };
  }

  const hops = parseTrustedProxyHops();
  if (hops !== null) {
    const forwarded = request.headers.get("x-forwarded-for");
    if (!forwarded) return { ip: "unknown", trusted: false };
    const entries = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (entries.length < hops) return { ip: "unknown", trusted: false };
    const target = entries[entries.length - hops]!;
    const normalized = normalizeIpCandidate(target);
    if (normalized) {
      return { ip: normalized, trusted: true };
    }
  }

  return { ip: "unknown", trusted: false };
}

export function getClientIp(request: Request): string {
  return getTrustedClientIp(request).ip;
}

function sanitizeScope(scope: string): string {
  return /^[a-zA-Z0-9_-]{1,32}$/.test(scope) ? scope : "general";
}

/**
 * Atomic fixed-window rate limiter backed by DynamoDB (shared auth/control table).
 * Safe across multiple serverless / container instances without extra paid services.
 * Fails closed on storage errors so abuse controls cannot be bypassed during outages.
 */
export async function consumeDistributedRateLimit(params: {
  scope: string;
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
}): Promise<RateLimitResult> {
  const { scope, key, nowMs = Date.now() } = params;
  const limit = Math.max(1, Math.floor(params.limit));
  const windowMs = Math.max(1000, Math.floor(params.windowMs));
  const safeScope = sanitizeScope(scope);

  const bucket = Math.floor(nowMs / windowMs);
  const windowEndMs = (bucket + 1) * windowMs;
  const retryAfterSeconds = Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000));
  const expiresAt = Math.ceil((windowEndMs + windowMs) / 1000);
  const digest = createHash("sha256").update(`${safeScope}:${key}`).digest("hex");

  try {
    await getDynamoDocClient().send(
      new UpdateCommand({
        TableName: getTableName(),
        Key: {
          PK: `RATE_LIMIT#${safeScope}#${digest}#${bucket}`,
          SK: "METADATA",
        },
        UpdateExpression:
          "SET entityType = :type, #scope = :scope, expiresAt = :expiry ADD attempts :one",
        ConditionExpression: "attribute_not_exists(attempts) OR attempts < :limit",
        ExpressionAttributeNames: { "#scope": "scope" },
        ExpressionAttributeValues: {
          ":type": "RATE_LIMIT",
          ":scope": safeScope,
          ":expiry": expiresAt,
          ":one": 1,
          ":limit": limit,
        },
      })
    );
    return { allowed: true, retryAfterSeconds: 0 };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "name" in error &&
      error.name === "ConditionalCheckFailedException"
    ) {
      return { allowed: false, retryAfterSeconds };
    }
    throw new Error("SERVICE_UNAVAILABLE: Rate limit verification is temporarily unavailable.");
  }
}

export function rateLimitResponse(
  retryAfterSeconds: number,
  message = "Too many requests. Please wait and try again."
): NextResponse {
  const safeRetry = Math.max(1, Math.ceil(retryAfterSeconds));
  return NextResponse.json(
    { error: message, retryAfterSeconds: safeRetry },
    {
      status: 429,
      headers: {
        "Retry-After": String(safeRetry),
        "Cache-Control": "no-store",
      },
    }
  );
}

export async function enforceRateLimit(params: {
  scope: string;
  key: string;
  limit: number;
  windowMs: number;
  message?: string;
  nowMs?: number;
}): Promise<NextResponse | null> {
  const result = await consumeDistributedRateLimit(params);
  if (!result.allowed) {
    return rateLimitResponse(result.retryAfterSeconds, params.message);
  }
  return null;
}

// --- Legacy process-local limiter (bounded, kept only for unit-test compatibility) ---

interface Bucket {
  timestamps: number[];
}

const MAX_LOCAL_BUCKETS = 10_000;

const globalForRateLimit = globalThis as unknown as {
  rateLimitStore?: Map<string, Bucket>;
};

function getStore(): Map<string, Bucket> {
  if (!globalForRateLimit.rateLimitStore) {
    globalForRateLimit.rateLimitStore = new Map();
  }
  return globalForRateLimit.rateLimitStore;
}

/**
 * @deprecated Process-local sliding window only; ineffective across multiple instances.
 * Use `enforceRateLimit` / `consumeDistributedRateLimit` in all route handlers.
 */
export function checkRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
}): RateLimitResult {
  const { key, limit, windowMs, nowMs = Date.now() } = params;
  const store = getStore();
  if (store.size >= MAX_LOCAL_BUCKETS && !store.has(key)) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) store.delete(oldestKey);
  }

  const cutoff = nowMs - windowMs;
  const bucket = store.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + windowMs - nowMs) / 1000)
    );
    store.set(key, bucket);
    return { allowed: false, retryAfterSeconds };
  }

  bucket.timestamps.push(nowMs);
  store.set(key, bucket);
  return { allowed: true, retryAfterSeconds: 0 };
}
