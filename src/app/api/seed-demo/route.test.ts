import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  limited: vi.fn(),
  collectionPoint: vi.fn(),
  addStock: vi.fn(),
  shelter: vi.fn(),
  request: vi.fn(),
  reconfirm: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({ requireAuth: mocks.auth }));
vi.mock("@/lib/security/rate-limit", () => ({
  RATE_LIMIT_POLICIES: { seedDemo: { scope: "seed", limit: 10, windowMs: 60000 } },
  enforceRateLimit: mocks.limited,
}));
vi.mock("@/lib/db/tenant-table", () => ({ tenantTable: (orgId: string) => `table-${orgId}` }));
vi.mock("@/lib/db/repository", () => ({
  createCollectionPoint: mocks.collectionPoint,
  addInventoryStock: mocks.addStock,
  createShelter: mocks.shelter,
  createShelterRequest: mocks.request,
  reconfirmShelterRequest: mocks.reconfirm,
}));

import { POST } from "./route";

describe("fictional live demo seed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ role: "coordinator", orgId: "org-north", userId: "user-1", email: "coordinator@example.test" });
    mocks.limited.mockResolvedValue(null);
    mocks.collectionPoint.mockResolvedValueOnce({ id: "cp-1" }).mockResolvedValueOnce({ id: "cp-2" });
    mocks.shelter.mockResolvedValueOnce({ id: "shelter-1" }).mockResolvedValueOnce({ id: "shelter-2" }).mockResolvedValueOnce({ id: "shelter-3" });
    mocks.request.mockResolvedValue({ id: "request-1" });
    mocks.reconfirm.mockResolvedValue({});
    mocks.addStock.mockResolvedValue({});
  });

  it("creates labelled India-time scenarios only in the authenticated organization", async () => {
    const response = await POST(new Request("http://localhost/api/seed-demo", { method: "POST" }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ seeded: true, collectionPoints: ["cp-1", "cp-2"], shelters: ["shelter-1", "shelter-2", "shelter-3"] });
    expect(mocks.auth).toHaveBeenCalledWith(expect.any(Request), { allowedRoles: ["coordinator"] });
    expect(mocks.request).toHaveBeenCalledTimes(3);
    for (const [input, table] of mocks.request.mock.calls) {
      expect(input).toMatchObject({ orgId: "org-north", timezone: "Asia/Kolkata" });
      expect(table).toBe("table-org-north");
    }
    for (const [input, table] of [...mocks.collectionPoint.mock.calls, ...mocks.shelter.mock.calls]) {
      expect(input.name).toContain("Fictional Demo");
      expect(input.orgId).toBe("org-north");
      expect(table).toBe("table-org-north");
    }
    expect(mocks.reconfirm).toHaveBeenCalledOnce();
  });

  it("does not create records when the rate limit blocks the request", async () => {
    mocks.limited.mockResolvedValue(new Response(null, { status: 429 }));
    const response = await POST(new Request("http://localhost/api/seed-demo", { method: "POST" }));
    expect(response.status).toBe(429);
    expect(mocks.collectionPoint).not.toHaveBeenCalled();
    expect(mocks.shelter).not.toHaveBeenCalled();
  });
});
