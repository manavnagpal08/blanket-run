import { expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ send: vi.fn(), list: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireAuth: vi.fn().mockResolvedValue({ userId: "u", email: "u@example.org", role: "coordinator", orgId: "north" }) }));
vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return { ...actual, enforceRateLimit: vi.fn().mockResolvedValue(null) };
});
vi.mock("@/lib/db/tenant-table", () => ({ tenantTable: () => "north-table" }));
vi.mock("@/lib/db/client", () => ({ getDynamoDocClient: () => ({ send: m.send }) }));
vi.mock("@/lib/db/repository", () => ({ listLiveDashboardData: m.list }));
import { POST } from "./route";

it("checks outstanding demand in the same transaction and does not reconfirm it", async () => {
  m.list.mockResolvedValue({ requests: [{ id: "r", priority: "normal", lastConfirmedAt: "2020-01-01T00:00:00Z", items: [{ itemType: "blankets", requested: 5, reserved: 0, fulfilled: 0 }] }] });
  m.send.mockResolvedValue({});
  const response = await POST(new Request("https://example.org/api/requests/escalate-stale", { method: "POST" }));
  expect(response.status).toBe(200);
  const txn = m.send.mock.calls[0][0].input.TransactItems;
  expect(txn[0].Update.UpdateExpression).not.toContain("lastConfirmedAt");
  expect(txn[1].ConditionCheck.ConditionExpression).toContain("outstanding > :zero");
  expect(txn[1].ConditionCheck.Key.SK).toBe("ITEM#blankets");
  m.send.mockRejectedValueOnce(Object.assign(new Error("raced"), { name: "TransactionCanceledException", CancellationReasons: [{ Code: "None" }, { Code: "ConditionalCheckFailed" }] }));
  const raced = await POST(new Request("https://example.org/api/requests/escalate-stale", { method: "POST" }));
  expect((await raced.json()).escalatedCount).toBe(0);
});
