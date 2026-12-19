import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), client: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireAuth: mocks.auth }));
vi.mock("@/lib/db/client", () => ({
  getAwsRegion: () => "us-east-1",
  getTableName: () => "auth-table",
  getDynamoDocClient: mocks.client,
}));
import { GET } from "./route";

it("rejects unauthenticated callers before inspecting AWS configuration", async () => {
  mocks.auth.mockRejectedValue(new Error("UNAUTHORIZED: Authentication required."));
  const response = await GET(new Request("https://example.org/api/health"));
  expect(response.status).toBe(401);
  expect(mocks.client).not.toHaveBeenCalled();
  expect(mocks.auth).toHaveBeenCalledWith(expect.any(Request), {
    allowedRoles: ["coordinator"], requireCsrf: false,
  });
});
