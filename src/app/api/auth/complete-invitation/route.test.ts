import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ send: vi.fn(), limit: vi.fn(), verify: vi.fn(), persist: vi.fn() }));
vi.mock("@aws-sdk/client-cognito-identity-provider", async (original) => ({ ...(await original<typeof import("@aws-sdk/client-cognito-identity-provider")>()), CognitoIdentityProviderClient: class { send = mocks.send; } }));
vi.mock("@/lib/security/rate-limit", () => ({ enforceRateLimit: mocks.limit }));
vi.mock("@/lib/auth/session", () => ({ CSRF_COOKIE_NAME: "br_csrf", SESSION_COOKIE_NAME: "br_session", SESSION_TTL_SECONDS: 7200, createPersistedSession: mocks.persist, generateCsrfToken: () => "csrf", verifyCognitoIdToken: mocks.verify }));
import { POST } from "./route";
describe("complete invitation", () => {
  beforeEach(() => { vi.clearAllMocks(); delete process.env.PUBLIC_HTTPS_ORIGIN; process.env.COGNITO_CLIENT_ID = "client"; mocks.limit.mockResolvedValue(null); });
  const request = (origin = "http://localhost") => new Request("http://localhost/api/auth/complete-invitation", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ username: "user", session: "challenge", password: "Long-password-123!" }) });
  it("sets a session only after Cognito and membership verification succeed", async () => {
    mocks.send.mockResolvedValue({ AuthenticationResult: { IdToken: "id-token" } });
    mocks.verify.mockResolvedValue({ userId: "subject", orgId: "north", role: "volunteer" }); mocks.persist.mockResolvedValue({ token: "signed" });
    const response = await POST(request());
    expect(response.status).toBe(200); expect(mocks.verify).toHaveBeenCalledWith("id-token"); expect(mocks.persist).toHaveBeenCalledOnce();
    expect(mocks.send.mock.calls[0][0].input.ChallengeName).toBe("NEW_PASSWORD_REQUIRED");
    expect(response.headers.getSetCookie().join(" ")).toContain("HttpOnly");
  });
  it("rejects foreign origins and does not issue a session for invalid invitations", async () => {
    expect((await POST(request("https://evil.test"))).status).toBe(403);
    mocks.send.mockRejectedValue(new Error("invalid challenge"));
    expect((await POST(request())).status).toBe(400);
    expect(mocks.persist).not.toHaveBeenCalled();
  });
  it("does not issue a session without verified membership", async () => {
    mocks.send.mockResolvedValue({ AuthenticationResult: { IdToken: "id-token" } }); mocks.verify.mockRejectedValue(new Error("FORBIDDEN: No membership"));
    expect((await POST(request())).status).toBe(403); expect(mocks.persist).not.toHaveBeenCalled();
  });
});
