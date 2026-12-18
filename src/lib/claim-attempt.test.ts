import { describe, expect, it } from "vitest";
import { claimAttemptSlot, getClaimAttemptId } from "./claim-attempt";

describe("claim retries", () => {
  it("reuses a pending key across reloads and clears it after success", () => {
    const records = new Map<string, string>();
    const store = { getItem: (key: string) => records.get(key) ?? null, setItem: (key: string, value: string) => { records.set(key, value); }, removeItem: (key: string) => { records.delete(key); } };
    const payload = { viewerSubject: "user-a", collectionPointId: "p", shelterId: "s", requestId: "r", lines: [{ itemType: "blankets" as const, quantity: 5 }] };
    const slot = claimAttemptSlot(payload);
    expect(getClaimAttemptId(store, slot, () => "first-id")).toBe("first-id");
    expect(getClaimAttemptId(store, claimAttemptSlot(payload), () => "wrong-new-id")).toBe("first-id");
    store.removeItem(slot);
    expect(getClaimAttemptId(store, slot, () => "new-id")).toBe("new-id");
    expect(claimAttemptSlot({ ...payload, lines: [{ itemType: "blankets", quantity: 6 }] })).not.toBe(slot);
    expect(claimAttemptSlot({ ...payload, viewerSubject: "user-b" })).not.toBe(slot);
  });
});
