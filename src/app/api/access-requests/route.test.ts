import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), limited: vi.fn(), submit: vi.fn(), list: vi.fn(), table: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireAuth: mocks.auth }));
vi.mock("@/lib/security/rate-limit", () => ({ enforceRateLimit: mocks.limited }));
vi.mock("@/lib/db/tenant-table", () => ({ tenantTable: mocks.table }));
vi.mock("@/lib/security/access-requests", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/security/access-requests")>()), submitAccessRequest: mocks.submit, listAccessRequests: mocks.list }));
import { GET, POST } from "./route";
const body = { name: "Demo Applicant", email: "person@example.test", organizationId: "north", requestedRole: "volunteer" };
const request = (data: unknown, origin = "http://localhost") => new Request("http://localhost/api/access-requests", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(data) });
describe("access request endpoint", () => {
  beforeEach(() => { vi.clearAllMocks(); delete process.env.PUBLIC_HTTPS_ORIGIN; mocks.limited.mockResolvedValue(null); mocks.table.mockReturnValue("tenant-north"); mocks.submit.mockResolvedValue(undefined); });
  it("records a validated request but never creates an account or grants the requested role", async () => {
    const result = await POST(request(body));
    expect(result.status).toBe(202); expect(mocks.submit).toHaveBeenCalledWith(body);
    expect(mocks.limited).toHaveBeenCalledTimes(2);
  });
  it("rejects cross-origin, invalid roles and a blocked rate limit", async () => {
    expect((await POST(request(body, "https://evil.test"))).status).toBe(403);
    expect((await POST(request({ ...body, requestedRole: "admin" }))).status).toBe(400);
    mocks.limited.mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect((await POST(request(body))).status).toBe(429);
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("does not reveal or persist unknown organization codes", async () => {
    mocks.table.mockImplementation(() => { throw new Error("unknown"); });
    expect((await POST(request(body))).status).toBe(202); expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("lists only the authenticated coordinator's organization", async () => {
    mocks.auth.mockResolvedValue({ role: "coordinator", orgId: "north", userId: "one" }); mocks.list.mockResolvedValue([]);
    expect((await GET(new Request("http://localhost/api/access-requests"))).status).toBe(200);
    expect(mocks.auth).toHaveBeenCalledWith(expect.any(Request), { allowedRoles: ["coordinator"], requireCsrf: false });
    expect(mocks.list).toHaveBeenCalledWith("north");
  });
});
