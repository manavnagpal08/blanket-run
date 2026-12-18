import type {
  CollectionPoint,
  CollectionPointCoverage,
  InventoryRecord,
  ItemCoverageDetail,
  ItemType,
  RankedCoverageItem,
  Shelter,
  ShelterRequest,
} from "./types";
import { getOutstandingQuantity } from "./validation";

export const DEFAULT_STALE_THRESHOLD_HOURS = 24;

/** Include fully reserved and fulfilled requests in the dashboard totals. */
export function summarizeDemand(requests: ShelterRequest[]) {
  return requests.reduce((total, request) => {
    for (const item of request.items) {
      total.requested += item.requested;
      total.reserved += item.reserved;
      total.fulfilled += item.fulfilled;
      total.outstanding += Math.max(0, getOutstandingQuantity(item));
    }
    return total;
  }, { requested: 0, reserved: 0, fulfilled: 0, outstanding: 0 });
}

export function filterCoverageItems(items: RankedCoverageItem[], filter: "all" | "urgent" | "review", search: string) {
  const query = search.trim().toLocaleLowerCase();
  return items.filter((item) => {
    const matchesFilter = filter === "all" || (filter === "urgent" && item.request.priority === "urgent") || (filter === "review" && (item.isStale || item.isPastDue));
    const matchesSearch = !query || [item.shelter.name, item.shelter.areaLabel].some((value) => value.toLocaleLowerCase().includes(query));
    return matchesFilter && matchesSearch;
  });
}

export function isRequestStale(
  lastConfirmedAt: string,
  now: Date,
  staleThresholdHours = DEFAULT_STALE_THRESHOLD_HOURS
): { isStale: boolean; hoursSinceConfirmed: number } {
  const confirmedMs = Date.parse(lastConfirmedAt);
  const diffHours = (now.getTime() - confirmedMs) / (1000 * 60 * 60);
  return {
    isStale: diffHours >= staleThresholdHours,
    hoursSinceConfirmed: Math.max(0, Math.round(diffHours * 10) / 10),
  };
}

export function isRequestPastDue(neededBy: string, now: Date): boolean {
  return now.getTime() > Date.parse(neededBy);
}

export function compareRequestsForCoverage(
  a: ShelterRequest,
  b: ShelterRequest
): number {
  // 1. Coordinator-set priority: urgent before normal
  if (a.priority !== b.priority) {
    return a.priority === "urgent" ? -1 : 1;
  }
  // 2. Earliest needed-by time first
  const neededDiff = Date.parse(a.neededBy) - Date.parse(b.neededBy);
  if (neededDiff !== 0) {
    return neededDiff;
  }
  // 3. Oldest creation time first
  const createdDiff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (createdDiff !== 0) {
    return createdDiff;
  }
  // 4. Deterministic tie-breaker
  return a.id.localeCompare(b.id);
}

export function calculatePointCoverageForRequest(
  request: ShelterRequest,
  collectionPoint: CollectionPoint,
  inventory: InventoryRecord[]
): CollectionPointCoverage {
  const availableByItem = new Map<ItemType, number>();
  for (const inv of inventory) {
    if (inv.collectionPointId === collectionPoint.id) {
      availableByItem.set(inv.itemType, inv.available);
    }
  }

  const items: ItemCoverageDetail[] = request.items.map((line) => {
    const outstanding = Math.max(0, getOutstandingQuantity(line));
    const availableAtPoint = availableByItem.get(line.itemType) ?? 0;
    const suggestedCover = Math.min(availableAtPoint, outstanding);
    const shortageAtPoint = Math.max(0, outstanding - availableAtPoint);

    return {
      itemType: line.itemType,
      requested: line.requested,
      reserved: line.reserved,
      fulfilled: line.fulfilled,
      outstanding,
      availableAtPoint,
      suggestedCover,
      shortageAtPoint,
    };
  });

  const totalCoveredUnits = items.reduce((sum, i) => sum + i.suggestedCover, 0);
  const totalShortageUnits = items.reduce(
    (sum, i) => sum + i.shortageAtPoint,
    0
  );

  return {
    collectionPoint,
    items,
    totalCoveredUnits,
    totalShortageUnits,
  };
}

export function buildOrderReason(params: {
  rank: number;
  request: ShelterRequest;
  isStale: boolean;
  hoursSinceConfirmed: number;
  isPastDue: boolean;
}): string {
  const { rank, request, isStale, hoursSinceConfirmed, isPastDue } = params;
  const priorityLabel =
    request.priority === "urgent" ? "Coordinator marked Urgent" : "Normal priority";
  const neededFormatted = new Date(request.neededBy).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: request.timezone,
    timeZoneName: "short",
  });

  const flags: string[] = [];
  if (isPastDue) {
    flags.push("past needed-by time");
  }
  if (isStale) {
    flags.push(`last confirmed ${Math.floor(hoursSinceConfirmed)}h ago (needs reconfirmation)`);
  } else {
    flags.push(`confirmed ${Math.floor(hoursSinceConfirmed)}h ago`);
  }

  return `Ranked #${rank}: ${priorityLabel} · Needed by ${neededFormatted} · ${flags.join(" · ")}`;
}

