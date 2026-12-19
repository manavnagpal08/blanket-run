import { expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getDynamoDocClient: () => ({ send: mocks.send }), getTableName: () => "test-table" }));
import { createAtomicClaim } from "./repository";

it("retries repeated transaction lock conflicts with the same guarded claim", async () => {
  vi.useFakeTimers();
  let transactions = 0;
  const keys: string[] = [];
  mocks.send.mockImplementation(async (command) => {
    if (command.constructor.name === "GetCommand") return {};
    transactions++;
    keys.push(command.input.TransactItems[1].Put.Item.claimId);
    if (transactions < 4) throw Object.assign(new Error("locked"), { name: "TransactionCanceledException", CancellationReasons: [{ Code: "TransactionConflict" }] });
    return {};
  });
  try {
    const promise = createAtomicClaim({ collectionPointId: "p", shelterId: "s", requestId: "r", volunteerLabel: "v", idempotencyKey: "same-key", lines: [{ itemType: "blankets", quantity: 1 }] }, "test-table");
    await vi.runAllTimersAsync();
    expect((await promise).idempotentReplay).toBe(false);
    expect(transactions).toBe(4);
    expect(new Set(keys).size).toBe(1);
  } finally { vi.useRealTimers(); }
});
