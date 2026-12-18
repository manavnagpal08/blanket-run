import { beforeEach, describe, expect, it, vi } from "vitest";
const send = vi.hoisted(() => vi.fn());
vi.mock("./client", () => ({ getDynamoDocClient: () => ({ send }), getTableName: () => "test" }));
import { reconcileClaim } from "./reconcile";

describe("reconcile claim", () => {
  beforeEach(() => send.mockReset());
  it("returns and writes off the exact remaining quantity atomically", async () => {
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({ Item: { status: "PICKED_UP", lines: [{ itemType: "blankets", quantity: 20 }], receivedQuantities: { blankets: 15 }, receiptVersion: 1, collectionPointId: "cp", requestId: "req" } }).mockResolvedValueOnce({});
    await reconcileClaim({ claimId: "c", operationId: "operation1", actor: "coord", lines: [{ itemType: "blankets", returned: 3, lost: 2 }] });
    const items = send.mock.calls[2][0].input.TransactItems;
    expect(items[2].Update.ExpressionAttributeValues).toMatchObject({ ":qty": 5, ":returned": 3, ":lost": 2 });
    expect(items[3].Update.ExpressionAttributeValues[":qty"]).toBe(5);
    expect(items[1].Update.ExpressionAttributeValues[":status"]).toBe("RECONCILED");
  });
  it("rejects quantities that do not account for the entire remainder", async () => {
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({ Item: { status: "PICKED_UP", lines: [{ itemType: "blankets", quantity: 20 }], receivedQuantities: { blankets: 15 } } });
    await expect(reconcileClaim({ claimId: "c", operationId: "operation2", actor: "coord", lines: [{ itemType: "blankets", returned: 3, lost: 1 }] })).rejects.toThrow("every unreceived");
    expect(send).toHaveBeenCalledTimes(2);
  });
});
