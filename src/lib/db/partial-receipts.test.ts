import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("./client", () => ({ getDynamoDocClient: () => ({ send }), getTableName: () => "test" }));
import { recordPartialReceipt } from "./partial-receipts";

describe("partial receipts", () => {
  beforeEach(() => send.mockReset());
  it("reserves the unreceived balance while moving only received units atomically", async () => {
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({ Item: { status: "PICKED_UP", lines: [{ itemType: "blankets", quantity: 20 }], collectionPointId: "cp", requestId: "req" } }).mockResolvedValueOnce({});
    const result = await recordPartialReceipt({ claimId: "c", operationId: "operation1", actor: "coordinator", lines: [{ itemType: "blankets", quantity: 15 }], discrepancy: "Five still with volunteer" });
    expect(result).toMatchObject({ complete: false, remaining: { blankets: 5 } });
    const transaction = send.mock.calls[2][0].input.TransactItems;
    expect(transaction).toHaveLength(4);
    expect(transaction[2].Update.ExpressionAttributeValues[":qty"]).toBe(15);
    expect(transaction[3].Update.ExpressionAttributeValues[":qty"]).toBe(15);
    expect(transaction[1].Update.ExpressionAttributeValues[":status"]).toBe("PICKED_UP");
  });
  it("rejects receipts beyond claim-local remaining quantity", async () => {
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({ Item: { status: "PICKED_UP", lines: [{ itemType: "blankets", quantity: 20 }], receivedQuantities: { blankets: 15 } } });
    await expect(recordPartialReceipt({ claimId: "c", operationId: "operation2", actor: "coordinator", lines: [{ itemType: "blankets", quantity: 6 }] })).rejects.toThrow("exceeds");
    expect(send).toHaveBeenCalledTimes(2);
  });
});
