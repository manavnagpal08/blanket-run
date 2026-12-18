import { describe, expect, it } from "vitest";
import {
  calculatePointCoverageForRequest,
  isRequestPastDue,
  isRequestStale,
  rankTonightsCoverage,
} from "./coverage";
import {
  SAMPLE_COLLECTION_POINTS,
  SAMPLE_INVENTORY,
  SAMPLE_NOW_ISO,
  SAMPLE_REQUESTS,
  SAMPLE_SHELTERS,
} from "./sample-data";
import {
  assertInventoryInvariant,
  assertRequestLineInvariant,
  createClaimSchema,
  inventoryUpdateSchema,
} from "./validation";

describe("Blanket Run Phase 1 coverage & accounting", () => {
  it("computes 20 blankets / 5 jackets coverage and 5 jackets shortage for 30/5 stock vs 20/10 demand", () => {
    const northside = SAMPLE_COLLECTION_POINTS.find(
      (cp) => cp.id === "cp-sample-northside"
    )!;
    const cedarRequest = SAMPLE_REQUESTS.find(
      (r) => r.id === "req-sample-cedar-1"
    )!;

    const coverage = calculatePointCoverageForRequest(
      cedarRequest,
      northside,
      SAMPLE_INVENTORY
    );

    const blankets = coverage.items.find((i) => i.itemType === "blankets")!;
    const jackets = coverage.items.find((i) => i.itemType === "jackets")!;

    expect(blankets.suggestedCover).toBe(20);
    expect(blankets.shortageAtPoint).toBe(0);
    expect(jackets.suggestedCover).toBe(5);
    expect(jackets.shortageAtPoint).toBe(5);
    expect(coverage.totalCoveredUnits).toBe(25);
    expect(coverage.totalShortageUnits).toBe(5);
  });

  it("ranks urgent requests before normal, earliest needed-by first, and flags 24h stale + past-due without hiding", () => {
    const ranked = rankTonightsCoverage({
      requests: SAMPLE_REQUESTS,
      shelters: SAMPLE_SHELTERS,
      collectionPoints: SAMPLE_COLLECTION_POINTS,
      inventory: SAMPLE_INVENTORY,
      now: new Date(SAMPLE_NOW_ISO),
    });

    expect(ranked).toHaveLength(3);
    // Riverbend is urgent and neededBy 17:00 (past due); Cedar is urgent and neededBy 21:00 (stale >24h); Elm is normal
    expect(ranked[0].request.id).toBe("req-sample-riverbend-1");
    expect(ranked[0].isPastDue).toBe(true);
    expect(ranked[0].isStale).toBe(false);

    expect(ranked[1].request.id).toBe("req-sample-cedar-1");
    expect(ranked[1].isStale).toBe(true);
    expect(ranked[1].hoursSinceConfirmed).toBe(28);
    expect(ranked[1].recommendedPoint?.collectionPoint.id).toBe(
      "cp-sample-northside"
    );

    expect(ranked[2].request.id).toBe("req-sample-elm-1");
  });

  it("detects 24h staleness and past-due boundaries", () => {
    const now = new Date("2026-12-18T18:00:00Z");
    expect(isRequestStale("2026-12-17T18:00:00Z", now).isStale).toBe(true);
    expect(isRequestStale("2026-12-17T18:01:00Z", now).isStale).toBe(false);
    expect(isRequestPastDue("2026-12-18T17:59:59Z", now)).toBe(true);
    expect(isRequestPastDue("2026-12-18T18:00:00Z", now)).toBe(false);
  });

  it("validates inventory and request accounting invariants", () => {
    for (const inv of SAMPLE_INVENTORY) {
      expect(() => assertInventoryInvariant(inv)).not.toThrow();
    }
    for (const req of SAMPLE_REQUESTS) {
      for (const line of req.items) {
        expect(() => assertRequestLineInvariant(line)).not.toThrow();
      }
    }

    expect(() =>
      assertInventoryInvariant({
        collectionPointId: "cp-1",
        itemType: "blankets",
        totalReceived: 10,
        available: 5,
        reserved: 3,
        delivered: 1, // sum is 9 != 10
        updatedAt: SAMPLE_NOW_ISO,
      })
    ).toThrow(/invariant violated/);

    expect(() =>
      assertRequestLineInvariant({
        itemType: "jackets",
        requested: 5,
        reserved: 4,
        fulfilled: 2, // 6 > 5
      })
    ).toThrow(/invariant violated/);
  });

  it("rejects zero, negative, and fractional quantities", () => {
    for (const badQty of [0, -1, 1.5]) {
      expect(
        inventoryUpdateSchema.safeParse({
          collectionPointId: "cp-1",
          itemType: "blankets",
          quantityDelta: badQty,
        }).success
      ).toBe(false);

      expect(
        createClaimSchema.safeParse({
          collectionPointId: "cp-1",
          shelterId: "sh-1",
          requestId: "req-1",
          idempotencyKey: "idem-12345678",
          lines: [{ itemType: "blankets", quantity: badQty }],
        }).success
      ).toBe(false);
    }
  });
});
