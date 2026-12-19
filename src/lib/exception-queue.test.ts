import { expect, it } from "vitest";
import { buildExceptionQueue } from "./exception-queue";
import { SAMPLE_CLAIMS, SAMPLE_REQUESTS, SAMPLE_SHELTERS } from "./sample-data";
import type { PendingNeedChange } from "./types";

it("shows only active pickups affected by a proposed need change", () => {
  const claim = SAMPLE_CLAIMS[0];
  const request = SAMPLE_REQUESTS.find((item) => item.id === claim.requestId)!;
  const itemType = claim.lines[0].itemType;
  const pending: PendingNeedChange = { itemType, proposedRequested: 1, committedQuantity: 4, hasPickedUpClaim: true, reason: "Review needed", requestedAt: "2026-01-01T00:00:00Z", requestedBy: "Coordinator" };
  const queue = buildExceptionQueue([{ ...request, pendingNeedChanges: { [itemType]: pending } }], SAMPLE_SHELTERS, [claim, { ...claim, id: "completed", status: "DELIVERED" }, { ...claim, id: "different-request", requestId: "other" }]);
  expect(queue).toHaveLength(1);
  expect(queue[0].affectedClaims.map((item) => item.id)).toEqual([claim.id]);
  expect(queue[0].currentRequested).toBe(request.items.find((item) => item.itemType === itemType)?.requested);
});
