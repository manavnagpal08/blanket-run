import { compareRequestsForCoverage, isRequestStale } from "./coverage";
import type { CollectionPoint, InventoryRecord, ItemType, Shelter, ShelterRequest } from "./types";
import { getOutstandingQuantity } from "./validation";

export type PlannedAssignment = { pointId: string; pointName: string; itemType: ItemType; quantity: number };
export type PlannedRequest = {
  requestId: string; shelterName: string; priority: ShelterRequest["priority"];
  needsConfirmation: boolean; needsReview: boolean;
  assignments: PlannedAssignment[]; shortage: Record<ItemType, number>;
};

/** An advisory greedy plan. Stock is consumed once across ranked requests; no data is written. */
export function buildShiftPlan(input: {
  points: CollectionPoint[]; inventory: InventoryRecord[]; requests: ShelterRequest[];
  shelters: Shelter[]; now: Date;
  scenario?: { pointId: string; itemType: ItemType; quantity: number };
}) {
  const points = [...input.points].sort((a, b) => a.id.localeCompare(b.id));
  const available = new Map<string, number>();
  const key = (pointId: string, itemType: ItemType) => JSON.stringify([pointId, itemType]);
  for (const point of points) for (const item of ["blankets", "jackets"] as const) available.set(key(point.id, item), 0);
  for (const stock of input.inventory) {
    const stockKey = key(stock.collectionPointId, stock.itemType);
    if (!available.has(stockKey)) continue;
    if (!Number.isSafeInteger(stock.available) || stock.available < 0) throw new Error("Invalid available stock");
    available.set(stockKey, available.get(stockKey)! + stock.available);
  }
  if (input.scenario) {
    const { pointId, itemType, quantity } = input.scenario;
    if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 100000 || !available.has(key(pointId, itemType))) throw new Error("Invalid scenario");
    available.set(key(pointId, itemType), available.get(key(pointId, itemType))! + quantity);
  }
  const shelters = new Map(input.shelters.map((shelter) => [shelter.id, shelter.name]));
  const totals = { outstanding: 0, planned: 0, shortage: 0 };
  const requests: PlannedRequest[] = [];
  for (const request of [...input.requests].sort(compareRequestsForCoverage)) {
    const assignments: PlannedAssignment[] = [];
    const shortage: Record<ItemType, number> = { blankets: 0, jackets: 0 };
    let requestDemand = 0;
    for (const line of request.items) {
      let remaining = Math.max(0, getOutstandingQuantity(line));
      requestDemand += remaining;
      totals.outstanding += remaining;
      const rankedPoints = [...points].sort((a, b) => (available.get(key(b.id, line.itemType))! - available.get(key(a.id, line.itemType))!) || a.id.localeCompare(b.id));
      for (const point of rankedPoints) {
        const stockKey = key(point.id, line.itemType);
        const quantity = Math.min(remaining, available.get(stockKey)!);
        if (!quantity) continue;
        available.set(stockKey, available.get(stockKey)! - quantity);
        assignments.push({ pointId: point.id, pointName: point.name, itemType: line.itemType, quantity });
        totals.planned += quantity;
        remaining -= quantity;
        if (!remaining) break;
      }
      shortage[line.itemType] += remaining;
      totals.shortage += remaining;
    }
    if (!requestDemand) continue;
    requests.push({ requestId: request.id, shelterName: shelters.get(request.shelterId) ?? "Unknown shelter", priority: request.priority, needsConfirmation: isRequestStale(request.lastConfirmedAt, input.now).isStale, needsReview: !!request.pendingNeedChanges && Object.keys(request.pendingNeedChanges).length > 0, assignments, shortage });
  }
  return { totals, requests };
}
