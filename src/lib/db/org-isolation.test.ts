import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
}));

vi.mock("./client", () => ({
  getDynamoDocClient: () => ({ send: mocks.send }),
  getTableName: () => "auth-table",
}));
vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return { ...actual, enforceRateLimit: vi.fn().mockResolvedValue(null) };
});

import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  createSessionToken,
} from "@/lib/auth/session";
import { POST as postReceipt } from "@/app/api/claims/[id]/receipt/route";
import { POST as postReconcile } from "@/app/api/claims/[id]/reconcile/route";
import { GET as getCsvExport } from "@/app/api/export/csv/route";
import { recordPartialReceipt } from "./partial-receipts";
import { reconcileClaim } from "./reconcile";
import { loadClaimsForRequest } from "./request-data";
import {
  addInventoryStock,
  createAtomicClaim,
  createShelterRequest,
  listLiveDashboardData,
  proposeRequestItemChange,
  reconfirmShelterRequest,
  resolveExistingIdempotentClaim,
  transitionClaimStatus,
  withdrawPendingNeedChange,
  writeOffInventoryStock,
} from "./repository";
import { isStrictOrgMode, matchesExpectedOrg } from "./tenant-scope";

function sentCommandNames(): string[] {
  return mocks.send.mock.calls.map(([cmd]) => cmd?.constructor?.name ?? "Unknown");
}

function assertNoWriteCommands(): void {
  const writes = sentCommandNames().filter((name) =>
    ["PutCommand", "UpdateCommand", "DeleteCommand", "TransactWriteCommand", "BatchWriteCommand"].includes(name)
  );
  expect(writes).toEqual([]);
}

