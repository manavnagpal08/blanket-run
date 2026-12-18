export const ITEM_TYPES = ["blankets", "jackets"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const REQUEST_PRIORITIES = ["urgent", "normal"] as const;
export type RequestPriority = (typeof REQUEST_PRIORITIES)[number];

export const CLAIM_STATUSES = [
  "CLAIMED",
  "PICKED_UP",
  "DELIVERED",
  "CANCELLED",
  "RECONCILED",
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export interface CollectionPoint {
  id: string;
  orgId?: string;
  name: string;
  areaLabel: string;
  isSample: boolean;
  createdAt: string;
}

export interface InventoryRecord {
  collectionPointId: string;
  itemType: ItemType;
  totalReceived: number;
  writtenOff?: number;
  available: number;
  reserved: number;
  delivered: number;
  conditionNote?: string;
  updatedAt: string;
}

export interface Shelter {
  id: string;
  orgId?: string;
  name: string;
  areaLabel: string;
  isSample: boolean;
  createdAt: string;
}

export interface RequestItemLine {
  itemType: ItemType;
  requested: number;
  reserved: number;
  fulfilled: number;
}

export interface PendingNeedChange {
  itemType: ItemType;
  proposedRequested: number;
  committedQuantity: number;
  hasPickedUpClaim: boolean;
  reason: string;
  requestedAt: string;
  requestedBy: string;
}

export interface ShelterRequest {
  id: string;
  orgId?: string;
  shelterId: string;
  priority: RequestPriority;
  neededBy: string;
  timezone: string;
  lastConfirmedAt: string;
  lastConfirmedBy: string;
  notes?: string;
  items: RequestItemLine[];
  pendingNeedChanges?: Partial<Record<ItemType, PendingNeedChange>>;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClaimLine {
  itemType: ItemType;
  quantity: number;
}

export interface ClaimStatusEvent {
  status: ClaimStatus;
  at: string;
  actor: string;
}

export interface DeliveryAcknowledgement {
  acknowledgedByLabel: string;
  note?: string;
  recordedAt: string;
  recordedBy: string;
  selfReported: true;
}

export interface Claim {
  reconciliation?: { at: string; actor: string; lines: Array<{ itemType: ItemType; returned: number; lost: number }> };
  ownerSub?: string;
  receivedQuantities?: Partial<Record<ItemType, number>>;
  receiptHistory?: Array<{ at: string; actor: string; lines: ClaimLine[]; discrepancy: string; operationId: string; selfReported: boolean }>;
  receipt?: { recordedAt: string; recordedBy: string; type: "SELF_REPORTED_FULL"; lines: ClaimLine[] };
  id: string;
  orgId?: string;
  collectionPointId: string;
  shelterId: string;
  requestId: string;
  volunteerUserId?: string;
  volunteerLabel: string;
  status: ClaimStatus;
  lines: ClaimLine[];
  idempotencyKey: string;
  statusHistory: ClaimStatusEvent[];
  deliveryAcknowledgement?: DeliveryAcknowledgement;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ItemCoverageDetail {
  itemType: ItemType;
  requested: number;
  reserved: number;
  fulfilled: number;
  outstanding: number;
  availableAtPoint: number;
  suggestedCover: number;
  shortageAtPoint: number;
}

export interface CollectionPointCoverage {
  collectionPoint: CollectionPoint;
  items: ItemCoverageDetail[];
  totalCoveredUnits: number;
  totalShortageUnits: number;
}

export interface RankedCoverageItem {
  rank: number;
  request: ShelterRequest;
  shelter: Shelter;
  isStale: boolean;
  hoursSinceConfirmed: number;
  isPastDue: boolean;
  orderReason: string;
  totals: {
    requested: number;
    reserved: number;
    fulfilled: number;
    outstanding: number;
  };
  recommendedPoint: CollectionPointCoverage | null;
  allPointCoverages: CollectionPointCoverage[];
}
