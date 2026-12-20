import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  counters: new Map<string, { attempts: number; expiresAt: number; entityType: string; scope: string }>(),
  failDb: false,
  cognitoSend: vi.fn(),
  sessionCreate: vi.fn(),
  verifyIdToken: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({
  getTableName: () => "auth-table",
  getAwsRegion: () => "us-east-1",
  getDynamoDocClient: () => ({
    send: async (cmd: { input?: { Key?: { PK: string; SK: string }; ExpressionAttributeValues?: Record<string, unknown> } }) => {
      if (state.failDb) {
        throw new Error("DynamoDB unreachable");
      }
      const key = cmd.input?.Key;
      const vals = cmd.input?.ExpressionAttributeValues ?? {};
      if (!key) return {};
      const mapKey = `${key.PK}|${key.SK}`;
      const limit = Number(vals[":limit"] ?? Infinity);
      const one = Number(vals[":one"] ?? 1);
      const expiry = Number(vals[":expiry"] ?? 0);
      const current = state.counters.get(mapKey);
      if (current && current.attempts >= limit) {
        throw Object.assign(new Error("conditional failed"), {
          name: "ConditionalCheckFailedException",
        });
      }
      state.counters.set(mapKey, {
        attempts: (current?.attempts ?? 0) + one,
        expiresAt: expiry,
        entityType: String(vals[":type"] ?? ""),
        scope: String(vals[":scope"] ?? ""),
      });
      return {};
    },
  }),
}));

vi.mock("@aws-sdk/client-cognito-identity-provider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-cognito-identity-provider")>();
  return {
    ...actual,
    CognitoIdentityProviderClient: class {
      send = state.cognitoSend;
    },
  };
});

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    createPersistedSession: state.sessionCreate,
    verifyCognitoIdToken: state.verifyIdToken,
  };
});

import { POST as loginPOST } from "@/app/api/auth/login/route";
import { consumeLoginAttemptWithRetry } from "./login-limiter";
import {
  RATE_LIMIT_POLICIES,
  consumeDistributedRateLimit,
  enforceRateLimit,
  getClientIp,
  getTrustedClientIp,
  rateLimitResponse,
} from "./rate-limit";

