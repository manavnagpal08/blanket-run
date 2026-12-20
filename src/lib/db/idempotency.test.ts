import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, Record<string, unknown>>();
const keyOf = (key: { PK: string; SK: string }) => `${key.PK}::${key.SK}`;
const sendMock = vi.hoisted(() => vi.fn());

vi.mock("./client", () => ({
  getDynamoDocClient: () => ({ send: sendMock }),
  getTableName: () => "test-table",
}));

import { recordPartialReceipt } from "./partial-receipts";
import { reconcileClaim } from "./reconcile";
import {
  createAtomicClaim,
  resolveExistingIdempotentClaim,
} from "./repository";
import { IDEMPOTENCY_TTL_SECONDS, assertIdempotencyNotExpired } from "./tenant-scope";

describe("API idempotency guarantees", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    store.clear();
    delete process.env.REQUIRE_ORGANIZATION_MEMBERSHIP;
    delete process.env.ORG_TABLE_MAP;

    store.set("COLLECTION_POINT#cp-1::METADATA", { PK: "COLLECTION_POINT#cp-1", SK: "METADATA", orgId: "org-north" });
    store.set("SHELTER#sh-1::METADATA", { PK: "SHELTER#sh-1", SK: "METADATA", orgId: "org-north" });
    store.set("REQUEST#req-1::METADATA", { PK: "REQUEST#req-1", SK: "METADATA", orgId: "org-north", shelterId: "sh-1" });
    store.set("COLLECTION_POINT#cp-1::INVENTORY#blankets", { PK: "COLLECTION_POINT#cp-1", SK: "INVENTORY#blankets", available: 20, reserved: 0, delivered: 0, writtenOff: 0, totalReceived: 20 });
    store.set("REQUEST#req-1::ITEM#blankets", { PK: "REQUEST#req-1", SK: "ITEM#blankets", requested: 20, reserved: 0, fulfilled: 0, outstanding: 20 });

    sendMock.mockImplementation(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
      const name = cmd.constructor.name;
      const inp = cmd.input;
      if (name === "GetCommand") {
        const item = store.get(keyOf(inp.Key as { PK: string; SK: string }));
        return item ? { Item: structuredClone(item) } : {};
      }
      if (name === "TransactWriteCommand") {
        const txItems = inp.TransactItems as Array<{
          Put?: { Item: { PK: string; SK: string }; ConditionExpression?: string };
          Update?: { Key: { PK: string; SK: string }; UpdateExpression: string };
          ConditionCheck?: { Key: { PK: string; SK: string } };
        }>;
        for (const item of txItems) {
          if (item.Put && store.has(keyOf(item.Put.Item))) {
            throw Object.assign(new Error("TransactionCanceled"), {
              name: "TransactionCanceledException",
              CancellationReasons: txItems.map((entry) =>
                entry.Put && store.has(keyOf(entry.Put.Item))
                  ? { Code: "ConditionalCheckFailed" }
                  : { Code: "None" }
              ),
            });
          }
        }
        for (const item of txItems) {
          if (item.Put) store.set(keyOf(item.Put.Item), structuredClone(item.Put.Item));
          if (item.Update) {
            const k = keyOf(item.Update.Key);
            const cur = store.get(k) ?? {};
            const vals = (item.Update as { ExpressionAttributeValues?: Record<string, unknown> }).ExpressionAttributeValues ?? {};
            const next = { ...cur };
            if (item.Update.UpdateExpression.includes("available = available - :qty")) {
              next.available = Number(cur.available) - Number(vals[":qty"]);
              next.reserved = Number(cur.reserved) + Number(vals[":qty"]);
            } else if (item.Update.UpdateExpression.includes("delivered = delivered + :qty")) {
              next.reserved = Number(cur.reserved) - Number(vals[":qty"]);
              next.delivered = Number(cur.delivered) + Number(vals[":qty"]);
            } else if (item.Update.UpdateExpression.includes("fulfilled = fulfilled + :qty")) {
              next.reserved = Number(cur.reserved) - Number(vals[":qty"]);
              next.fulfilled = Number(cur.fulfilled) + Number(vals[":qty"]);
            } else if (item.Update.UpdateExpression.includes("outstanding = outstanding - :qty")) {
              next.reserved = Number(cur.reserved) + Number(vals[":qty"]);
              next.outstanding = Number(cur.outstanding) - Number(vals[":qty"]);
            } else if (vals[":status"]) {
              next.status = vals[":status"];
              if (vals[":received"]) next.receivedQuantities = vals[":received"];
              if (vals[":nextVersion"]) next.receiptVersion = vals[":nextVersion"];
            }
            store.set(k, next);
          }
        }
        return {};
      }
      return {};
    });
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("writes expiresAt and orgId on IDEMPOTENCY, RECEIPT_OPERATION, and RECONCILE records and replays original receipt result", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const { claim } = await createAtomicClaim({
      ownerSub: "vol-1",
      orgId: "org-north",
      collectionPointId: "cp-1",
      shelterId: "sh-1",
      requestId: "req-1",
      volunteerLabel: "Vol 1",
      idempotencyKey: "idem-ttl-claim-1",
      lines: [{ itemType: "blankets", quantity: 5 }],
    });

    const idemRecord = store.get("IDEMPOTENCY#idem-ttl-claim-1::METADATA")!;
    expect(idemRecord.orgId).toBe("org-north");
    expect(Number(idemRecord.expiresAt)).toBeGreaterThanOrEqual(nowSec + IDEMPOTENCY_TTL_SECONDS - 5);

    // Move claim to PICKED_UP
    store.set(`CLAIM#${claim.id}::METADATA`, { ...store.get(`CLAIM#${claim.id}::METADATA`)!, status: "PICKED_UP" });

    const r1 = await recordPartialReceipt({
      claimId: claim.id,
      operationId: "rcpt-ttl-12345",
      actor: "coord",
      orgId: "org-north",
      lines: [{ itemType: "blankets", quantity: 3 }],
    });
    const r2 = await recordPartialReceipt({
      claimId: claim.id,
      operationId: "rcpt-ttl-12345",
      actor: "coord",
      orgId: "org-north",
      lines: [{ itemType: "blankets", quantity: 3 }],
    });

    expect(r1).toEqual({ replay: false, complete: false, remaining: { blankets: 2 } });
    // Replay returns the EXACT original successful result
    expect(r2).toEqual({ replay: true, complete: false, remaining: { blankets: 2 } });
    const rcptOp = store.get("RECEIPT_OPERATION#rcpt-ttl-12345::METADATA")!;
    expect(rcptOp.orgId).toBe("org-north");
    expect(Number(rcptOp.expiresAt)).toBeGreaterThanOrEqual(nowSec + IDEMPOTENCY_TTL_SECONDS - 5);

    await reconcileClaim({
      claimId: claim.id,
      operationId: "recon-ttl-12345",
      actor: "coord",
      orgId: "org-north",
      lines: [{ itemType: "blankets", returned: 2, lost: 0 }],
    });
    const reconOp = store.get("RECONCILE#recon-ttl-12345::METADATA")!;
    expect(reconOp.orgId).toBe("org-north");
    expect(Number(reconOp.expiresAt)).toBeGreaterThanOrEqual(nowSec + IDEMPOTENCY_TTL_SECONDS - 5);
  });

  it("handles retry after uncertain timeout where the transaction actually committed", async () => {
    const baseImpl = sendMock.getMockImplementation()!;
    let firstTx = true;
    sendMock.mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "TransactWriteCommand" && firstTx) {
        firstTx = false;
        await baseImpl(cmd); // Commit succeeded in DynamoDB...
        throw new Error("Socket timeout while reading response"); // ...but client never saw it
      }
      return baseImpl(cmd);
    });

    const payload = {
      ownerSub: "vol-1",
      orgId: "org-north",
      collectionPointId: "cp-1",
      shelterId: "sh-1",
      requestId: "req-1",
      volunteerLabel: "Vol 1",
      idempotencyKey: "idem-timeout-retry-1",
      lines: [{ itemType: "blankets" as const, quantity: 4 }],
    };

    await expect(createAtomicClaim(payload)).rejects.toThrow(/timeout/i);
    const retry = await createAtomicClaim(payload);
    expect(retry.idempotentReplay).toBe(true);
    expect(retry.claim.lines).toEqual([{ itemType: "blankets", quantity: 4 }]);
    expect(store.get("COLLECTION_POINT#cp-1::INVENTORY#blankets")!.available).toBe(16);
    expect(store.get("COLLECTION_POINT#cp-1::INVENTORY#blankets")!.reserved).toBe(4);
  });

  it("fails closed on expired idempotency keys across claim, receipt, and reconcile without re-executing", async () => {
    const past = Math.floor(Date.now() / 1000) - 10;
    expect(() => assertIdempotencyNotExpired({ expiresAt: past })).toThrow(/expired/i);
    expect(() => assertIdempotencyNotExpired({ expiresAt: past + 100 })).not.toThrow();

    store.set("IDEMPOTENCY#idem-expired-1::METADATA", {
      PK: "IDEMPOTENCY#idem-expired-1",
      SK: "METADATA",
      orgId: "org-north",
      payloadHash: "any",
      claimId: "c-old",
      expiresAt: past,
    });
    await expect(
      createAtomicClaim({
        ownerSub: "vol-1",
        orgId: "org-north",
        collectionPointId: "cp-1",
        shelterId: "sh-1",
        requestId: "req-1",
        volunteerLabel: "Vol 1",
        idempotencyKey: "idem-expired-1",
        lines: [{ itemType: "blankets", quantity: 2 }],
      })
    ).rejects.toThrow(/expired/i);

    store.set("RECEIPT_OPERATION#rcpt-expired-1::METADATA", {
      PK: "RECEIPT_OPERATION#rcpt-expired-1",
      SK: "METADATA",
      orgId: "org-north",
      payloadHash: "any",
      expiresAt: past,
    });
    await expect(
      recordPartialReceipt({
        claimId: "c-1",
        operationId: "rcpt-expired-1",
        actor: "coord",
        orgId: "org-north",
        lines: [{ itemType: "blankets", quantity: 1 }],
      })
    ).rejects.toThrow(/expired/i);

    store.set("RECONCILE#recon-expired-1::METADATA", {
      PK: "RECONCILE#recon-expired-1",
      SK: "METADATA",
      orgId: "org-north",
      hash: "any",
      expiresAt: past,
    });
    await expect(
      reconcileClaim({
        claimId: "c-1",
        operationId: "recon-expired-1",
        actor: "coord",
        orgId: "org-north",
        lines: [{ itemType: "blankets", returned: 1, lost: 0 }],
      })
    ).rejects.toThrow(/expired/i);

    // Stock untouched
    expect(store.get("COLLECTION_POINT#cp-1::INVENTORY#blankets")!.available).toBe(20);
  });

  it("rejects unscoped IDEMPOTENCY records in strict multi-org mode", async () => {
    process.env.REQUIRE_ORGANIZATION_MEMBERSHIP = "true";
    store.set("IDEMPOTENCY#idem-legacy-1::METADATA", {
      PK: "IDEMPOTENCY#idem-legacy-1",
      SK: "METADATA",
      payloadHash: "hash",
      claimId: "c-1",
    });
    await expect(
      resolveExistingIdempotentClaim({ send: sendMock }, "test-table", "idem-legacy-1", "hash", [], undefined, "org-north")
    ).rejects.toThrow(/FORBIDDEN/);
  });

  it("rejects simultaneous duplicate claim requests so only one executes and both return the same claim", async () => {
    const payload = {
      ownerSub: "vol-1",
      orgId: "org-north",
      collectionPointId: "cp-1",
      shelterId: "sh-1",
      requestId: "req-1",
      volunteerLabel: "Vol 1",
      idempotencyKey: "idem-simultaneous-1",
      lines: [{ itemType: "blankets" as const, quantity: 3 }],
    };
    const [a, b] = await Promise.all([createAtomicClaim(payload), createAtomicClaim(payload)]);
    expect(a.claim.id).toBe(b.claim.id);
    expect([a.idempotentReplay, b.idempotentReplay].sort()).toEqual([false, true]);
    expect(store.get("COLLECTION_POINT#cp-1::INVENTORY#blankets")!.reserved).toBe(3);
  });

  it("rejects payload mismatch for claim, partial receipt, and reconciliation reusing the same key", async () => {
    const { claim } = await createAtomicClaim({
      ownerSub: "vol-1",
      orgId: "org-north",
      collectionPointId: "cp-1",
      shelterId: "sh-1",
      requestId: "req-1",
      volunteerLabel: "Vol 1",
      idempotencyKey: "idem-mismatch-1",
      lines: [{ itemType: "blankets", quantity: 5 }],
    });
    await expect(
      createAtomicClaim({
        ownerSub: "vol-1",
        orgId: "org-north",
        collectionPointId: "cp-1",
        shelterId: "sh-1",
        requestId: "req-1",
        volunteerLabel: "Vol 1",
        idempotencyKey: "idem-mismatch-1",
        lines: [{ itemType: "blankets", quantity: 6 }],
      })
    ).rejects.toThrow(/CONFLICT: Idempotency key/);

    store.set(`CLAIM#${claim.id}::METADATA`, { ...store.get(`CLAIM#${claim.id}::METADATA`)!, status: "PICKED_UP" });
    await recordPartialReceipt({
      claimId: claim.id,
      operationId: "rcpt-mismatch-1",
      actor: "coord",
      orgId: "org-north",
      lines: [{ itemType: "blankets", quantity: 2 }],
    });
    await expect(
      recordPartialReceipt({
        claimId: claim.id,
        operationId: "rcpt-mismatch-1",
        actor: "coord",
        orgId: "org-north",
        lines: [{ itemType: "blankets", quantity: 3 }],
      })
    ).rejects.toThrow(/CONFLICT: Receipt operation ID already used/);

    await reconcileClaim({
      claimId: claim.id,
      operationId: "recon-mismatch-1",
      actor: "coord",
      orgId: "org-north",
      lines: [{ itemType: "blankets", returned: 3, lost: 0 }],
    });
    await expect(
      reconcileClaim({
        claimId: claim.id,
        operationId: "recon-mismatch-1",
        actor: "coord",
        orgId: "org-north",
        lines: [{ itemType: "blankets", returned: 2, lost: 1 }],
      })
    ).rejects.toThrow(/CONFLICT: Operation ID reused/);
  });
});