describe("Organisation-level data isolation (strict multi-org mode)", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.REQUIRE_ORGANIZATION_MEMBERSHIP = "true";
    process.env.DYNAMODB_TABLE_NAME = "auth-table";
    process.env.ORG_TABLE_MAP = JSON.stringify({
      "org-north": "table-north",
      "org-south": "table-south",
    });
    process.env.SESSION_SECRET = "test-session-secret-minimum-24-chars";
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("enables strict mode and rejects unscoped records", async () => {
    expect(isStrictOrgMode()).toBe(true);
    expect(matchesExpectedOrg(undefined, "org-north")).toBe(false);
    expect(matchesExpectedOrg("", "org-north")).toBe(false);
    expect(matchesExpectedOrg("org-south", "org-north")).toBe(false);
    expect(matchesExpectedOrg("org-north", "org-north")).toBe(true);

    // listLiveDashboardData without scope is forbidden in strict mode
    await expect(listLiveDashboardData("table-north")).rejects.toThrow(/FORBIDDEN/);
    assertNoWriteCommands();
  });

  it("excludes unscoped and cross-org records from listLiveDashboardData", async () => {
    mocks.send.mockResolvedValueOnce({
      Items: [
        { entityType: "COLLECTION_POINT", id: "cp-north", orgId: "org-north", name: "North", areaLabel: "N", createdAt: "2026-01-01T00:00:00Z" },
        { entityType: "COLLECTION_POINT", id: "cp-unscoped", name: "Legacy", areaLabel: "?", createdAt: "2026-01-01T00:00:00Z" },
        { entityType: "COLLECTION_POINT", id: "cp-south", orgId: "org-south", name: "South", areaLabel: "S", createdAt: "2026-01-01T00:00:00Z" },
        { entityType: "INVENTORY", collectionPointId: "cp-north", orgId: "org-north", itemType: "blankets", totalReceived: 10, available: 10, reserved: 0, delivered: 0, updatedAt: "2026-01-01T00:00:00Z" },
        { entityType: "INVENTORY", collectionPointId: "cp-north", orgId: "org-south", itemType: "jackets", totalReceived: 5, available: 5, reserved: 0, delivered: 0, updatedAt: "2026-01-01T00:00:00Z" },
        { entityType: "INVENTORY", collectionPointId: "cp-unscoped", itemType: "blankets", totalReceived: 99, available: 99, reserved: 0, delivered: 0, updatedAt: "2026-01-01T00:00:00Z" },
        { entityType: "SHELTER", id: "sh-north", orgId: "org-north", name: "North Shelter", areaLabel: "N", createdAt: "2026-01-01T00:00:00Z" },
        { entityType: "SHELTER", id: "sh-unscoped", name: "Unscoped Shelter", areaLabel: "?", createdAt: "2026-01-01T00:00:00Z" },
        { entityType: "REQUEST", id: "req-north", orgId: "org-north", shelterId: "sh-north", priority: "urgent", neededBy: "2026-12-20T00:00:00Z", timezone: "UTC", lastConfirmedAt: "2026-12-19T00:00:00Z", lastConfirmedBy: "c", createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T00:00:00Z" },
        { entityType: "REQUEST", id: "req-unscoped", shelterId: "sh-unscoped", priority: "urgent", neededBy: "2026-12-20T00:00:00Z", timezone: "UTC", lastConfirmedAt: "2026-12-19T00:00:00Z", lastConfirmedBy: "c", createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T00:00:00Z" },
        { entityType: "REQUEST_ITEM", requestId: "req-north", itemType: "blankets", requested: 5, reserved: 0, fulfilled: 0 },
        { entityType: "REQUEST_ITEM", requestId: "req-unscoped", itemType: "blankets", requested: 99, reserved: 0, fulfilled: 0 },
        { entityType: "CLAIM", id: "c-north", orgId: "org-north", collectionPointId: "cp-north", shelterId: "sh-north", requestId: "req-north", volunteerLabel: "v", ownerSub: "u1", status: "CLAIMED", lines: [{ itemType: "blankets", quantity: 1 }], idempotencyKey: "k1", statusHistory: [], createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T00:00:00Z" },
        { entityType: "CLAIM", id: "c-unscoped", collectionPointId: "cp-north", shelterId: "sh-north", requestId: "req-north", volunteerLabel: "v", ownerSub: "u1", status: "CLAIMED", lines: [{ itemType: "blankets", quantity: 1 }], idempotencyKey: "k2", statusHistory: [], createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T00:00:00Z" },
      ],
    });

    const data = await listLiveDashboardData("table-north", {
      orgId: "org-north",
      role: "coordinator",
      userId: "coord-1",
    });

    expect(data.collectionPoints.map((c) => c.id)).toEqual(["cp-north"]);
    expect(data.inventory.map((i) => `${i.collectionPointId}:${i.itemType}`)).toEqual(["cp-north:blankets"]);
    expect(data.shelters.map((s) => s.id)).toEqual(["sh-north"]);
    expect(data.requests.map((r) => r.id)).toEqual(["req-north"]);
    expect(data.claims.map((c) => c.id)).toEqual(["c-north"]);
    assertNoWriteCommands();
  });

  it("rejects cross-org and unscoped mutations without writing to DynamoDB", async () => {
    // 1. addInventoryStock on unscoped CP -> FORBIDDEN, no write
    mocks.send.mockResolvedValueOnce({ Item: { PK: "COLLECTION_POINT#cp-1" } });
    await expect(
      addInventoryStock({ collectionPointId: "cp-1", itemType: "blankets", quantityDelta: 5, orgId: "org-north" }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 2. writeOffInventoryStock on cross-org CP -> FORBIDDEN, no write
    mocks.send.mockResolvedValueOnce({ Item: { PK: "COLLECTION_POINT#cp-1", orgId: "org-south" } });
    await expect(
      writeOffInventoryStock({ collectionPointId: "cp-1", itemType: "blankets", quantity: 1, reason: "test", orgId: "org-north" }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 3. createShelterRequest on cross-org shelter -> FORBIDDEN, no write
    mocks.send.mockResolvedValueOnce({ Item: { PK: "SHELTER#sh-1", orgId: "org-south" } });
    await expect(
      createShelterRequest({ shelterId: "sh-1", priority: "urgent", neededBy: "2026-12-21T00:00:00Z", timezone: "UTC", items: [{ itemType: "blankets", requested: 2 }], orgId: "org-north" }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 4. reconfirmShelterRequest on unscoped request -> FORBIDDEN, no write
    mocks.send.mockResolvedValueOnce({ Item: { PK: "REQUEST#req-1" } });
    await expect(
      reconfirmShelterRequest({ requestId: "req-1", orgId: "org-north" }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 5. createAtomicClaim with cross-org SHELTER (even when request & cp match org!) -> FORBIDDEN, no write
    mocks.send
      .mockResolvedValueOnce({ Item: { PK: "REQUEST#req-1", orgId: "org-north", shelterId: "sh-south" } })
      .mockResolvedValueOnce({ Item: { PK: "COLLECTION_POINT#cp-1", orgId: "org-north" } })
      .mockResolvedValueOnce({ Item: { PK: "SHELTER#sh-south", orgId: "org-south" } });
    await expect(
      createAtomicClaim({
        ownerSub: "u1",
        orgId: "org-north",
        collectionPointId: "cp-1",
        shelterId: "sh-south",
        requestId: "req-1",
        volunteerLabel: "vol@demo.local",
        idempotencyKey: "idem-cross-shelter-1",
        lines: [{ itemType: "blankets", quantity: 1 }],
      }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 6. transitionClaimStatus on cross-org claim -> FORBIDDEN, no write
    mocks.send.mockResolvedValueOnce({
      Item: { id: "c1", orgId: "org-south", status: "CLAIMED", lines: [{ itemType: "blankets", quantity: 1 }], statusHistory: [] },
    });
    await expect(
      transitionClaimStatus({ claimId: "c1", targetStatus: "PICKED_UP", actor: "a", orgId: "org-north" }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 7. proposeRequestItemChange on cross-org request -> FORBIDDEN, no scan, no write
    mocks.send
      .mockResolvedValueOnce({ Item: { id: "req-1", orgId: "org-south", updatedAt: "2026-01-01T00:00:00Z" } })
      .mockResolvedValueOnce({ Item: { itemType: "blankets", requested: 5, reserved: 0, fulfilled: 0 } });
    await expect(
      proposeRequestItemChange({ requestId: "req-1", itemType: "blankets", proposedRequested: 2, actor: "a", orgId: "org-north" }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 8. withdrawPendingNeedChange on unscoped request -> FORBIDDEN, no write
    mocks.send.mockResolvedValueOnce({
      Item: { id: "req-1", updatedAt: "2026-01-01T00:00:00Z", pendingNeedChanges: { blankets: { itemType: "blankets", proposedRequested: 1, committedQuantity: 2, hasPickedUpClaim: false, reason: "x", requestedAt: "2026-01-01T00:00:00Z", requestedBy: "a" } } },
    });
    await expect(
      withdrawPendingNeedChange({ requestId: "req-1", itemType: "blankets", actor: "a", orgId: "org-north" }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 9. recordPartialReceipt on cross-org claim -> FORBIDDEN, no write
    mocks.send
      .mockResolvedValueOnce({}) // no prior op
      .mockResolvedValueOnce({ Item: { id: "c1", orgId: "org-south", status: "PICKED_UP", lines: [{ itemType: "blankets", quantity: 2 }] } });
    await expect(
      recordPartialReceipt({ claimId: "c1", operationId: "op-receipt-12345", actor: "u1", orgId: "org-north", lines: [{ itemType: "blankets", quantity: 1 }] }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 10. reconcileClaim on unscoped claim -> FORBIDDEN, no write
    mocks.send
      .mockResolvedValueOnce({}) // no prior op
      .mockResolvedValueOnce({ Item: { id: "c1", status: "PICKED_UP", lines: [{ itemType: "blankets", quantity: 2 }] } });
    await expect(
      reconcileClaim({ claimId: "c1", operationId: "op-reconcile-12345", actor: "u1", orgId: "org-north", lines: [{ itemType: "blankets", returned: 2, lost: 0 }] }, "table-north")
    ).rejects.toThrow(/FORBIDDEN/);

    // 11. resolveExistingIdempotentClaim blocks cross-org replay -> FORBIDDEN, no write
    mocks.send
      .mockResolvedValueOnce({ Item: { payloadHash: "hash", claimId: "c1", orgId: "org-south" } });
    await expect(
      resolveExistingIdempotentClaim(
        { send: mocks.send },
        "table-north",
        "key-12345",
        "hash",
        [],
        undefined,
        "org-north"
      )
    ).rejects.toThrow(/FORBIDDEN/);

    assertNoWriteCommands();
  });

  it("includes atomic orgId ConditionChecks inside createAtomicClaim TransactWriteCommand", async () => {
    mocks.send
      .mockResolvedValueOnce({ Item: { PK: "REQUEST#req-1", orgId: "org-north", shelterId: "sh-1" } })
      .mockResolvedValueOnce({ Item: { PK: "COLLECTION_POINT#cp-1", orgId: "org-north" } })
      .mockResolvedValueOnce({ Item: { PK: "SHELTER#sh-1", orgId: "org-north" } })
      .mockResolvedValueOnce({}) // fast idempotency check miss
      .mockResolvedValueOnce({}); // TransactWriteCommand succeeds

    const result = await createAtomicClaim({
      ownerSub: "u1",
      orgId: "org-north",
      collectionPointId: "cp-1",
      shelterId: "sh-1",
      requestId: "req-1",
      volunteerLabel: "vol@demo.local",
      idempotencyKey: "idem-valid-12345",
      lines: [{ itemType: "blankets", quantity: 2 }],
    }, "table-north");

    expect(result.claim.orgId).toBe("org-north");
    const txCall = mocks.send.mock.calls.find(([cmd]) => cmd?.constructor?.name === "TransactWriteCommand")?.[0];
    expect(txCall).toBeDefined();
    const items = txCall.input.TransactItems as Array<{ ConditionCheck?: { Key: { PK: string }; ConditionExpression: string } }>;
    const checks = items.filter((i) => i.ConditionCheck).map((i) => i.ConditionCheck!);
    expect(checks.some((c) => c.Key.PK === "REQUEST#req-1" && c.ConditionExpression.includes("orgId = :expectedOrgId"))).toBe(true);
    expect(checks.some((c) => c.Key.PK === "COLLECTION_POINT#cp-1" && c.ConditionExpression.includes("orgId = :expectedOrgId"))).toBe(true);
    expect(checks.some((c) => c.Key.PK === "SHELTER#sh-1" && c.ConditionExpression.includes("orgId = :expectedOrgId"))).toBe(true);
  });

  it("filters unscoped claims in loadClaimsForRequest in strict mode", async () => {
    mocks.send.mockResolvedValueOnce({
      Items: [
        { id: "c-north", orgId: "org-north", entityType: "CLAIM", requestId: "req-1" },
        { id: "c-south", orgId: "org-south", entityType: "CLAIM", requestId: "req-1" },
        { id: "c-unscoped", entityType: "CLAIM", requestId: "req-1" },
      ],
    });
    const claims = await loadClaimsForRequest("table-north", "req-1", "org-north");
    expect(claims.map((c) => c.id)).toEqual(["c-north"]);
  });

  it("binds receipt, reconcile, and CSV export routes to verified session orgId and rejects unauthenticated callers", async () => {
    // Unauthenticated export -> 401, no DB call
    expect((await getCsvExport(new Request("http://localhost/api/export/csv"))).status).toBe(401);
    expect(mocks.send).not.toHaveBeenCalled();

    // Coordinator from org-north sends forged orgId="org-south" to receipt route on org-south claim
    const token = await createSessionToken({
      userId: "coord-north",
      email: "coord@north.local",
      role: "coordinator",
      orgId: "org-north",
      sid: "sid-north",
    });
    const csrf = "csrf-org-test";
    const nowSec = Math.floor(Date.now() / 1000);

    // Receipt route: active membership check + session check + op miss + cross-org claim -> 403
    mocks.send
      .mockResolvedValueOnce({ Items: [{ subject: "coord-north", organizationId: "org-north", role: "coordinator", active: true, SK: "ORG#org-north" }] })
      .mockResolvedValueOnce({ Item: { PK: "SESSION#sid-north", userId: "coord-north", orgId: "org-north", expiresAt: nowSec + 60 } })
      .mockResolvedValueOnce({}) // receipt op miss
      .mockResolvedValueOnce({ Item: { id: "c-south", orgId: "org-south", status: "PICKED_UP", lines: [{ itemType: "blankets", quantity: 2 }] } });

    const receiptRes = await postReceipt(
      new Request("http://localhost/api/claims/c-south/receipt", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`,
          "x-csrf-token": csrf,
        },
        body: JSON.stringify({
          orgId: "org-south", // forged!
          operationId: "op-receipt-forged",
          lines: [{ itemType: "blankets", quantity: 1 }],
        }),
      }),
      { params: Promise.resolve({ id: "c-south" }) }
    );
    expect(receiptRes.status).toBe(403);

    // Reconcile route: same forged orgId -> 403
    mocks.send
      .mockResolvedValueOnce({ Items: [{ subject: "coord-north", organizationId: "org-north", role: "coordinator", active: true, SK: "ORG#org-north" }] })
      .mockResolvedValueOnce({ Item: { PK: "SESSION#sid-north", userId: "coord-north", orgId: "org-north", expiresAt: nowSec + 60 } })
      .mockResolvedValueOnce({}) // reconcile op miss
      .mockResolvedValueOnce({ Item: { id: "c-south", orgId: "org-south", status: "PICKED_UP", lines: [{ itemType: "blankets", quantity: 2 }] } });

    const reconcileRes = await postReconcile(
      new Request("http://localhost/api/claims/c-south/reconcile", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`,
          "x-csrf-token": csrf,
        },
        body: JSON.stringify({
          orgId: "org-south", // forged!
          operationId: "op-reconcile-forged",
          lines: [{ itemType: "blankets", returned: 2, lost: 0 }],
        }),
      }),
      { params: Promise.resolve({ id: "c-south" }) }
    );
    expect(reconcileRes.status).toBe(403);

    assertNoWriteCommands();
  });
});
