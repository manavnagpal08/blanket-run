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
  GSI1_INDEX_NAME,
  decodePageCursor,
  encodePageCursor,
  parsePaginationLimit,
  queryCollectionPointInventoryPage,
  queryOrgCollectionPointsPage,
  queryOrgSheltersPage,
} from "./query-helpers";
import {
  addInventoryStock,
  createAtomicClaim,
  createShelterRequest,
  listLiveDashboardData,
  proposeRequestItemChange,
} from "./repository";

describe("DynamoDB query efficiency, pagination, and org scoping", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    mocks.send.mockReset();
    process.env.REQUIRE_ORGANIZATION_MEMBERSHIP = "true";
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("queries collection points and shelters via existing GSI1 with org-bound pagination cursors", async () => {
    mocks.send
      .mockResolvedValueOnce({
        Items: [
          { id: "cp-1", orgId: "org-north", name: "Hall A", areaLabel: "N", createdAt: "2026-01-01T00:00:00Z" },
          { id: "cp-leak", orgId: "org-south", name: "Hall B", areaLabel: "S", createdAt: "2026-01-01T00:00:00Z" },
        ],
        LastEvaluatedKey: { GSI1PK: "ORG#org-north", GSI1SK: "COLLECTION_POINT#cp-1" },
      })
      .mockResolvedValueOnce({
        Items: [
          { id: "sh-1", orgId: "org-north", name: "Shelter A", areaLabel: "N", createdAt: "2026-01-01T00:00:00Z" },
        ],
      });

    const cpPage = await queryOrgCollectionPointsPage("tenant-north", "org-north", { limit: 10 });
    expect(cpPage.items.map((c) => c.id)).toEqual(["cp-1"]);
    expect(cpPage.nextCursor).toBeTruthy();

    const cpInput = mocks.send.mock.calls[0][0].input;
    expect(cpInput.IndexName).toBe(GSI1_INDEX_NAME);
    expect(cpInput.KeyConditionExpression).toBe("GSI1PK = :pk AND begins_with(GSI1SK, :prefix)");
    expect(cpInput.ExpressionAttributeValues).toEqual({
      ":pk": "ORG#org-north",
      ":prefix": "COLLECTION_POINT#",
    });
    expect(cpInput.ProjectionExpression).toContain("#name");
    expect(cpInput.Limit).toBe(10);

    // Cross-org cursor replay must be rejected
    expect(() => decodePageCursor(cpPage.nextCursor, "org-south")).toThrow(/FORBIDDEN/);
    expect(() => decodePageCursor("not-valid-base64!!!", "org-north")).toThrow(/INVALID_INPUT/);
    expect(() => parsePaginationLimit("0")).toThrow(/INVALID_INPUT/);
    expect(() => parsePaginationLimit("500")).toThrow(/INVALID_INPUT/);

    const shPage = await queryOrgSheltersPage("tenant-north", "org-north", {
      limit: 5,
      cursor: encodePageCursor({ GSI1PK: "ORG#org-north", GSI1SK: "SHELTER#sh-0" }, "org-north"),
    });
    expect(shPage.items.map((s) => s.id)).toEqual(["sh-1"]);
    expect(shPage.nextCursor).toBeNull();
    const shInput = mocks.send.mock.calls[1][0].input;
    expect(shInput.IndexName).toBe(GSI1_INDEX_NAME);
    expect(shInput.ExpressionAttributeValues[":prefix"]).toBe("SHELTER#");
    expect(shInput.ExclusiveStartKey).toEqual({
      GSI1PK: "ORG#org-north",
      GSI1SK: "SHELTER#sh-0",
    });
  });

  it("queries inventory by collection point partition with org scoping and projection", async () => {
    mocks.send.mockResolvedValueOnce({
      Items: [
        {
          collectionPointId: "cp-1",
          orgId: "org-north",
          itemType: "blankets",
          totalReceived: 20,
          writtenOff: 2,
          available: 12,
          reserved: 4,
          delivered: 2,
          updatedAt: "2026-12-01T00:00:00Z",
        },
        {
          collectionPointId: "cp-1",
          orgId: "org-south",
          itemType: "jackets",
          totalReceived: 5,
          available: 5,
          reserved: 0,
          delivered: 0,
          updatedAt: "2026-12-01T00:00:00Z",
        },
      ],
    });

    const page = await queryCollectionPointInventoryPage({
      tableName: "tenant-north",
      collectionPointId: "cp-1",
      orgId: "org-north",
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.itemType).toBe("blankets");
    const input = mocks.send.mock.calls[0][0].input;
    expect(input.KeyConditionExpression).toBe("PK = :pk AND begins_with(SK, :prefix)");
    expect(input.ExpressionAttributeValues).toEqual({
      ":pk": "COLLECTION_POINT#cp-1",
      ":prefix": "INVENTORY#",
    });
    expect(input.ProjectionExpression).toContain("available");
    expect(input.ConsistentRead).toBe(true);
  });

  it("applies server-side FilterExpression, minimal projections, and multi-page continuation in listLiveDashboardData", async () => {
    mocks.send
      .mockResolvedValueOnce({
        Items: [],
        LastEvaluatedKey: { PK: "p1", SK: "s1" },
      })
      .mockResolvedValueOnce({
        Items: [
          {
            entityType: "REQUEST",
            id: "req-1",
            orgId: "org-north",
            shelterId: "sh-1",
            priority: "urgent",
            neededBy: "2026-12-20T00:00:00Z",
            timezone: "UTC",
            lastConfirmedAt: "2026-12-19T00:00:00Z",
            lastConfirmedBy: "coord",
            createdAt: "2026-12-19T00:00:00Z",
            updatedAt: "2026-12-19T00:00:00Z",
          },
          {
            entityType: "REQUEST_ITEM",
            requestId: "req-1",
            orgId: "org-north",
            itemType: "blankets",
            requested: 10,
            reserved: 0,
            fulfilled: 0,
          },
          {
            entityType: "REQUEST_ITEM",
            requestId: "req-1",
            orgId: "org-south", // cross-org line must be ignored!
            itemType: "jackets",
            requested: 99,
            reserved: 0,
            fulfilled: 0,
          },
        ],
      });

    const data = await listLiveDashboardData(
      "tenant-north",
      { orgId: "org-north", role: "coordinator", userId: "coord-1" },
      { entityTypes: ["REQUEST", "REQUEST_ITEM"], includeAuditEvents: false, includeClaimHistory: false }
    );

    expect(mocks.send).toHaveBeenCalledTimes(2);
    const firstInput = mocks.send.mock.calls[0][0].input;
    expect(firstInput.FilterExpression).toContain("entityType IN (:et0, :et1)");
    expect(firstInput.FilterExpression).toContain("orgId = :scopeOrg");
    expect(firstInput.ProjectionExpression).not.toContain("auditTrail");
    expect(firstInput.ProjectionExpression).not.toContain("statusHistory");
    expect(mocks.send.mock.calls[1][0].input.ExclusiveStartKey).toEqual({ PK: "p1", SK: "s1" });

    expect(data.requests).toHaveLength(1);
    expect(data.requests[0]?.items).toEqual([
      { itemType: "blankets", requested: 10, reserved: 0, fulfilled: 0 },
    ]);
    expect(data.auditEvents).toEqual([]);
  });

  it("skips full-table claims scan in proposeRequestItemChange when proposedRequested >= committed", async () => {
    mocks.send
      .mockResolvedValueOnce({
        Item: {
          id: "req-1",
          orgId: "org-north",
          shelterId: "sh-1",
          priority: "urgent",
          neededBy: "2026-12-20T00:00:00Z",
          timezone: "UTC",
          lastConfirmedAt: "2026-12-19T00:00:00Z",
          lastConfirmedBy: "coord",
          createdAt: "2026-12-19T00:00:00Z",
          updatedAt: "2026-12-19T00:00:00Z",
        },
      })
      .mockResolvedValueOnce({
        Item: { itemType: "blankets", requested: 5, reserved: 2, fulfilled: 1 },
      })
      .mockResolvedValueOnce({}) // TransactWriteCommand
      .mockResolvedValueOnce({
        Items: [{ itemType: "blankets", requested: 10, reserved: 2, fulfilled: 1 }],
      }); // loadRequestItems QueryCommand

    const result = await proposeRequestItemChange(
      {
        requestId: "req-1",
        itemType: "blankets",
        proposedRequested: 10,
        actor: "coord@north.local",
        orgId: "org-north",
      },
      "tenant-north"
    );

    expect(result.applied).toBe(true);
    const commandNames = mocks.send.mock.calls.map(([cmd]) => cmd?.constructor?.name);
    expect(commandNames).not.toContain("ScanCommand");
    expect(commandNames).toEqual([
      "GetCommand",
      "GetCommand",
      "TransactWriteCommand",
      "QueryCommand",
    ]);
  });

  it("populates GSI1PK and GSI1SK on new inventory, request, request line, and claim writes", async () => {
    // 1. Inventory write
    mocks.send
      .mockResolvedValueOnce({ Item: { PK: "COLLECTION_POINT#cp-1", orgId: "org-north" } })
      .mockResolvedValueOnce({
        Attributes: {
          collectionPointId: "cp-1",
          itemType: "blankets",
          totalReceived: 5,
          available: 5,
          reserved: 0,
          delivered: 0,
          updatedAt: "2026-12-20T00:00:00Z",
        },
      });
    await addInventoryStock(
      { collectionPointId: "cp-1", itemType: "blankets", quantityDelta: 5, orgId: "org-north" },
      "tenant-north"
    );
    const invUpdate = mocks.send.mock.calls[1][0].input;
    expect(invUpdate.ExpressionAttributeValues[":gsi1pk"]).toBe("ORG#org-north");
    expect(invUpdate.ExpressionAttributeValues[":gsi1sk"]).toBe("INVENTORY#cp-1#blankets");

    // 2. Shelter request + item line write
    mocks.send.mockReset();
    mocks.send
      .mockResolvedValueOnce({ Item: { PK: "SHELTER#sh-1", orgId: "org-north" } })
      .mockResolvedValueOnce({});
    const req = await createShelterRequest(
      {
        shelterId: "sh-1",
        priority: "urgent",
        neededBy: "2026-12-21T00:00:00Z",
        timezone: "UTC",
        items: [{ itemType: "blankets", requested: 4 }],
        actor: "coord@north.local",
        orgId: "org-north",
      },
      "tenant-north"
    );
    const reqTxn = mocks.send.mock.calls[1][0].input.TransactItems;
    expect(reqTxn[1].Put.Item.GSI1PK).toBe("ORG#org-north");
    expect(reqTxn[1].Put.Item.GSI1SK).toBe(`REQUEST#${req.id}`);
    expect(reqTxn[2].Put.Item.GSI1PK).toBe("ORG#org-north");
    expect(reqTxn[2].Put.Item.GSI1SK).toBe(`REQUEST_ITEM#${req.id}#blankets`);

    // 3. Claim write
    mocks.send.mockReset();
    mocks.send
      .mockResolvedValueOnce({ Item: { PK: "REQUEST#r1", orgId: "org-north", shelterId: "sh-1" } })
      .mockResolvedValueOnce({ Item: { PK: "COLLECTION_POINT#cp-1", orgId: "org-north" } })
      .mockResolvedValueOnce({ Item: { PK: "SHELTER#sh-1", orgId: "org-north" } })
      .mockResolvedValueOnce({}) // idempotency miss
      .mockResolvedValueOnce({}); // TransactWriteCommand
    const { claim } = await createAtomicClaim(
      {
        ownerSub: "vol-1",
        orgId: "org-north",
        collectionPointId: "cp-1",
        shelterId: "sh-1",
        requestId: "r1",
        volunteerLabel: "vol@north.local",
        idempotencyKey: "idem-gsi1-check-1",
        lines: [{ itemType: "blankets", quantity: 2 }],
      },
      "tenant-north"
    );
    const claimTxn = mocks.send.mock.calls[4][0].input.TransactItems;
    expect(claimTxn[2].Put.Item.GSI1PK).toBe("ORG#org-north");
    expect(claimTxn[2].Put.Item.GSI1SK).toBe(`CLAIM#${claim.id}`);
  });
});