describe("distributed abuse protection", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    state.counters.clear();
    state.failDb = false;
    state.cognitoSend.mockReset();
    state.sessionCreate.mockReset();
    state.verifyIdToken.mockReset();
    delete process.env.TRUSTED_PROXY_HOPS;
    delete process.env.TRUSTED_CLIENT_IP_HEADER;
    delete process.env.PUBLIC_HTTPS_ORIGIN;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("ignores spoofed forwarded-IP headers when no trusted proxy is configured", () => {
    const req1 = new Request("http://localhost/api/auth/login", {
      headers: {
        "x-forwarded-for": "1.2.3.4",
        "x-real-ip": "5.6.7.8",
        "cf-connecting-ip": "9.10.11.12",
      },
    });
    const req2 = new Request("http://localhost/api/auth/login", {
      headers: {
        "x-forwarded-for": "198.51.100.99",
      },
    });
    expect(getTrustedClientIp(req1)).toEqual({ ip: "unknown", trusted: false });
    expect(getTrustedClientIp(req2)).toEqual({ ip: "unknown", trusted: false });
    expect(getClientIp(req1)).toBe("unknown");
  });

  it("extracts the rightmost trusted proxy hop and ignores client-prepended spoofs", () => {
    process.env.TRUSTED_PROXY_HOPS = "1";
    const spoofed = new Request("http://localhost/api/auth/login", {
      headers: {
        "x-forwarded-for": "1.1.1.1, 2.2.2.2, 203.0.113.42",
      },
    });
    expect(getTrustedClientIp(spoofed)).toEqual({
      ip: "203.0.113.42",
      trusted: true,
    });

    process.env.TRUSTED_PROXY_HOPS = "2";
    const twoHops = new Request("http://localhost/api/auth/login", {
      headers: {
        "x-forwarded-for": "1.1.1.1, 203.0.113.42, 10.0.0.5",
      },
    });
    expect(getTrustedClientIp(twoHops)).toEqual({
      ip: "203.0.113.42",
      trusted: true,
    });

    // Too few entries for configured hop count -> fail closed as untrusted
    const shortChain = new Request("http://localhost/api/auth/login", {
      headers: { "x-forwarded-for": "203.0.113.42" },
    });
    expect(getTrustedClientIp(shortChain)).toEqual({
      ip: "unknown",
      trusted: false,
    });

    // Invalid hop configuration -> untrusted
    process.env.TRUSTED_PROXY_HOPS = "0";
    expect(getTrustedClientIp(twoHops)).toEqual({
      ip: "unknown",
      trusted: false,
    });
  });

  it("supports explicitly allowlisted edge IP headers with port stripping", () => {
    process.env.TRUSTED_CLIENT_IP_HEADER = "CloudFront-Viewer-Address";
    const v4 = new Request("http://localhost/api/auth/login", {
      headers: { "cloudfront-viewer-address": "198.51.100.7:51234" },
    });
    expect(getTrustedClientIp(v4)).toEqual({
      ip: "198.51.100.7",
      trusted: true,
    });

    const v6 = new Request("http://localhost/api/auth/login", {
      headers: { "cloudfront-viewer-address": "2001:db8::1:443" },
    });
    expect(getTrustedClientIp(v6)).toEqual({
      ip: "2001:db8::1",
      trusted: true,
    });

    // Non-allowlisted header names are ignored
    process.env.TRUSTED_CLIENT_IP_HEADER = "x-evil-header";
    const evil = new Request("http://localhost/api/auth/login", {
      headers: { "x-evil-header": "198.51.100.7" },
    });
    expect(getTrustedClientIp(evil)).toEqual({
      ip: "unknown",
      trusted: false,
    });
  });

  it("enforces distributed limits atomically under concurrent bursts across instances", async () => {
    const nowMs = 1_700_000_000_000;
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        consumeDistributedRateLimit({
          scope: "mut",
          key: "org-north:vol-1",
          limit: 3,
          windowMs: 60_000,
          nowMs,
        })
      )
    );

    const allowedCount = results.filter((r) => r.allowed).length;
    const blocked = results.filter((r) => !r.allowed);
    expect(allowedCount).toBe(3);
    expect(blocked).toHaveLength(7);
    for (const item of blocked) {
      expect(item.retryAfterSeconds).toBeGreaterThan(0);
    }

    // Stored record uses hashed PK and safe TTL expiry
    const keys = [...state.counters.keys()];
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^RATE_LIMIT#mut#[a-f0-9]{64}#\d+\|METADATA$/);
    expect(keys[0]).not.toContain("org-north");
    expect(keys[0]).not.toContain("vol-1");
    const entry = state.counters.get(keys[0]!)!;
    expect(entry.attempts).toBe(3);
    expect(entry.expiresAt).toBeGreaterThan(Math.floor(nowMs / 1000));
  });

  it("isolates legitimate volunteers while enforcing shared limits per user", async () => {
    const nowMs = 1_700_000_000_000;
    // Volunteer 1 performs 20 normal mutations
    for (let i = 0; i < 20; i += 1) {
      const res = await enforceRateLimit({
        ...RATE_LIMIT_POLICIES.mutation,
        key: "org-north:vol-1",
        nowMs,
      });
      expect(res).toBeNull();
    }
    // Volunteer 2 in same org is completely unaffected
    const vol2 = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.mutation,
      key: "org-north:vol-2",
      nowMs,
    });
    expect(vol2).toBeNull();
  });

  it("returns consistent 429 JSON responses with Retry-After and no-store", async () => {
    const res = rateLimitResponse(12.2, "Too many requests.");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("13");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: "Too many requests.",
      retryAfterSeconds: 13,
    });
  });

  it("prevents spoofed X-Forwarded-For bypass on login and returns consistent 429 with Retry-After", async () => {
    process.env.COGNITO_CLIENT_ID = "test-client";
    state.cognitoSend.mockRejectedValue(new Error("NotAuthorizedException"));

    const makeLoginReq = (ip: string, email: string) =>
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
          "x-forwarded-for": ip,
        },
        body: JSON.stringify({ email, password: "wrong-password-123" }),
      });

    // Per-account limit blocks after 5 attempts across rotating spoofed IPs
    for (let i = 0; i < 5; i += 1) {
      const res = await loginPOST(makeLoginReq(`10.0.0.${i + 1}`, "user@example.org"));
      expect(res.status).toBe(401);
    }
    const acctBlocked = await loginPOST(makeLoginReq("10.0.0.99", "user@example.org"));
    expect(acctBlocked.status).toBe(429);
    expect(Number(acctBlocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(acctBlocked.headers.get("Cache-Control")).toBe("no-store");
    const acctJson = await acctBlocked.json();
    expect(acctJson.error).toBe("Too many login attempts. Please wait and try again.");
    expect(acctJson.retryAfterSeconds).toBeGreaterThan(0);

    // Rotating spoofed IPs across different emails still share the untrusted-source bucket (60/5m)
    const remainingAllowed = RATE_LIMIT_POLICIES.loginUntrustedSource.limit - 6; // 5 + 1? Note blocked acct returned after IP check
    for (let i = 0; i < remainingAllowed; i += 1) {
      const res = await loginPOST(makeLoginReq(`192.0.2.${i + 1}`, `other${i}@example.org`));
      expect(res.status).toBe(401);
    }
    const ipBlocked = await loginPOST(makeLoginReq("198.51.100.250", "fresh@example.org"));
    expect(ipBlocked.status).toBe(429);
    expect(Number(ipBlocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(ipBlocked.headers.get("Cache-Control")).toBe("no-store");
  });

  it("fails closed with 503 and Retry-After when rate-limit storage is unavailable", async () => {
    state.failDb = true;
    const req = new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: {
        origin: "http://localhost",
        "content-type": "application/json",
      },
      body: JSON.stringify({ email: "coord@example.org", password: "password-1234" }),
    });
    const res = await loginPOST(req);
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("5");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const text = await res.text();
    expect(text).not.toContain("DynamoDB unreachable");
    expect(state.cognitoSend).not.toHaveBeenCalled();

    // Direct helper also returns safe retry metadata when healthy
    state.failDb = false;
    const ok = await consumeLoginAttemptWithRetry("coord@example.org", 120_000);
    expect(ok).toEqual({ allowed: true, retryAfterSeconds: 0 });
  });
});
