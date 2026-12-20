import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  createSessionToken,
} from "@/lib/auth/session";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  transition: vi.fn(),
  dashboard: vi.fn(),
}));
vi.mock("@/lib/db/repository", () => ({
  createAtomicClaim: mocks.create,
  transitionClaimStatus: mocks.transition,
  listLiveDashboardData: mocks.dashboard,
}));
vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return { ...actual, enforceRateLimit: vi.fn().mockResolvedValue(null) };
});

import { POST as createClaim } from "@/app/api/claims/route";
import { POST as transition } from "@/app/api/claims/[id]/transition/route";
import { GET as dashboard } from "@/app/api/dashboard/route";

describe("volunteer claim ownership", () => {
  let cookie: string;
  const csrf = "roles-test-csrf-token";

  beforeEach(async () => {
    const token = await createSessionToken({
      userId: "vol-1",
      email: "volunteer-a@demo.local",
      role: "volunteer",
      orgId: "org-north",
    });
    cookie = `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`;
    vi.clearAllMocks();
  });

  it("binds claim ownership to session instead of supplied label", async () => {
    mocks.create.mockResolvedValue({ claim: {}, idempotentReplay: false });
    const req = new Request("http://localhost/api/claims", {
      method: "POST",
      headers: {
        cookie,
        "x-csrf-token": csrf,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        collectionPointId: "cp-1",
        shelterId: "sh-1",
        requestId: "req-1",
        volunteerLabel: "someone-else",
        idempotencyKey: "abcdefgh",
        lines: [{ itemType: "blankets", quantity: 1 }],
      }),
    });
    expect((await createClaim(req)).status).toBe(201);
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      ownerSub: "vol-1",
      volunteerLabel: "volunteer-a@demo.local",
      orgId: "org-north",
    });
  });

  it("passes session ownership into transition and scopes dashboard", async () => {
    mocks.transition.mockResolvedValue({});
    const req = new Request("http://localhost/api/claims/c/transition", {
      method: "POST",
      headers: {
        cookie,
        "x-csrf-token": csrf,
        "content-type": "application/json",
      },
      body: JSON.stringify({ targetStatus: "PICKED_UP", actor: "another" }),
    });
    expect(
      (await transition(req, { params: Promise.resolve({ id: "c" }) })).status
    ).toBe(200);
    expect(mocks.transition.mock.calls[0][0]).toMatchObject({
      ownerSub: "vol-1",
      actor: "volunteer-a@demo.local",
      orgId: "org-north",
    });

    mocks.dashboard.mockResolvedValue({
      claims: [{ ownerSub: "vol-1" }],
      requests: [],
      shelters: [],
      collectionPoints: [],
      inventory: [],
      auditEvents: [],
    });
    const response = await dashboard(
      new Request("http://localhost/api/dashboard", { headers: { cookie } })
    );
    expect(response.status).toBe(200);
    expect(mocks.dashboard).toHaveBeenCalledWith(
      expect.any(String),
      {
        orgId: "org-north",
        role: "volunteer",
        userId: "vol-1",
      },
      {
        includeAuditEvents: false,
        includeClaimHistory: true,
      }
    );
  });

  it("rejects a missing session", async () => {
    expect(
      (await createClaim(new Request("http://localhost/api/claims", { method: "POST" })))
        .status
    ).toBe(401);
  });
});
