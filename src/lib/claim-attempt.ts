import type { ClaimLine } from "./types";

type ClaimPayload = { viewerSubject: string; collectionPointId: string; shelterId: string; requestId: string; lines: ClaimLine[] };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Reuse an uncertain claim attempt across retries and reloads in the same tab. */
export function claimAttemptSlot(payload: ClaimPayload): string {
  const lines = [...payload.lines].sort((a, b) => a.itemType.localeCompare(b.itemType));
  return `blanket-run:claim:${JSON.stringify({ viewerSubject: payload.viewerSubject, collectionPointId: payload.collectionPointId, shelterId: payload.shelterId, requestId: payload.requestId, lines })}`;
}

export function getClaimAttemptId(store: Store, slot: string, create: () => string): string {
  const existing = store.getItem(slot);
  if (existing) return existing;
  const id = create();
  store.setItem(slot, id);
  return id;
}
