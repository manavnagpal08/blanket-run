import { randomUUID } from "node:crypto";
import { DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { afterAll, describe, expect, it } from "vitest";
import {
  assertInventoryInvariant,
  assertRequestLineInvariant,
} from "@/lib/validation";
import { getDynamoDocClient, getTableName } from "./client";
import {
  addInventoryStock,
  createAtomicClaim,
  createCollectionPoint,
  createShelter,
  createShelterRequest,
  listLiveDashboardData,
  transitionClaimStatus,
} from "./repository";

describe("Phase 3 Atomic Claims & Transitions (real AWS blanket-run table)", () => {
  const createdKeys: Array<{ PK: string; SK: string }> = [];
  const tableName = getTableName();

  function trackKey(PK: string, SK: string) {
    createdKeys.push({ PK, SK });
  }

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

  it("enforces competing claims, idempotency, atomic multi-item failure, shelter check, delivery, and cancellation", async () => {
    const cp = await createCollectionPoint(
      { name: "Phase3 Test Point", areaLabel: "Test North" },
      tableName
    );
    trackKey(`COLLECTION_POINT#${cp.id}`, "METADATA");

    await addInventoryStock(
      { collectionPointId: cp.id, itemType: "blankets", quantityDelta: 20 },
      tableName
    );
    trackKey(`COLLECTION_POINT#${cp.id}`, "INVENTORY#blankets");

    await addInventoryStock(
      { collectionPointId: cp.id, itemType: "jackets", quantityDelta: 3 },
      tableName
    );
    trackKey(`COLLECTION_POINT#${cp.id}`, "INVENTORY#jackets");

    const shelter = await createShelter(
      { name: "Phase3 Test Shelter", areaLabel: "Test Central" },
      tableName
    );
    trackKey(`SHELTER#${shelter.id}`, "METADATA");

    const otherShelter = await createShelter(
      { name: "Phase3 Other Shelter", areaLabel: "Test South" },
      tableName
    );
    trackKey(`SHELTER#${otherShelter.id}`, "METADATA");

    const req = await createShelterRequest(
      {
        shelterId: shelter.id,
        priority: "urgent",
        neededBy: "2026-12-19T20:00:00.000Z",
        timezone: "America/New_York",
        items: [
          { itemType: "blankets", requested: 20 },
          { itemType: "jackets", requested: 10 },
        ],
      },
      tableName
    );
    trackKey(`REQUEST#${req.id}`, "METADATA");
    trackKey(`REQUEST#${req.id}`, "ITEM#blankets");
    trackKey(`REQUEST#${req.id}`, "ITEM#jackets");

    // 1. Reject mismatched shelterId
    const badShelterKey = `p3-bad-shelter-${randomUUID()}`;
    await expect(
      createAtomicClaim(
        {
          collectionPointId: cp.id,
          shelterId: otherShelter.id,
          requestId: req.id,
          volunteerLabel: "Vol Test",
          idempotencyKey: badShelterKey,
          lines: [{ itemType: "blankets", quantity: 5 }],
        },
        tableName
      )
    ).rejects.toThrow(/does not belong to the selected shelter/);

    // 2. Multi-item claim where one item (jackets=5 > available 3) is unavailable:
    //    must fail atomically with ZERO blankets reserved
    const multiFailKey = `p3-multi-fail-${randomUUID()}`;
    await expect(
      createAtomicClaim(
        {
          collectionPointId: cp.id,
          shelterId: shelter.id,
          requestId: req.id,
          volunteerLabel: "Vol MultiFail",
          idempotencyKey: multiFailKey,
          lines: [
            { itemType: "blankets", quantity: 10 },
            { itemType: "jackets", quantity: 5 },
          ],
        },
        tableName
      )
    ).rejects.toThrow(/CONFLICT:/);

    let snap = await listLiveDashboardData(tableName);
    const invB0 = snap.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === "blankets"
    )!;
    expect(invB0.available).toBe(20);
    expect(invB0.reserved).toBe(0);
    assertInventoryInvariant(invB0);

    // 3. Two simultaneous competing claims for 15 blankets each (only 20 available)
    const keyA = `p3-compete-a-${randomUUID()}`;
    const keyB = `p3-compete-b-${randomUUID()}`;
    const [resA, resB] = await Promise.allSettled([
      createAtomicClaim(
        {
          collectionPointId: cp.id,
          shelterId: shelter.id,
          requestId: req.id,
          volunteerLabel: "Vol A",
          idempotencyKey: keyA,
          lines: [{ itemType: "blankets", quantity: 15 }],
        },
        tableName
      ),
      createAtomicClaim(
        {
          collectionPointId: cp.id,
          shelterId: shelter.id,
          requestId: req.id,
          volunteerLabel: "Vol B",
          idempotencyKey: keyB,
          lines: [{ itemType: "blankets", quantity: 15 }],
        },
        tableName
      ),
    ]);

    const fulfilled = [resA, resB].filter((r) => r.status === "fulfilled");
    const rejected = [resA, resB].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const winner = fulfilled[0].value;
    const winnerKey = winner.claim.idempotencyKey;
    trackKey(`CLAIM#${winner.claim.id}`, "METADATA");
    trackKey(`IDEMPOTENCY#${winnerKey}`, "METADATA");

    // Legacy claims without an owner must never be actionable by a volunteer.
    await expect(
      transitionClaimStatus(
        { claimId: winner.claim.id, targetStatus: "PICKED_UP", actor: "volunteer-other", ownerSub: "volunteer-other" },
        tableName
      )
    ).rejects.toThrow(/FORBIDDEN:/);

    snap = await listLiveDashboardData(tableName);
    const invB1 = snap.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === "blankets"
    )!;
    expect(invB1.available).toBe(5);
    expect(invB1.reserved).toBe(15);
    expect(invB1.delivered).toBe(0);
    assertInventoryInvariant(invB1);

    // 4. Identical retry with same idempotencyKey: must not reserve twice
    const replay = await createAtomicClaim(
      {
        collectionPointId: cp.id,
        shelterId: shelter.id,
        requestId: req.id,
        volunteerLabel: "Vol Retry",
        idempotencyKey: winnerKey,
        lines: [{ itemType: "blankets", quantity: 15 }],
      },
      tableName
    );
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.claim.id).toBe(winner.claim.id);

    // 5. Same idempotencyKey with changed payload: must reject
    await expect(
      createAtomicClaim(
        {
          collectionPointId: cp.id,
          shelterId: shelter.id,
          requestId: req.id,
          volunteerLabel: "Vol Tamper",
          idempotencyKey: winnerKey,
          lines: [{ itemType: "blankets", quantity: 5 }],
        },
        tableName
      )
    ).rejects.toThrow(/CONFLICT: Idempotency key/);

    // 6. Invalid skipped transition: CLAIMED -> DELIVERED must fail
    await expect(
      transitionClaimStatus(
        { claimId: winner.claim.id, targetStatus: "DELIVERED", actor: "Coord" },
        tableName
      )
    ).rejects.toThrow(/CONFLICT: Cannot transition/);

    // 7. CLAIMED -> PICKED_UP -> DELIVERED, then repeated DELIVERED & CANCELLED rejected
    const pickedUp = await transitionClaimStatus(
      { claimId: winner.claim.id, targetStatus: "PICKED_UP", actor: "Vol" },
      tableName
    );
    expect(pickedUp.status).toBe("PICKED_UP");

    // Cannot cancel after PICKED_UP
    await expect(
      transitionClaimStatus(
        { claimId: winner.claim.id, targetStatus: "CANCELLED", actor: "Coord" },
        tableName
      )
    ).rejects.toThrow(/CONFLICT: Cannot transition/);

    const delivered = await transitionClaimStatus(
      { claimId: winner.claim.id, targetStatus: "DELIVERED", actor: "Vol" },
      tableName
    );
    expect(delivered.status).toBe("DELIVERED");

    // Repeated delivery must fail
    await expect(
      transitionClaimStatus(
        { claimId: winner.claim.id, targetStatus: "DELIVERED", actor: "Vol" },
        tableName
      )
    ).rejects.toThrow(/CONFLICT: Cannot transition/);

    snap = await listLiveDashboardData(tableName);
    const receipt = snap.claims.find((claim) => claim.id === winner.claim.id)?.receipt;
    expect(receipt?.type).toBe("SELF_REPORTED_FULL");
    expect(receipt?.recordedBy).toBe("Vol");
    expect(receipt?.lines).toEqual([{ itemType: "blankets", quantity: 15 }]);
    const invB2 = snap.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === "blankets"
    )!;
    expect(invB2.available).toBe(5);
    expect(invB2.reserved).toBe(0);
    expect(invB2.delivered).toBe(15);
    assertInventoryInvariant(invB2);

    const reqAfterDeliver = snap.requests.find((r) => r.id === req.id)!;
    const reqBLine = reqAfterDeliver.items.find(
      (l) => l.itemType === "blankets"
    )!;
    expect(reqBLine.reserved).toBe(0);
    expect(reqBLine.fulfilled).toBe(15);
    assertRequestLineInvariant(reqBLine);

    // 8. Cancellation from CLAIMED releases stock and demand, and repeated cancel fails
    const cancelKey = `p3-cancel-${randomUUID()}`;
    const toCancel = await createAtomicClaim(
      {
        collectionPointId: cp.id,
        shelterId: shelter.id,
        requestId: req.id,
        volunteerLabel: "Vol Cancel",
        idempotencyKey: cancelKey,
        lines: [{ itemType: "jackets", quantity: 3 }],
      },
      tableName
    );
    trackKey(`CLAIM#${toCancel.claim.id}`, "METADATA");
    trackKey(`IDEMPOTENCY#${cancelKey}`, "METADATA");

    const cancelled = await transitionClaimStatus(
      {
        claimId: toCancel.claim.id,
        targetStatus: "CANCELLED",
        actor: "Coord",
      },
      tableName
    );
    expect(cancelled.status).toBe("CANCELLED");

    // Repeated cancel must fail
    await expect(
      transitionClaimStatus(
        {
          claimId: toCancel.claim.id,
          targetStatus: "CANCELLED",
          actor: "Coord",
        },
        tableName
      )
    ).rejects.toThrow(/CONFLICT: Cannot transition/);

    snap = await listLiveDashboardData(tableName);
    const invJFinal = snap.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === "jackets"
    )!;
    expect(invJFinal.available).toBe(3);
    expect(invJFinal.reserved).toBe(0);
    expect(invJFinal.delivered).toBe(0);
    assertInventoryInvariant(invJFinal);

    const reqJFinal = snap.requests
      .find((r) => r.id === req.id)!
      .items.find((l) => l.itemType === "jackets")!;
    expect(reqJFinal.reserved).toBe(0);
    expect(reqJFinal.fulfilled).toBe(0);
    assertRequestLineInvariant(reqJFinal);
  }, 45_000);

  it("handles simultaneous requests with the same idempotency key without double-reserving", async () => {
    const cp = await createCollectionPoint(
      { name: "SimulIdem Point", areaLabel: "Test East" },
      tableName
    );
    trackKey(`COLLECTION_POINT#${cp.id}`, "METADATA");

    await addInventoryStock(
      { collectionPointId: cp.id, itemType: "blankets", quantityDelta: 10 },
      tableName
    );
    trackKey(`COLLECTION_POINT#${cp.id}`, "INVENTORY#blankets");

    const shelter = await createShelter(
      { name: "SimulIdem Shelter", areaLabel: "Test East" },
      tableName
    );
    trackKey(`SHELTER#${shelter.id}`, "METADATA");

    const req = await createShelterRequest(
      {
        shelterId: shelter.id,
        priority: "urgent",
        neededBy: "2026-12-19T22:00:00.000Z",
        timezone: "America/New_York",
        items: [{ itemType: "blankets", requested: 10 }],
      },
      tableName
    );
    trackKey(`REQUEST#${req.id}`, "METADATA");
    trackKey(`REQUEST#${req.id}`, "ITEM#blankets");

    const sharedKey = `p3-simul-same-${randomUUID()}`;
    trackKey(`IDEMPOTENCY#${sharedKey}`, "METADATA");

    const [r1, r2] = await Promise.all([
      createAtomicClaim(
        {
          collectionPointId: cp.id,
          shelterId: shelter.id,
          requestId: req.id,
          volunteerLabel: "Vol Simultaneous 1",
          idempotencyKey: sharedKey,
          lines: [{ itemType: "blankets", quantity: 4 }],
        },
        tableName
      ),
      createAtomicClaim(
        {
          collectionPointId: cp.id,
          shelterId: shelter.id,
          requestId: req.id,
          volunteerLabel: "Vol Simultaneous 2",
          idempotencyKey: sharedKey,
          lines: [{ itemType: "blankets", quantity: 4 }],
        },
        tableName
      ),
    ]);

    expect(r1.claim.id).toBe(r2.claim.id);
    trackKey(`CLAIM#${r1.claim.id}`, "METADATA");
    expect([r1.idempotentReplay, r2.idempotentReplay].sort()).toEqual([
      false,
      true,
    ]);

    // Confirm exactly ONE reservation (4 reserved, 6 available)
    const snap = await listLiveDashboardData(tableName);
    const inv = snap.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === "blankets"
    )!;
    expect(inv.available).toBe(6);
    expect(inv.reserved).toBe(4);
    assertInventoryInvariant(inv);
  }, 30_000);
});
