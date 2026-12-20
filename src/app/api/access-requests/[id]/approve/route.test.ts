import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), limit: vi.fn(), send: vi.fn(), cognito: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireAuth: mocks.auth }));
vi.mock("@/lib/security/rate-limit", () => ({ enforceRateLimit: mocks.limit }));
vi.mock("@/lib/db/client", () => ({ getTableName: () => "control", getDynamoDocClient: () => ({ send: mocks.send }) }));
vi.mock("@aws-sdk/client-cognito-identity-provider", async (importOriginal) => ({ ...(await importOriginal<typeof import("@aws-sdk/client-cognito-identity-provider")>()), CognitoIdentityProviderClient: class { send = mocks.cognito; } }));
import { POST } from "./route";

const id = "12345678-1234-1234-1234-123456789abc";
const params = Promise.resolve({ id });
const request = () => new Request("http://localhost/api/access-requests/" + id + "/approve", { method: "POST" });

describe("access request approval", () => {
  beforeEach(() => {
    vi.clearAllMocks(); process.env.COGNITO_USER_POOL_ID = "pool";
    mocks.auth.mockResolvedValue({ orgId: "north", userId: "coord" }); mocks.limit.mockResolvedValue(null);
  });
  it("never provisions a request from another organization", async () => {
    mocks.send.mockResolvedValueOnce({ Item: { organizationId: "south", status: "PENDING", expiresAt: Math.floor(Date.now() / 1000) + 3600, requestedRole: "coordinator", email: "test@example.test" } });
    const response = await POST(request(), { params });
    expect(response.status).toBe(404); expect(mocks.cognito).not.toHaveBeenCalled();
    expect(mocks.send.mock.calls[0][0].input.Key.PK).toBe("ACCESS_REQUEST#north");
  });
  it("uses only the approved stored role and installs membership before sending the invitation", async () => {
    mocks.send.mockResolvedValueOnce({ Item: { organizationId: "north", status: "PENDING", expiresAt: Math.floor(Date.now() / 1000) + 3600, requestedRole: "volunteer", email: "test@example.test" } }).mockResolvedValue({});
    mocks.cognito.mockResolvedValueOnce({ User: { Username: "user-1", Attributes: [{ Name: "sub", Value: "subject-1" }] } }).mockResolvedValue({});
    const response = await POST(request(), { params });
    expect(response.status).toBe(200);
    expect(mocks.auth).toHaveBeenCalledWith(expect.any(Request), { allowedRoles: ["coordinator"] });
    expect(mocks.cognito.mock.calls[0][0].input.MessageAction).toBe("SUPPRESS");
    expect(mocks.cognito.mock.calls[1][0].input.GroupName).toBe("volunteer");
    const membership = mocks.send.mock.calls.find(([command]) => command.input.Item?.entityType === "MEMBERSHIP");
    expect(membership?.[0].input.Item).toMatchObject({ subject: "subject-1", role: "volunteer", organizationId: "north", active: true });
    expect(membership?.[0].input.ConditionExpression).toContain("attribute_not_exists");
    expect(mocks.cognito.mock.calls[2][0].input.MessageAction).toBe("RESEND");
    expect(mocks.cognito.mock.calls[2][0].input.Username).toBe("test@example.test");
    expect(mocks.send.mock.invocationCallOrder[mocks.send.mock.calls.indexOf(membership!)]).toBeLessThan(mocks.cognito.mock.invocationCallOrder[2]);
  });
  it("rejects an expired request before creating an account", async () => {
    mocks.send.mockResolvedValueOnce({ Item: { organizationId: "north", status: "PENDING", expiresAt: 1, requestedRole: "volunteer", email: "test@example.test" } });
    expect((await POST(request(), { params })).status).toBe(404);
    expect(mocks.cognito).not.toHaveBeenCalled();
  });
  it("stops before provisioning if another coordinator claimed the request", async () => {
    mocks.send.mockResolvedValueOnce({ Item: { organizationId: "north", status: "PENDING", expiresAt: Math.floor(Date.now() / 1000) + 3600, requestedRole: "volunteer", email: "test@example.test" } }).mockRejectedValueOnce(new Error("conditional conflict"));
    expect((await POST(request(), { params })).status).toBe(409);
    expect(mocks.cognito).not.toHaveBeenCalled();
  });
  it("fails closed if provisioning fails before the email is sent", async () => {
    mocks.send.mockResolvedValueOnce({ Item: { organizationId: "north", status: "PENDING", expiresAt: Math.floor(Date.now() / 1000) + 3600, requestedRole: "coordinator", email: "test@example.test" } }).mockResolvedValue({});
    mocks.cognito.mockRejectedValueOnce(new Error("failed"));
    expect((await POST(request(), { params })).status).toBe(503);
    expect(mocks.cognito).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls.at(-1)?.[0].input.ExpressionAttributeValues[":failed"]).toBe("NEEDS_ADMIN_REVIEW");
  });
});
