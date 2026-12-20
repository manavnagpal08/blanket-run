import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory transactional store simulating DynamoDB ConditionExpression & all-or-nothing TransactWriteCommand
const store = new Map<string, Record<string, unknown>>();
const keyOf = (key: { PK: string; SK: string }) => `${key.PK}::${key.SK}`;

function evalExpr(
  item: Record<string, unknown> | undefined,
  expr: string | undefined,
  names: Record<string, string> | undefined,
  values: Record<string, unknown> | undefined
): boolean {
  if (!expr) return true;
  const resolveName = (token: string) => names?.[token] ?? token;
  const resolveVal = (token: string) => values?.[token];

  // Split top-level AND clauses (supports simple parenthesized OR)
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < expr.length; i += 1) {
    if (expr[i] === "(") depth += 1;
    else if (expr[i] === ")") depth -= 1;
    else if (depth === 0 && expr.slice(i, i + 5) === " AND ") {
      parts.push(expr.slice(start, i).trim());
      start = i + 5;
      i += 4;
    }
  }
  parts.push(expr.slice(start).trim());

  const evalAtom = (atom: string): boolean => {
    const trimmed = atom.trim();
    if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
      return trimmed
        .slice(1, -1)
        .split(" OR ")
        .some((branch) => evalAtom(branch));
    }
    let m: RegExpMatchArray | null;
    if ((m = trimmed.match(/^attribute_not_exists\(([^)]+)\)$/))) {
      return !item || item[resolveName(m[1]!)] === undefined;
    }
    if ((m = trimmed.match(/^attribute_exists\(([^)]+)\)$/))) {
      return Boolean(item) && item![resolveName(m[1]!)] !== undefined;
    }
    if ((m = trimmed.match(/^([#\w.]+)\s*>=\s*(:\w+)$/))) {
      return Boolean(item) && Number(item![resolveName(m[1]!)]) >= Number(resolveVal(m[2]!));
    }
    if ((m = trimmed.match(/^([#\w.]+)\s*=\s*(:\w+)$/))) {
      return Boolean(item) && item![resolveName(m[1]!)] === resolveVal(m[2]!);
    }
    return true;
  };

  return parts.every(evalAtom);
}

function applyUpdate(
  current: Record<string, unknown> | undefined,
  updateExpr: string,
  names: Record<string, string> | undefined,
  values: Record<string, unknown> | undefined
): Record<string, unknown> {
  const next = { ...(current ?? {}) };
  const resolveName = (t: string) => names?.[t] ?? t;
  const resolveVal = (t: string) => values?.[t];

  const addIdx = updateExpr.indexOf(" ADD ");
  const setPart = (addIdx === -1 ? updateExpr : updateExpr.slice(0, addIdx)).replace(/^SET\s+/, "");
  const addPart = addIdx === -1 ? "" : updateExpr.slice(addIdx + 5);

  for (const clause of setPart.split(",").map((c) => c.trim()).filter(Boolean)) {
    const eq = clause.indexOf("=");
    const lhs = resolveName(clause.slice(0, eq).trim());
    const rhs = clause.slice(eq + 1).trim();
    let m: RegExpMatchArray | null;
    if ((m = rhs.match(/^if_not_exists\(([^,]+),\s*(:\w+)\)\s*\+\s*(:\w+)$/))) {
      const base = next[resolveName(m[1]!.trim())] ?? resolveVal(m[2]!);
      next[lhs] = Number(base) + Number(resolveVal(m[3]!));
    } else if ((m = rhs.match(/^if_not_exists\(([^,]+),\s*(:\w+)\)$/))) {
      next[lhs] = next[resolveName(m[1]!.trim())] ?? resolveVal(m[2]!);
    } else if ((m = rhs.match(/^list_append\(if_not_exists\(([^,]+),\s*(:\w+)\),\s*(:\w+)\)$/))) {
      const arr = (next[resolveName(m[1]!.trim())] as unknown[] | undefined) ?? (resolveVal(m[2]!) as unknown[]);
      next[lhs] = [...arr, ...(resolveVal(m[3]!) as unknown[])];
    } else if ((m = rhs.match(/^list_append\(([^,]+),\s*(:\w+)\)$/))) {
      const arr = (next[resolveName(m[1]!.trim())] as unknown[] | undefined) ?? [];
      next[lhs] = [...arr, ...(resolveVal(m[2]!) as unknown[])];
    } else if ((m = rhs.match(/^(\w+)\s*-\s*(:\w+)$/))) {
      next[lhs] = Number(next[resolveName(m[1]!)]) - Number(resolveVal(m[2]!));
    } else if ((m = rhs.match(/^(\w+)\s*\+\s*(:\w+)$/))) {
      next[lhs] = Number(next[resolveName(m[1]!)]) + Number(resolveVal(m[2]!));
    } else if (rhs.startsWith(":")) {
      next[lhs] = resolveVal(rhs);
    }
  }

  if (addPart) {
    for (const clause of addPart.split(",").map((c) => c.trim()).filter(Boolean)) {
      const [lhsRaw, valToken] = clause.split(/\s+/);
      const lhs = resolveName(lhsRaw!);
      next[lhs] = Number(next[lhs] ?? 0) + Number(resolveVal(valToken!));
    }
  }
  return next;
}

const sendMock = vi.hoisted(() => vi.fn());
vi.mock("./client", () => ({
  getDynamoDocClient: () => ({ send: sendMock }),
  getTableName: () => "test-table",
}));

import { recordPartialReceipt } from "./partial-receipts";
import { reconcileClaim } from "./reconcile";
import {
  addInventoryStock,
  createAtomicClaim,
  transitionClaimStatus,
  writeOffInventoryStock,
} from "./repository";
import { assertInventoryInvariant, assertRequestLineInvariant } from "@/lib/validation";
import type { InventoryRecord, RequestItemLine } from "@/lib/types";

function installInMemoryDynamo() {
  sendMock.mockImplementation(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
    const name = cmd.constructor.name;
    const inp = cmd.input;

    if (name === "GetCommand") {
      const key = inp.Key as { PK: string; SK: string };
      const item = store.get(keyOf(key));
      return item ? { Item: structuredClone(item) } : {};
    }

    if (name === "PutCommand") {
      const item = inp.Item as { PK: string; SK: string };
      const existing = store.get(keyOf(item));
      if (!evalExpr(existing, inp.ConditionExpression as string | undefined, inp.ExpressionAttributeNames as Record<string, string>, inp.ExpressionAttributeValues as Record<string, unknown>)) {
        throw Object.assign(new Error("ConditionalCheckFailed"), { name: "ConditionalCheckFailedException" });
      }
      store.set(keyOf(item), structuredClone(item));
      return {};
    }

    if (name === "UpdateCommand") {
      const key = inp.Key as { PK: string; SK: string };
      const existing = store.get(keyOf(key));
      if (!evalExpr(existing, inp.ConditionExpression as string | undefined, inp.ExpressionAttributeNames as Record<string, string>, inp.ExpressionAttributeValues as Record<string, unknown>)) {
        throw Object.assign(new Error("ConditionalCheckFailed"), { name: "ConditionalCheckFailedException" });
      }
      const next = { ...key, ...applyUpdate(existing, inp.UpdateExpression as string, inp.ExpressionAttributeNames as Record<string, string>, inp.ExpressionAttributeValues as Record<string, unknown>) };
      store.set(keyOf(key), structuredClone(next));
      return { Attributes: structuredClone(next) };
    }

    if (name === "TransactWriteCommand") {
      const txItems = inp.TransactItems as Array<{
        ConditionCheck?: { Key: { PK: string; SK: string }; ConditionExpression?: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown> };
        Put?: { Item: { PK: string; SK: string }; ConditionExpression?: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown> };
        Update?: { Key: { PK: string; SK: string }; UpdateExpression: string; ConditionExpression?: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown> };
      }>;

      const reasons: Array<{ Code: string }> = [];
      const staged = new Map<string, Record<string, unknown>>();
      let failed = false;

      for (const entry of txItems) {
        if (entry.ConditionCheck) {
          const existing = store.get(keyOf(entry.ConditionCheck.Key));
          const ok = evalExpr(existing, entry.ConditionCheck.ConditionExpression, entry.ConditionCheck.ExpressionAttributeNames, entry.ConditionCheck.ExpressionAttributeValues);
          reasons.push({ Code: ok ? "None" : "ConditionalCheckFailed" });
          if (!ok) failed = true;
        } else if (entry.Put) {
          const k = keyOf(entry.Put.Item);
          const existing = store.get(k);
          const ok = evalExpr(existing, entry.Put.ConditionExpression, entry.Put.ExpressionAttributeNames, entry.Put.ExpressionAttributeValues);
          reasons.push({ Code: ok ? "None" : "ConditionalCheckFailed" });
          if (!ok) failed = true;
          else staged.set(k, structuredClone(entry.Put.Item));
        } else if (entry.Update) {
          const k = keyOf(entry.Update.Key);
          const existing = store.get(k);
          const ok = evalExpr(existing, entry.Update.ConditionExpression, entry.Update.ExpressionAttributeNames, entry.Update.ExpressionAttributeValues);
          reasons.push({ Code: ok ? "None" : "ConditionalCheckFailed" });
          if (!ok) failed = true;
          else {
            const next = { ...entry.Update.Key, ...applyUpdate(existing, entry.Update.UpdateExpression, entry.Update.ExpressionAttributeNames, entry.Update.ExpressionAttributeValues) };
            staged.set(k, structuredClone(next));
          }
        }
      }

      if (failed) {
        throw Object.assign(new Error("TransactionCanceled"), {
          name: "TransactionCanceledException",
          CancellationReasons: reasons,
        });
      }
      // Atomic commit
      for (const [k, v] of staged.entries()) store.set(k, v);
      return {};
    }

    throw new Error(`Unsupported command in simulator: ${name}`);
  });
}

function seedScenario() {
  store.clear();
  store.set("COLLECTION_POINT#cp-1::METADATA", { PK: "COLLECTION_POINT#cp-1", SK: "METADATA", entityType: "COLLECTION_POINT", id: "cp-1", orgId: "org-north" });
  store.set("SHELTER#sh-1::METADATA", { PK: "SHELTER#sh-1", SK: "METADATA", entityType: "SHELTER", id: "sh-1", orgId: "org-north" });
  store.set("COLLECTION_POINT#cp-1::INVENTORY#blankets", { PK: "COLLECTION_POINT#cp-1", SK: "INVENTORY#blankets", entityType: "INVENTORY", collectionPointId: "cp-1", itemType: "blankets", orgId: "org-north", totalReceived: 20, available: 20, reserved: 0, delivered: 0, writtenOff: 0 });
  store.set("COLLECTION_POINT#cp-1::INVENTORY#jackets", { PK: "COLLECTION_POINT#cp-1", SK: "INVENTORY#jackets", entityType: "INVENTORY", collectionPointId: "cp-1", itemType: "jackets", orgId: "org-north", totalReceived: 3, available: 3, reserved: 0, delivered: 0, writtenOff: 0 });
  store.set("REQUEST#req-1::METADATA", { PK: "REQUEST#req-1", SK: "METADATA", entityType: "REQUEST", id: "req-1", orgId: "org-north", shelterId: "sh-1" });
  store.set("REQUEST#req-1::ITEM#blankets", { PK: "REQUEST#req-1", SK: "ITEM#blankets", entityType: "REQUEST_ITEM", requestId: "req-1", orgId: "org-north", itemType: "blankets", requested: 20, reserved: 0, fulfilled: 0, outstanding: 20 });
  store.set("REQUEST#req-1::ITEM#jackets", { PK: "REQUEST#req-1", SK: "ITEM#jackets", entityType: "REQUEST_ITEM", requestId: "req-1", orgId: "org-north", itemType: "jackets", requested: 10, reserved: 0, fulfilled: 0, outstanding: 10 });
}

describe("Inventory concurrency & transaction safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.REQUIRE_ORGANIZATION_MEMBERSHIP;
    delete process.env.ORG_TABLE_MAP;
    seedScenario();
    installInMemoryDynamo();
  });

  it("rejects negative, zero, fractional, empty, and duplicate claim/inventory quantities before touching DynamoDB", async () => {
    await expect(addInventoryStock({ collectionPointId: "cp-1", itemType: "blankets", quantityDelta: -5 })).rejects.toThrow(/INVALID_INPUT/);
    await expect(addInventoryStock({ collectionPointId: "cp-1", itemType: "blankets", quantityDelta: 0 })).rejects.toThrow(/INVALID_INPUT/);
    await expect(writeOffInventoryStock({ collectionPointId: "cp-1", itemType: "blankets", quantity: -2, reason: "bad" })).rejects.toThrow(/INVALID_INPUT/);
    await expect(
      createAtomicClaim({ collectionPointId: "cp-1", shelterId: "sh-1", requestId: "req-1", volunteerLabel: "v", idempotencyKey: "valid-key-1", lines: [{ itemType: "blankets", quantity: -5 }] })
    ).rejects.toThrow(/INVALID_INPUT/);
    await expect(
      createAtomicClaim({ collectionPointId: "cp-1", shelterId: "sh-1", requestId: "req-1", volunteerLabel: "v", idempotencyKey: "valid-key-2", lines: [{ itemType: "blankets", quantity: 1.5 }] })
    ).rejects.toThrow(/INVALID_INPUT/);
    await expect(
      createAtomicClaim({ collectionPointId: "cp-1", shelterId: "sh-1", requestId: "req-1", volunteerLabel: "v", idempotencyKey: "valid-key-3", lines: [] })
    ).rejects.toThrow(/INVALID_INPUT/);
    await expect(
      createAtomicClaim({ collectionPointId: "cp-1", shelterId: "sh-1", requestId: "req-1", volunteerLabel: "v", idempotencyKey: "valid-key-4", lines: [{ itemType: "blankets", quantity: 2 }, { itemType: "blankets", quantity: 3 }] })
    ).rejects.toThrow(/INVALID_INPUT/);
    await expect(
      createAtomicClaim({ collectionPointId: "cp-1", shelterId: "sh-1", requestId: "req-1", volunteerLabel: "v", idempotencyKey: "short", lines: [{ itemType: "blankets", quantity: 1 }] })
    ).rejects.toThrow(/INVALID_INPUT/);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("rolls back multi-item claims atomically when one item has insufficient stock", async () => {
    const before = structuredClone(Array.from(store.entries()));

    await expect(
      createAtomicClaim({
        ownerSub: "vol-1",
        orgId: "org-north",
        collectionPointId: "cp-1",
        shelterId: "sh-1",
        requestId: "req-1",
        volunteerLabel: "Vol 1",
        idempotencyKey: "idem-multifail-1",
        lines: [
          { itemType: "blankets", quantity: 10 },
          { itemType: "jackets", quantity: 5 }, // only 3 available
        ],
      })
    ).rejects.toThrow(/CONFLICT:/);

    // Every single inventory, request, claim, and idempotency record is unchanged
    expect(Array.from(store.entries())).toEqual(before);
  });

  it("allows only one of two simultaneous competing volunteers to claim scarce stock", async () => {
    const [a, b] = await Promise.allSettled([
      createAtomicClaim({
        ownerSub: "vol-a",
        orgId: "org-north",
        collectionPointId: "cp-1",
        shelterId: "sh-1",
        requestId: "req-1",
        volunteerLabel: "Vol A",
        idempotencyKey: "idem-compete-aaaa",
        lines: [{ itemType: "blankets", quantity: 15 }],
      }),
      createAtomicClaim({
        ownerSub: "vol-b",
        orgId: "org-north",
        collectionPointId: "cp-1",
        shelterId: "sh-1",
        requestId: "req-1",
        volunteerLabel: "Vol B",
        idempotencyKey: "idem-compete-bbbb",
        lines: [{ itemType: "blankets", quantity: 15 }],
      }),
    ]);

    const wins = [a, b].filter((r) => r.status === "fulfilled");
    const losses = [a, b].filter((r) => r.status === "rejected");
    expect(wins).toHaveLength(1);
    expect(losses).toHaveLength(1);

    const inv = store.get("COLLECTION_POINT#cp-1::INVENTORY#blankets") as unknown as InventoryRecord;
    const reqLine = store.get("REQUEST#req-1::ITEM#blankets") as unknown as RequestItemLine;
    expect(inv.available).toBe(5);
    expect(inv.reserved).toBe(15);
    expect(reqLine.reserved).toBe(15);
    assertInventoryInvariant(inv);
    assertRequestLineInvariant(reqLine);
  });

  it("handles duplicate reservations idempotently and rejects payload tampering with the same key", async () => {
    const payload = {
      ownerSub: "vol-a",
      orgId: "org-north",
      collectionPointId: "cp-1",
      shelterId: "sh-1",
      requestId: "req-1",
      volunteerLabel: "Vol A",
      idempotencyKey: "idem-duplicate-1",
      lines: [{ itemType: "blankets" as const, quantity: 6 }],
    };

    const [r1, r2] = await Promise.all([createAtomicClaim(payload), createAtomicClaim(payload)]);
    expect(r1.claim.id).toBe(r2.claim.id);
    expect([r1.idempotentReplay, r2.idempotentReplay].sort()).toEqual([false, true]);

    const inv = store.get("COLLECTION_POINT#cp-1::INVENTORY#blankets") as unknown as InventoryRecord;
    expect(inv.available).toBe(14);
    expect(inv.reserved).toBe(6);

    await expect(
      createAtomicClaim({ ...payload, lines: [{ itemType: "blankets", quantity: 9 }] })
    ).rejects.toThrow(/CONFLICT: Idempotency key/);
  });

  it("preserves claim ownership and delivery state-transition rules", async () => {
    const { claim } = await createAtomicClaim({
      ownerSub: "vol-a",
      orgId: "org-north",
      collectionPointId: "cp-1",
      shelterId: "sh-1",
      requestId: "req-1",
      volunteerLabel: "Vol A",
      idempotencyKey: "idem-transitions-1",
      lines: [{ itemType: "blankets", quantity: 4 }],
    });

    // Wrong owner blocked
    await expect(
      transitionClaimStatus({ claimId: claim.id, targetStatus: "PICKED_UP", actor: "vol-b", ownerSub: "vol-b", orgId: "org-north" })
    ).rejects.toThrow(/FORBIDDEN/);

    // Skipping CLAIMED -> DELIVERED blocked
    await expect(
      transitionClaimStatus({ claimId: claim.id, targetStatus: "DELIVERED", actor: "vol-a", ownerSub: "vol-a", orgId: "org-north" })
    ).rejects.toThrow(/CONFLICT: Cannot transition/);

    await transitionClaimStatus({ claimId: claim.id, targetStatus: "PICKED_UP", actor: "vol-a", ownerSub: "vol-a", orgId: "org-north" });

    // Cannot cancel after PICKED_UP
    await expect(
      transitionClaimStatus({ claimId: claim.id, targetStatus: "CANCELLED", actor: "coord", orgId: "org-north" })
    ).rejects.toThrow(/CONFLICT: Cannot transition/);

    await transitionClaimStatus({ claimId: claim.id, targetStatus: "DELIVERED", actor: "vol-a", ownerSub: "vol-a", orgId: "org-north" });

    // Double delivery blocked
    await expect(
      transitionClaimStatus({ claimId: claim.id, targetStatus: "DELIVERED", actor: "vol-a", ownerSub: "vol-a", orgId: "org-north" })
    ).rejects.toThrow(/CONFLICT: Cannot transition/);

    const inv = store.get("COLLECTION_POINT#cp-1::INVENTORY#blankets") as unknown as InventoryRecord;
    expect(inv.available).toBe(16);
    expect(inv.reserved).toBe(0);
    expect(inv.delivered).toBe(4);
    assertInventoryInvariant(inv);
  });

  it("deduplicates concurrent partial receipts and ignores line order in receipt & reconciliation hashes", async () => {
    const { claim } = await createAtomicClaim({
      ownerSub: "vol-a",
      orgId: "org-north",
      collectionPointId: "cp-1",
      shelterId: "sh-1",
      requestId: "req-1",
      volunteerLabel: "Vol A",
      idempotencyKey: "idem-receipt-race",
      lines: [
        { itemType: "blankets", quantity: 6 },
        { itemType: "jackets", quantity: 2 },
      ],
    });
    await transitionClaimStatus({ claimId: claim.id, targetStatus: "PICKED_UP", actor: "vol-a", ownerSub: "vol-a", orgId: "org-north" });

    // Simultaneous duplicate partial receipt with reordered lines
    const [p1, p2] = await Promise.all([
      recordPartialReceipt({
        claimId: claim.id,
        operationId: "rcpt-op-12345",
        actor: "coord",
        orgId: "org-north",
        lines: [{ itemType: "blankets", quantity: 4 }, { itemType: "jackets", quantity: 1 }],
      }),
      recordPartialReceipt({
        claimId: claim.id,
        operationId: "rcpt-op-12345",
        actor: "coord",
        orgId: "org-north",
        lines: [{ itemType: "jackets", quantity: 1 }, { itemType: "blankets", quantity: 4 }],
      }),
    ]);

    expect([p1.replay, p2.replay].sort()).toEqual([false, true]);
    const blanketsAfterReceipt = store.get("COLLECTION_POINT#cp-1::INVENTORY#blankets") as unknown as InventoryRecord;
    expect(blanketsAfterReceipt.delivered).toBe(4);
    expect(blanketsAfterReceipt.reserved).toBe(2);

    // Reconciliation retry with reordered lines replays idempotently
    const rec1 = await reconcileClaim({
      claimId: claim.id,
      operationId: "recon-op-12345",
      actor: "coord",
      orgId: "org-north",
      lines: [{ itemType: "blankets", returned: 1, lost: 1 }, { itemType: "jackets", returned: 1, lost: 0 }],
    });
    const rec2 = await reconcileClaim({
      claimId: claim.id,
      operationId: "recon-op-12345",
      actor: "coord",
      orgId: "org-north",
      lines: [{ itemType: "jackets", returned: 1, lost: 0 }, { itemType: "blankets", returned: 1, lost: 1 }],
    });
    expect(rec1.replay).toBe(false);
    expect(rec2.replay).toBe(true);

    const blanketsFinal = store.get("COLLECTION_POINT#cp-1::INVENTORY#blankets") as unknown as InventoryRecord;
    expect(blanketsFinal.available).toBe(15);
    expect(blanketsFinal.reserved).toBe(0);
    expect(blanketsFinal.delivered).toBe(4);
    expect(blanketsFinal.writtenOff).toBe(1);
    assertInventoryInvariant(blanketsFinal);
  });
});
