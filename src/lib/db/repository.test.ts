import { DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { afterAll, describe, expect, it } from "vitest";
import { rankTonightsCoverage } from "@/lib/coverage";
import { getDynamoDocClient, getTableName } from "./client";
import {
  addInventoryStock,
  createCollectionPoint,
  createShelter,
  createShelterRequest,
  listLiveDashboardData,
  reconfirmShelterRequest,
} from "./repository";

describe("Phase 2 DynamoDB persistence (real AWS blanket-run table)", () => {
  const createdKeys: Array<{ PK: string; SK: string }> = [];
  const tableName = getTableName();

  afterAll(async () => {
    const doc = getDynamoDocClient();
    for (const key of createdKeys) {
      await doc.send(
        new DeleteCommand({
          TableName: tableName,
          Key: key,
        })
      );
    }
  });

  it("persists collection point, inventory, shelter, request, reconfirmation, and computes coverage", async () => {
    const cp = await createCollectionPoint(
      { name: "Test Hall Phase2", areaLabel: "North Test Area" },
      tableName
    );
    createdKeys.push({ PK: `COLLECTION_POINT#${cp.id}`, SK: "METADATA" });

    const invBlankets = await addInventoryStock(
      { collectionPointId: cp.id, itemType: "blankets", quantityDelta: 30 },
      tableName
    );
    createdKeys.push({
      PK: `COLLECTION_POINT#${cp.id}`,
      SK: "INVENTORY#blankets",
    });

    const invJackets = await addInventoryStock(
      { collectionPointId: cp.id, itemType: "jackets", quantityDelta: 5 },
      tableName
    );
    createdKeys.push({
      PK: `COLLECTION_POINT#${cp.id}`,
      SK: "INVENTORY#jackets",
    });

    expect(invBlankets.available).toBe(30);
    expect(invBlankets.totalReceived).toBe(30);
    expect(invJackets.available).toBe(5);

    const shelter = await createShelter(
      { name: "Test Cedar Shelter", areaLabel: "Central Test Area" },
      tableName
    );
    createdKeys.push({ PK: `SHELTER#${shelter.id}`, SK: "METADATA" });

    const neededBy = "2026-12-18T21:00:00.000Z";
    const req = await createShelterRequest(
      {
        shelterId: shelter.id,
        priority: "urgent",
        neededBy,
        timezone: "America/New_York",
        items: [
          { itemType: "blankets", requested: 20 },
          { itemType: "jackets", requested: 10 },
        ],
      },
      tableName
    );
    createdKeys.push({ PK: `REQUEST#${req.id}`, SK: "METADATA" });
    createdKeys.push({ PK: `REQUEST#${req.id}`, SK: "ITEM#blankets" });
    createdKeys.push({ PK: `REQUEST#${req.id}`, SK: "ITEM#jackets" });

    // Re-read from DynamoDB (simulating page reload)
    const liveData = await listLiveDashboardData(tableName);
    const foundCp = liveData.collectionPoints.find((c) => c.id === cp.id);
    const foundShelter = liveData.shelters.find((s) => s.id === shelter.id);
    const foundReq = liveData.requests.find((r) => r.id === req.id);

    expect(foundCp).toBeDefined();
    expect(foundShelter).toBeDefined();
    expect(foundReq).toBeDefined();
    expect(foundReq?.items).toHaveLength(2);

    // Coverage calculation on persisted data
    const ranked = rankTonightsCoverage({
      requests: [foundReq!],
      shelters: [foundShelter!],
      collectionPoints: [foundCp!],
      inventory: liveData.inventory.filter((i) => i.collectionPointId === cp.id),
      now: new Date("2026-12-18T18:00:00.000Z"),
    });

    expect(ranked[0].recommendedPoint?.collectionPoint.id).toBe(cp.id);
    expect(ranked[0].recommendedPoint?.totalCoveredUnits).toBe(25);
    expect(ranked[0].recommendedPoint?.totalShortageUnits).toBe(5);

    // Reconfirm with a newer timestamp and verify persistence
    const newConfirmIso = "2026-12-18T19:00:00.000Z";
    const reconfirmed = await reconfirmShelterRequest(
      {
        requestId: req.id,
        confirmedAt: newConfirmIso,
        actor: "Test Coordinator",
      },
      tableName
    );
    expect(reconfirmed.lastConfirmedAt).toBe(newConfirmIso);
    expect(reconfirmed.lastConfirmedBy).toBe("Test Coordinator");
  }, 30_000);
});