export function rankTonightsCoverage(params: {
  requests: ShelterRequest[];
  shelters: Shelter[];
  collectionPoints: CollectionPoint[];
  inventory: InventoryRecord[];
  now?: Date;
  staleThresholdHours?: number;
}): RankedCoverageItem[] {
  const {
    requests,
    shelters,
    collectionPoints,
    inventory,
    now = new Date(),
    staleThresholdHours = DEFAULT_STALE_THRESHOLD_HOURS,
  } = params;

  const shelterMap = new Map(shelters.map((s) => [s.id, s]));

  // Keep active requests that still have outstanding unreserved items
  const activeRequests = requests
    .filter((req) => req.items.some((line) => getOutstandingQuantity(line) > 0))
    .sort(compareRequestsForCoverage);

  return activeRequests.map((request, index) => {
    const rank = index + 1;
    const shelter = shelterMap.get(request.shelterId) ?? {
      id: request.shelterId,
      name: "Unknown Shelter",
      areaLabel: "Area unspecified",
      isSample: request.isSample,
      createdAt: request.createdAt,
    };

    const { isStale, hoursSinceConfirmed } = isRequestStale(
      request.lastConfirmedAt,
      now,
      staleThresholdHours
    );
    const isPastDue = isRequestPastDue(request.neededBy, now);

    const allPointCoverages = collectionPoints
      .map((cp) => calculatePointCoverageForRequest(request, cp, inventory))
      .sort((a, b) => {
        // Most requested units covered first; break ties deterministically by name
        if (b.totalCoveredUnits !== a.totalCoveredUnits) {
          return b.totalCoveredUnits - a.totalCoveredUnits;
        }
        return a.collectionPoint.name.localeCompare(b.collectionPoint.name);
      });

    const totals = request.items.reduce(
      (acc, line) => ({
        requested: acc.requested + line.requested,
        reserved: acc.reserved + line.reserved,
        fulfilled: acc.fulfilled + line.fulfilled,
        outstanding: acc.outstanding + Math.max(0, getOutstandingQuantity(line)),
      }),
      { requested: 0, reserved: 0, fulfilled: 0, outstanding: 0 }
    );

    const orderReason = buildOrderReason({
      rank,
      request,
      isStale,
      hoursSinceConfirmed,
      isPastDue,
    });

    return {
      rank,
      request,
      shelter,
      isStale,
      hoursSinceConfirmed,
      isPastDue,
      orderReason,
      totals,
      recommendedPoint: allPointCoverages[0] ?? null,
      allPointCoverages,
    };
  });
}

export interface SplitCoverageLeg {
  collectionPoint: CollectionPoint;
  items: Array<{ itemType: ItemType; quantity: number }>;
  totalUnits: number;
}

export interface SplitCoveragePlan {
  legs: SplitCoverageLeg[];
  totalCoveredUnits: number;
  remainingUncoveredByItem: Record<ItemType, number>;
  totalRemainingUncovered: number;
}

/**
 * Computes a greedy multi-point split coverage plan when a single collection point
 * cannot cover all outstanding demand. Ranked by most remaining units covered first,
 * breaking ties deterministically by collection point name.
 */
export function calculateSplitCoveragePlan(
  request: ShelterRequest,
  collectionPoints: CollectionPoint[],
  inventory: InventoryRecord[]
): SplitCoveragePlan {
  const remaining: Record<ItemType, number> = { blankets: 0, jackets: 0 };
  for (const line of request.items) {
    remaining[line.itemType] = Math.max(0, getOutstandingQuantity(line));
  }

  const availMap = new Map<string, Record<ItemType, number>>();
  for (const cp of collectionPoints) {
    availMap.set(cp.id, { blankets: 0, jackets: 0 });
  }
  for (const inv of inventory) {
    const entry = availMap.get(inv.collectionPointId);
    if (entry) {
      entry[inv.itemType] = inv.available;
    }
  }

  const remainingPoints = [...collectionPoints];
  const legs: SplitCoverageLeg[] = [];

  while (remainingPoints.length > 0 && remaining.blankets + remaining.jackets > 0) {
    let bestIdx = -1;
    let bestTotal = 0;

    for (let i = 0; i < remainingPoints.length; i += 1) {
      const cp = remainingPoints[i]!;
      const avail = availMap.get(cp.id)!;
      const cover =
        Math.min(avail.blankets, remaining.blankets) +
        Math.min(avail.jackets, remaining.jackets);
      if (
        cover > bestTotal ||
        (cover === bestTotal &&
          cover > 0 &&
          bestIdx !== -1 &&
          cp.name.localeCompare(remainingPoints[bestIdx]!.name) < 0)
      ) {
        bestTotal = cover;
        bestIdx = i;
      }
    }

    if (bestIdx === -1 || bestTotal === 0) break;

    const chosen = remainingPoints.splice(bestIdx, 1)[0]!;
    const avail = availMap.get(chosen.id)!;
    const legItems: Array<{ itemType: ItemType; quantity: number }> = [];

    for (const itemType of ["blankets", "jackets"] as const) {
      const qty = Math.min(avail[itemType], remaining[itemType]);
      if (qty > 0) {
        legItems.push({ itemType, quantity: qty });
        remaining[itemType] -= qty;
      }
    }

    legs.push({
      collectionPoint: chosen,
      items: legItems,
      totalUnits: bestTotal,
    });
  }

  const totalCoveredUnits = legs.reduce((s, l) => s + l.totalUnits, 0);
  const totalRemainingUncovered = remaining.blankets + remaining.jackets;

  return {
    legs,
    totalCoveredUnits,
    remainingUncoveredByItem: remaining,
    totalRemainingUncovered,
  };
}
