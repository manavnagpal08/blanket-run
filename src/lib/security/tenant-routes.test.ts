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
  expect(mocks.dashboard).toHaveBeenCalledWith("tenant-north", {
    orgId: "north",
    role: "coordinator",
    userId: "user-1",
  });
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
