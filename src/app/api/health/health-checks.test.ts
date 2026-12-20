import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  dynamoSend: vi.fn(),
  s3Send: vi.fn(),
  cwSend: vi.fn(),
  dashboard: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireAuth: mocks.auth,
}));
vi.mock("@/lib/db/client", () => ({
  getAwsRegion: () => "us-east-1",
  getTableName: () => "auth-table",
  getDynamoDocClient: () => ({ send: mocks.dynamoSend }),
}));
vi.mock("@/lib/db/repository", () => ({
  listLiveDashboardData: mocks.dashboard,
}));
vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return { ...actual, enforceRateLimit: vi.fn().mockResolvedValue(null) };
});
vi.mock("@aws-sdk/client-s3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-s3")>();
  return {
    ...actual,
    S3Client: class {
      send = mocks.s3Send;
    },
  };
});
vi.mock("@aws-sdk/client-cloudwatch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-cloudwatch")>();
  return {
    ...actual,
    CloudWatchClient: class {
      send = mocks.cwSend;
    },
  };
});

import { GET } from "./route";

describe("GET /api/health actual AWS verification", () => {
  const savedEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.REQUIRE_ORGANIZATION_MEMBERSHIP = "true";
    process.env.DYNAMODB_TABLE_NAME = "auth-table";
    process.env.ORG_TABLE_MAP = JSON.stringify({
      "org-north": "tenant-north",
      "org-south": "tenant-south",
    });
    mocks.auth.mockResolvedValue({
      userId: "coord-1",
      email: "coord@north.local",
      role: "coordinator",
      orgId: "org-north",
    });
    mocks.dashboard.mockResolvedValue({
      collectionPoints: [],
      inventory: [],
      shelters: [],
      requests: [],
      claims: [],
      auditEvents: [],
    });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ keys: [{ kid: "k1" }] }),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    globalThis.fetch = originalFetch;
  });

  it("checks the tenant-resolved DynamoDB table and all configured AWS services without leaking secrets", async () => {
    process.env.COGNITO_USER_POOL_ID = "us-east-1_SECRETPOOL";
    process.env.COGNITO_CLIENT_ID = "secret-client-id";
    process.env.S3_ARCHIVE_BUCKET = "my-private-archive-bucket";
    process.env.ENABLE_CLOUDWATCH_METRICS = "true";

    mocks.dynamoSend.mockResolvedValueOnce({
      Table: {
        TableStatus: "ACTIVE",
        BillingModeSummary: { BillingMode: "PAY_PER_REQUEST" },
        GlobalSecondaryIndexes: [{ IndexName: "GSI1", IndexStatus: "ACTIVE" }],
      },
    });
    mocks.s3Send.mockResolvedValueOnce({});
    mocks.cwSend.mockResolvedValueOnce({ MetricDataResults: [] });

    const res = await GET(new Request("https://example.org/api/health"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const raw = await res.text();
    expect(raw).not.toContain("us-east-1_SECRETPOOL");
    expect(raw).not.toContain("secret-client-id");
    expect(raw).not.toContain("my-private-archive-bucket");
    expect(raw).not.toContain("tenant-north");
    expect(raw).not.toContain("auth-table");

    const json = JSON.parse(raw);
    expect(json.ok).toBe(true);
    expect(json.status).toBe("healthy");
    expect(json.dynamodb.healthStatus).toBe("healthy");
    expect(json.cognito.status).toBe("healthy");
    expect(json.s3Archive.status).toBe("healthy");
    expect(mocks.s3Send.mock.calls[0][0].input).toEqual({
      Bucket: "my-private-archive-bucket",
      Prefix: "handoffs/org-north/",
      MaxKeys: 1,
    });
    expect(json.cloudwatch.status).toBe("healthy");
    expect(json.invariants.checked).toBe(true);

    // Verified tenant table (NOT auth table)
    expect(mocks.dynamoSend.mock.calls[0][0].input.TableName).toBe("tenant-north");
    expect(mocks.dashboard).toHaveBeenCalledWith(
      "tenant-north",
      {
        orgId: "org-north",
        role: "coordinator",
        userId: "coord-1",
      },
      {
        entityTypes: ["COLLECTION_POINT", "INVENTORY", "REQUEST", "REQUEST_ITEM"],
        includeAuditEvents: false,
        includeClaimHistory: false,
      }
    );
  });

  it("reports not-configured for unset optional services when DynamoDB is healthy", async () => {
    delete process.env.COGNITO_USER_POOL_ID;
    delete process.env.COGNITO_CLIENT_ID;
    delete process.env.S3_ARCHIVE_BUCKET;
    delete process.env.ENABLE_CLOUDWATCH_METRICS;

    mocks.dynamoSend.mockResolvedValueOnce({
      Table: {
        TableStatus: "ACTIVE",
        BillingModeSummary: { BillingMode: "PAY_PER_REQUEST" },
      },
    });

    const res = await GET(new Request("https://example.org/api/health"));
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.status).toBe("healthy");
    expect(json.cognito.status).toBe("not-configured");
    expect(json.s3Archive.status).toBe("not-configured");
    expect(json.cloudwatch.status).toBe("not-configured");
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(mocks.s3Send).not.toHaveBeenCalled();
    expect(mocks.cwSend).not.toHaveBeenCalled();
  });

  it("marks overall health degraded when optional services fail and sanitizes AWS errors", async () => {
    process.env.COGNITO_USER_POOL_ID = "us-east-1_POOL";
    process.env.COGNITO_CLIENT_ID = "cid";
    process.env.S3_ARCHIVE_BUCKET = "priv-bucket";
    process.env.ENABLE_CLOUDWATCH_METRICS = "true";

    mocks.dynamoSend.mockResolvedValueOnce({
      Table: { TableStatus: "ACTIVE", BillingModeSummary: { BillingMode: "PAY_PER_REQUEST" } },
    });
    mocks.s3Send.mockRejectedValueOnce(
      Object.assign(new Error("arn:aws:iam::123456789012:role/secret denied"), {
        name: "AccessDenied",
      })
    );
    mocks.cwSend.mockRejectedValueOnce(
      Object.assign(new Error("credentials missing"), {
        name: "CredentialsProviderError",
      })
    );
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ keys: [] }),
    }) as unknown as typeof fetch;

    const res = await GET(new Request("https://example.org/api/health"));
    const raw = await res.text();
    expect(raw).not.toContain("123456789012");
    expect(raw).not.toContain("arn:aws:iam");

    const json = JSON.parse(raw);
    expect(json.ok).toBe(false);
    expect(json.status).toBe("degraded");
    expect(json.dynamodb.healthStatus).toBe("healthy");
    expect(json.cognito.status).toBe("degraded");
    expect(json.s3Archive.status).toBe("unavailable");
    expect(json.s3Archive.error).toBe("S3 access denied.");
    expect(json.cloudwatch.status).toBe("unavailable");
    expect(json.cloudwatch.error).toBe("CloudWatch credentials unavailable.");
  });

  it("marks overall health unavailable when tenant table is missing or DynamoDB fails", async () => {
    process.env.ORG_TABLE_MAP = JSON.stringify({ "org-south": "tenant-south" });
    delete process.env.COGNITO_USER_POOL_ID;
    delete process.env.S3_ARCHIVE_BUCKET;
    delete process.env.ENABLE_CLOUDWATCH_METRICS;

    const unconfigured = await (await GET(new Request("https://example.org/api/health"))).json();
    expect(unconfigured.ok).toBe(false);
    expect(unconfigured.status).toBe("unavailable");
    expect(unconfigured.dynamodb.healthStatus).toBe("not-configured");
    expect(unconfigured.invariants.checked).toBe(false);

    // Configured table, DynamoDB times out
    process.env.ORG_TABLE_MAP = JSON.stringify({ "org-north": "tenant-north" });
    mocks.dynamoSend.mockRejectedValueOnce(
      Object.assign(new Error("aborted"), { name: "AbortError" })
    );
    const failed = await (await GET(new Request("https://example.org/api/health"))).json();
    expect(failed.ok).toBe(false);
    expect(failed.status).toBe("unavailable");
    expect(failed.dynamodb.healthStatus).toBe("unavailable");
    expect(failed.dynamodb.error).toBe("DynamoDB check timed out.");
    expect(failed.invariants.checked).toBe(false);
  });
});
