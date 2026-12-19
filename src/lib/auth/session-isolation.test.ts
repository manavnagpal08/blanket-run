import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ send: vi.fn(), membership: vi.fn() }));
vi.mock("@/lib/db/client", () => ({
  getDynamoDocClient: () => ({ send: mocks.send }),
  getTableName: () => "auth-table",
}));
vi.mock("@/lib/security/verified-membership", () => ({
  resolveVerifiedMembership: mocks.membership,
}));
import { createSessionToken, getOptionalSession, requireAuth } from "./session";

afterEach(() => {
  delete process.env.SESSION_SECRET;
  delete process.env.REQUIRE_ORGANIZATION_MEMBERSHIP;
  vi.clearAllMocks();
});

it("rejects revoked, missing, or mismatched membership in strict mode", async () => {
  process.env.SESSION_SECRET = "test-only-secret-at-least-24-characters";
  process.env.REQUIRE_ORGANIZATION_MEMBERSHIP = "true";
  const user = { userId: "user", email: "user@example.org", role: "volunteer" as const, orgId: "north", sid: "session" };
  const token = await createSessionToken(user);
  const request = new Request("https://example.org/api/dashboard", { headers: { cookie: `br_session=${token}` } });
  mocks.membership.mockResolvedValue("south");
  expect(await getOptionalSession(request)).toBeNull();
  mocks.membership.mockResolvedValue("north");
  mocks.send.mockResolvedValue({});
  expect(await getOptionalSession(request)).toBeNull();
  mocks.send.mockResolvedValue({ Item: { PK: "SESSION#session", userId: "user", orgId: "north", expiresAt: Math.floor(Date.now() / 1000) + 60 } });
  expect((await requireAuth(request)).orgId).toBe("north");
  const noSid = await createSessionToken({ ...user, sid: undefined });
  const missing = new Request("https://example.org/api/dashboard", { headers: { cookie: `br_session=${noSid}` } });
  expect(await getOptionalSession(missing)).toBeNull();
});
