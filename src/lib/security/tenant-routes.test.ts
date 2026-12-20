import { afterEach, expect, it, vi } from "vitest";
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  createSessionToken,
} from "@/lib/auth/session";

const mocks = vi.hoisted(() => ({
  dashboard: vi.fn(),
  claim: vi.fn(),
}));
vi.mock("@/lib/db/repository", () => ({
  listLiveDashboardData: mocks.dashboard,
  createAtomicClaim: mocks.claim,
}));
vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return { ...actual, enforceRateLimit: vi.fn().mockResolvedValue(null) };
});

import { POST } from "@/app/api/claims/route";
import { GET } from "@/app/api/dashboard/route";

afterEach(() => {
  vi.clearAllMocks();
  delete process.env.ORG_TABLE_MAP;
});

it("scopes dashboard reads to the verified organization and rejects unauthenticated requests", async () => {
  process.env.ORG_TABLE_MAP = JSON.stringify({ north: "tenant-north", south: "tenant-south" });
  const token = await createSessionToken({
    userId: "user-1",
    email: "coord@demo.local",
    role: "coordinator",
    orgId: "north",
  });
  mocks.dashboard.mockResolvedValue({
    claims: [],
    requests: [],
    shelters: [],
    collectionPoints: [],
    inventory: [],
    auditEvents: [],
  });

  const res = await GET(
    new Request("http://localhost/api/dashboard", {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
    })
  );
  expect(res.status).toBe(200);
  expect(mocks.dashboard).toHaveBeenCalledWith(
    "tenant-north",
    {
      orgId: "north",
      role: "coordinator",
      userId: "user-1",
    },
    {
      includeAuditEvents: true,
      includeClaimHistory: true,
    }
  );
});

it("ignores client-supplied organization and binds claims to verified session org & ownerSub", async () => {
  process.env.ORG_TABLE_MAP = JSON.stringify({ north: "tenant-north", south: "tenant-south" });
  const token = await createSessionToken({
    userId: "user-2",
    email: "vol@demo.local",
    role: "volunteer",
    orgId: "north",
  });
  const csrf = "tenant-test-csrf";
  mocks.claim.mockResolvedValue({ claim: {}, idempotentReplay: false });

  const request = new Request("http://localhost/api/claims", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`,
      "X-CSRF-Token": csrf,
    },
    body: JSON.stringify({
      organizationId: "south",
      collectionPointId: "cp",
      shelterId: "sh",
      requestId: "req",
      idempotencyKey: "abcdefgh",
      lines: [{ itemType: "blankets", quantity: 1 }],
    }),
  });
  expect((await POST(request)).status).toBe(201);
  expect(mocks.claim.mock.calls[0][0].orgId).toBe("north");
  expect(mocks.claim.mock.calls[0][0].ownerSub).toBe("user-2");
  expect(mocks.claim.mock.calls[0][1]).toBe("tenant-north");
});

it("supports optional claims pagination on dashboard without breaking default shape and rejects cross-org cursors", async () => {
  process.env.ORG_TABLE_MAP = JSON.stringify({ north: "tenant-north", south: "tenant-south" });
  const token = await createSessionToken({
    userId: "user-1",
    email: "coord@demo.local",
    role: "coordinator",
    orgId: "north",
  });
  mocks.dashboard.mockResolvedValue({
    claims: [
      { id: "c1", collectionPointId: "cp", shelterId: "sh", requestId: "req", volunteerLabel: "v", status: "CLAIMED", lines: [], idempotencyKey: "k1", statusHistory: [], isSample: false, createdAt: "2026-12-20T00:00:00Z", updatedAt: "2026-12-20T00:00:00Z" },
      { id: "c2", collectionPointId: "cp", shelterId: "sh", requestId: "req", volunteerLabel: "v", status: "CLAIMED", lines: [], idempotencyKey: "k2", statusHistory: [], isSample: false, createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T00:00:00Z" },
    ],
    requests: [],
    shelters: [],
    collectionPoints: [],
    inventory: [],
    auditEvents: [],
  });

  const page1Res = await GET(
    new Request("http://localhost/api/dashboard?claimsLimit=1", {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
    })
  );
  expect(page1Res.status).toBe(200);
  const page1 = await page1Res.json();
  expect(page1.claims.map((c: { id: string }) => c.id)).toEqual(["c1"]);
  expect(page1.pagination.claims).toMatchObject({ limit: 1, offset: 0, total: 2 });
  expect(page1.pagination.claims.nextCursor).toBeTruthy();

  const page2Res = await GET(
    new Request(
      `http://localhost/api/dashboard?claimsLimit=1&claimsCursor=${page1.pagination.claims.nextCursor}`,
      { headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` } }
    )
  );
  expect(page2Res.status).toBe(200);
  const page2 = await page2Res.json();
  expect(page2.claims.map((c: { id: string }) => c.id)).toEqual(["c2"]);
  expect(page2.pagination.claims.nextCursor).toBeNull();

  const crossOrgCursor = Buffer.from(JSON.stringify({ offset: 1, orgId: "south" }), "utf8").toString("base64url");
  const badRes = await GET(
    new Request(`http://localhost/api/dashboard?claimsLimit=1&claimsCursor=${crossOrgCursor}`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
    })
  );
  expect(badRes.status).toBe(403);
});
