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
  proposeRequestItemChange,
  transitionClaimStatus,
  withdrawPendingNeedChange,
} from "./repository";

describe("Changed-need-during-delivery (real AWS blanket-run table)", () => {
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

  it("handles uncommitted reduction (including 0), CLAIMED review + cancel + retry, PICKED_UP manual review, and competing updates", async () => {
    const cp = await createCollectionPoint(
      { name: "ChangedNeed Point", areaLabel: "Test North" },
      tableName
    );
    trackKey(`COLLECTION_POINT#${cp.id}`, "METADATA");

    await addInventoryStock(
      { collectionPointId: cp.id, itemType: "blankets", quantityDelta: 25 },
      tableName
    );
    trackKey(`COLLECTION_POINT#${cp.id}`, "INVENTORY#blankets");

    await addInventoryStock(
      { collectionPointId: cp.id, itemType: "jackets", quantityDelta: 10 },
      tableName
    );
    trackKey(`COLLECTION_POINT#${cp.id}`, "INVENTORY#jackets");

    const shelter = await createShelter(
      { name: "ChangedNeed Shelter", areaLabel: "Test Central" },
      tableName
    );
    trackKey(`SHELTER#${shelter.id}`, "METADATA");

    const req = await createShelterRequest(
      {
        shelterId: shelter.id,
        priority: "urgent",
        neededBy: "2026-12-19T22:00:00.000Z",
        timezone: "America/New_York",
        items: [
          { itemType: "blankets", requested: 20 },
          { itemType: "jackets", requested: 5 },
        ],
      },
      tableName
    );
    trackKey(`REQUEST#${req.id}`, "METADATA");
    trackKey(`REQUEST#${req.id}`, "ITEM#blankets");
    trackKey(`REQUEST#${req.id}`, "ITEM#jackets");

    // 1. Reduce uncommitted jackets to 0 successfully
    const zeroResult = await proposeRequestItemChange(
      {
        requestId: req.id,
        itemType: "jackets",
        proposedRequested: 0,
        actor: "Coordinator Test",
      },
      tableName
    );
    expect(zeroResult.applied).toBe(true);
    expect(zeroResult.reviewRequired).toBe(false);
    const jLine = zeroResult.request.items.find(
      (i) => i.itemType === "jackets"
    )!;
    expect(jLine.requested).toBe(0);
    assertRequestLineInvariant(jLine);

    // 2. Volunteer claims 20 blankets (CLAIMED)
    const claimKey1 = `cn-claim1-${randomUUID()}`;
    const claim1 = await createAtomicClaim(
      {
        collectionPointId: cp.id,
        shelterId: shelter.id,
        requestId: req.id,
        volunteerLabel: "Vol 1",
        idempotencyKey: claimKey1,
        lines: [{ itemType: "blankets", quantity: 20 }],
      },
      tableName
    );
    trackKey(`CLAIM#${claim1.claim.id}`, "METADATA");
    trackKey(`IDEMPOTENCY#${claimKey1}`, "METADATA");

    // Coordinator proposes reducing blankets to 10 while 20 are CLAIMED
    const reviewClaimed = await proposeRequestItemChange(
      {
        requestId: req.id,
        itemType: "blankets",
        proposedRequested: 10,
        actor: "Coordinator Test",
      },
      tableName
    );
    expect(reviewClaimed.applied).toBe(false);
    expect(reviewClaimed.reviewRequired).toBe(true);
    expect(reviewClaimed.pendingChange?.committedQuantity).toBe(20);
    expect(reviewClaimed.pendingChange?.hasPickedUpClaim).toBe(false);

    // Verify no counts or claim status changed, and pending warning persists on reload
    let snap = await listLiveDashboardData(tableName);
    const reloadedReq = snap.requests.find((r) => r.id === req.id)!;
    expect(reloadedReq.pendingNeedChanges?.blankets?.proposedRequested).toBe(
      10
    );
    const bLine1 = reloadedReq.items.find((i) => i.itemType === "blankets")!;
    expect(bLine1.requested).toBe(20);
    expect(bLine1.reserved).toBe(20);
    expect(snap.claims.find((c) => c.id === claim1.claim.id)?.status).toBe(
      "CLAIMED"
    );

    // 3. Cancel CLAIMED pickup, then retry reduction to 10
    await transitionClaimStatus(
      { claimId: claim1.claim.id, targetStatus: "CANCELLED", actor: "Coord" },
      tableName
    );
    const retryReduce = await proposeRequestItemChange(
      {
        requestId: req.id,
        itemType: "blankets",
        proposedRequested: 10,
        actor: "Coordinator Test",
      },
      tableName
    );
    expect(retryReduce.applied).toBe(true);
    expect(retryReduce.reviewRequired).toBe(false);
    expect(retryReduce.request.pendingNeedChanges?.blankets).toBeUndefined();
    const bLine2 = retryReduce.request.items.find(
      (i) => i.itemType === "blankets"
    )!;
    expect(bLine2.requested).toBe(10);
    expect(bLine2.reserved).toBe(0);
    assertRequestLineInvariant(bLine2);

    // 4. Claim 10 blankets, mark PICKED_UP, then propose reducing to 5 -> manual review required
    const claimKey2 = `cn-claim2-${randomUUID()}`;
    const claim2 = await createAtomicClaim(
      {
        collectionPointId: cp.id,
        shelterId: shelter.id,
        requestId: req.id,
        volunteerLabel: "Vol 2",
        idempotencyKey: claimKey2,
        lines: [{ itemType: "blankets", quantity: 10 }],
      },
      tableName
    );
    trackKey(`CLAIM#${claim2.claim.id}`, "METADATA");
    trackKey(`IDEMPOTENCY#${claimKey2}`, "METADATA");

    await transitionClaimStatus(
      { claimId: claim2.claim.id, targetStatus: "PICKED_UP", actor: "Vol 2" },
      tableName
    );

    const reviewPickedUp = await proposeRequestItemChange(
      {
        requestId: req.id,
        itemType: "blankets",
        proposedRequested: 5,
        actor: "Coordinator Test",
      },
      tableName
    );
    expect(reviewPickedUp.applied).toBe(false);
    expect(reviewPickedUp.reviewRequired).toBe(true);
    expect(reviewPickedUp.pendingChange?.hasPickedUpClaim).toBe(true);
    expect(reviewPickedUp.pendingChange?.reason).toMatch(/Manual coordination/i);
    expect(reviewPickedUp.pendingChange?.reason).toMatch(/no automatic cancellation/i);

    snap = await listLiveDashboardData(tableName);
    expect(snap.claims.find((c) => c.id === claim2.claim.id)?.status).toBe(
      "PICKED_UP"
    );
    const invB = snap.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === "blankets"
    )!;
    assertInventoryInvariant(invB);

    // 5. Competing request increase & claim on a fresh request -> invariants hold
    const req2 = await createShelterRequest(
      {
        shelterId: shelter.id,
        priority: "normal",
        neededBy: "2026-12-19T23:00:00.000Z",
        timezone: "America/New_York",
        items: [{ itemType: "blankets", requested: 10 }],
      },
      tableName
    );
    trackKey(`REQUEST#${req2.id}`, "METADATA");
    trackKey(`REQUEST#${req2.id}`, "ITEM#blankets");

    const raceKey = `cn-race-${randomUUID()}`;
    trackKey(`IDEMPOTENCY#${raceKey}`, "METADATA");
    const [claimRace, changeRace] = await Promise.allSettled([
      createAtomicClaim(
        {
          collectionPointId: cp.id,
          shelterId: shelter.id,
          requestId: req2.id,
          volunteerLabel: "Vol Race",
          idempotencyKey: raceKey,
          lines: [{ itemType: "blankets", quantity: 5 }],
        },
        tableName
      ),
      proposeRequestItemChange(
        {
          requestId: req2.id,
          itemType: "blankets",
          proposedRequested: 12,
          actor: "Coord Race",
        },
        tableName
      ),
    ]);

    if (claimRace.status === "fulfilled") {
      trackKey(`CLAIM#${claimRace.value.claim.id}`, "METADATA");
    }
    // At least one succeeded; neither corrupted invariants
    expect(
      claimRace.status === "fulfilled" || changeRace.status === "fulfilled"
    ).toBe(true);

    snap = await listLiveDashboardData(tableName);
    const invFinal = snap.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === "blankets"
    )!;
    assertInventoryInvariant(invFinal);
    const req2Final = snap.requests
      .find((r) => r.id === req2.id)!
      .items.find((i) => i.itemType === "blankets")!;
    assertRequestLineInvariant(req2Final);

    // 6. Repeated review request on blankets (5 -> 4 while 10 are PICKED_UP) updates warning without losing counts
    const repeatReview = await proposeRequestItemChange(
      {
        requestId: req.id,
        itemType: "blankets",
        proposedRequested: 4,
        actor: "Coordinator Test",
      },
      tableName
    );
    expect(repeatReview.applied).toBe(false);
    expect(repeatReview.reviewRequired).toBe(true);
    expect(repeatReview.pendingChange?.proposedRequested).toBe(4);

    // 7. Concurrent METADATA updates on req (resolving jackets=2 while proposing blankets=3)
    //    ConditionExpression on updatedAt ensures neither silently overwrites the other
    const [concurrentJ, concurrentB] = await Promise.allSettled([
      proposeRequestItemChange(
        {
          requestId: req.id,
          itemType: "jackets",
          proposedRequested: 2,
          actor: "Coord J",
        },
        tableName
      ),
      proposeRequestItemChange(
        {
          requestId: req.id,
          itemType: "blankets",
          proposedRequested: 3,
          actor: "Coord B",
        },
        tableName
      ),
    ]);
    const succeededCount = [concurrentJ, concurrentB].filter(
      (r) => r.status === "fulfilled"
    ).length;
    expect(succeededCount).toBeGreaterThanOrEqual(1);
    snap = await listLiveDashboardData(tableName);
    const finalReq = snap.requests.find((r) => r.id === req.id)!;
    // The blankets warning must still be present (never silently lost)
    expect(finalReq.pendingNeedChanges?.blankets).toBeDefined();

    // 8. Multiple exceptions: claim 2 jackets, then propose reducing jackets to 1
    //    so BOTH blankets and jackets are simultaneously unresolved in the queue
    const jClaimKey = `cn-jclaim-${randomUUID()}`;
    const jClaim = await createAtomicClaim(
      {
        collectionPointId: cp.id,
        shelterId: shelter.id,
        requestId: req.id,
        volunteerLabel: "Vol Jackets",
        idempotencyKey: jClaimKey,
        lines: [{ itemType: "jackets", quantity: 2 }],
      },
      tableName
    );
    trackKey(`CLAIM#${jClaim.claim.id}`, "METADATA");
    trackKey(`IDEMPOTENCY#${jClaimKey}`, "METADATA");

    const jReview = await proposeRequestItemChange(
      {
        requestId: req.id,
        itemType: "jackets",
        proposedRequested: 1,
        actor: "Coordinator Test",
      },
      tableName
    );
    expect(jReview.reviewRequired).toBe(true);

    snap = await listLiveDashboardData(tableName);
    const multiReq = snap.requests.find((r) => r.id === req.id)!;
    expect(multiReq.pendingNeedChanges?.blankets).toBeDefined();
    expect(multiReq.pendingNeedChanges?.jackets).toBeDefined();

    // 9. Explicit withdrawal of jackets exception: removes ONLY jackets, preserves blankets,
    //    does NOT alter stock/demand/claim status, and rejects repeated withdrawal
    const withdrawn = await withdrawPendingNeedChange(
      {
        requestId: req.id,
        itemType: "jackets",
        actor: "Coordinator Test",
      },
      tableName
    );
    expect(withdrawn.withdrawn).toBe(true);
    expect(withdrawn.outcome).toBe("WITHDRAWN");
    expect(withdrawn.request.pendingNeedChanges?.jackets).toBeUndefined();
    expect(withdrawn.request.pendingNeedChanges?.blankets).toBeDefined();

    // Repeated withdrawal must fail with CONFLICT
    await expect(
      withdrawPendingNeedChange(
        {
          requestId: req.id,
          itemType: "jackets",
          actor: "Coordinator Test",
        },
        tableName
      )
    ).rejects.toThrow(/CONFLICT:/);

    // Final invariant verification across all items
    snap = await listLiveDashboardData(tableName);
    for (const inv of snap.inventory.filter(
      (i) => i.collectionPointId === cp.id
    )) {
      assertInventoryInvariant(inv);
    }
    for (const line of snap.requests.find((r) => r.id === req.id)!.items) {
      assertRequestLineInvariant(line);
    }
  }, 45_000);
});
