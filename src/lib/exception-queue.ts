import type {
  Claim,
  PendingNeedChange,
  Shelter,
  ShelterRequest,
} from "./types";

export interface ExceptionQueueItem {
  request: ShelterRequest;
  shelter: Shelter | undefined;
  pending: PendingNeedChange;
  currentRequested: number;
  reserved: number;
  fulfilled: number;
  affectedClaims: Claim[];
}

export function buildExceptionQueue(
  requests: ShelterRequest[],
  shelters: Shelter[],
  claims: Claim[],
): ExceptionQueueItem[] {
  const items: ExceptionQueueItem[] = [];
  for (const request of requests) {
    for (const pending of Object.values(request.pendingNeedChanges ?? {})) {
      if (!pending) continue;
      const line = request.items.find(
        (item) => item.itemType === pending.itemType,
      );
      items.push({
        request,
        shelter: shelters.find((shelter) => shelter.id === request.shelterId),
        pending,
        currentRequested: line?.requested ?? 0,
        reserved: line?.reserved ?? 0,
        fulfilled: line?.fulfilled ?? 0,
        affectedClaims: claims.filter(
          (claim) =>
            claim.requestId === request.id &&
            (claim.status === "CLAIMED" || claim.status === "PICKED_UP") &&
            claim.lines.some(
              (item) => item.itemType === pending.itemType && item.quantity > 0,
            ),
        ),
      });
    }
  }
  return items.sort(
    (a, b) =>
      Date.parse(a.pending.requestedAt) - Date.parse(b.pending.requestedAt),
  );
}
