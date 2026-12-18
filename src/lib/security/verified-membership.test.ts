import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getDynamoDocClient: () => ({ send: mocks.send }), getTableName: () => "table" }));
import { resolveVerifiedMembership } from "./verified-membership";
beforeEach(() => mocks.send.mockReset());
it("accepts exactly one active admin-provisioned matching membership", async () => {
  const membership = { subject: "user", role: "volunteer", organizationId: "north", active: true, SK: "ORG#north" };
  mocks.send.mockResolvedValueOnce({ Items: [membership] });
  expect(await resolveVerifiedMembership("user", "volunteer")).toBe("north");
  mocks.send.mockResolvedValueOnce({ Items: [membership, { ...membership, organizationId: "south", SK: "ORG#south" }] });
  expect(await resolveVerifiedMembership("user", "volunteer")).toBeNull();
  mocks.send.mockResolvedValueOnce({ Items: [{ ...membership, active: false }] });
  expect(await resolveVerifiedMembership("user", "volunteer")).toBeNull();
});
