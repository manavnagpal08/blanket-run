import type {
  Claim,
  CollectionPoint,
  InventoryRecord,
  Shelter,
  ShelterRequest,
} from "./types";

/**
 * Clearly labeled fictional sample dataset for Phase 1 demonstration.
 * Includes the PRD core scenario:
 * - "Northside Community Hall (Sample)" with 30 blankets and 5 jackets
 * - "Cedar Street Warming Center (Sample)" requesting 20 blankets and 10 jackets
 * - An urgent, stale (>24h unconfirmed) request to demonstrate Tonight's Coverage warnings.
 */
export const SAMPLE_NOW_ISO = "2026-12-18T18:00:00-05:00";

export const SAMPLE_COLLECTION_POINTS: CollectionPoint[] = [
  {
    id: "cp-sample-northside",
    name: "Northside Community Hall (Sample)",
    areaLabel: "North District · Fictional Demo",
    isSample: true,
    createdAt: "2026-12-16T09:00:00-05:00",
  },
  {
    id: "cp-sample-oakwood",
    name: "Oakwood Library Annex (Sample)",
    areaLabel: "East District · Fictional Demo",
    isSample: true,
    createdAt: "2026-12-16T10:00:00-05:00",
  },
];

export const SAMPLE_INVENTORY: InventoryRecord[] = [
  {
    collectionPointId: "cp-sample-northside",
    itemType: "blankets",
    totalReceived: 30,
    available: 30,
    reserved: 0,
    delivered: 0,
    updatedAt: "2026-12-18T15:00:00-05:00",
  },
  {
    collectionPointId: "cp-sample-northside",
    itemType: "jackets",
    totalReceived: 5,
    available: 5,
    reserved: 0,
    delivered: 0,
    updatedAt: "2026-12-18T15:00:00-05:00",
  },
  {
    collectionPointId: "cp-sample-oakwood",
    itemType: "blankets",
    totalReceived: 18,
    available: 12,
    reserved: 4,
    delivered: 2,
    updatedAt: "2026-12-18T14:30:00-05:00",
  },
  {
    collectionPointId: "cp-sample-oakwood",
    itemType: "jackets",
    totalReceived: 8,
    available: 6,
    reserved: 2,
    delivered: 0,
    updatedAt: "2026-12-18T14:30:00-05:00",
  },
];

export const SAMPLE_SHELTERS: Shelter[] = [
  {
    id: "sh-sample-cedar",
    name: "Cedar Street Warming Center (Sample)",
    areaLabel: "Central Ward · Fictional Demo",
    isSample: true,
    createdAt: "2026-12-16T11:00:00-05:00",
  },
  {
    id: "sh-sample-riverbend",
    name: "Riverbend Overnight Shelter (Sample)",
    areaLabel: "South Ward · Fictional Demo",
    isSample: true,
    createdAt: "2026-12-16T12:00:00-05:00",
  },
  {
    id: "sh-sample-elm",
    name: "Elm Park Family Refuge (Sample)",
    areaLabel: "West Ward · Fictional Demo",
    isSample: true,
    createdAt: "2026-12-17T08:00:00-05:00",
  },
];

export const SAMPLE_REQUESTS: ShelterRequest[] = [
  {
    id: "req-sample-cedar-1",
    shelterId: "sh-sample-cedar",
    priority: "urgent",
    neededBy: "2026-12-18T21:00:00-05:00",
    timezone: "America/New_York",
    // Confirmed 28 hours before SAMPLE_NOW_ISO -> triggers 24h stale warning
    lastConfirmedAt: "2026-12-17T14:00:00-05:00",
    lastConfirmedBy: "Coordinator Demo",
    notes: "Night intake expects 20+ guests; heavy wool blankets preferred.",
    items: [
      { itemType: "blankets", requested: 20, reserved: 0, fulfilled: 0 },
      { itemType: "jackets", requested: 10, reserved: 0, fulfilled: 0 },
    ],
    isSample: true,
    createdAt: "2026-12-17T14:00:00-05:00",
    updatedAt: "2026-12-17T14:00:00-05:00",
  },
  {
    id: "req-sample-riverbend-1",
    shelterId: "sh-sample-riverbend",
    priority: "urgent",
    // Past due relative to SAMPLE_NOW_ISO (17:00 vs 18:00)
    neededBy: "2026-12-18T17:00:00-05:00",
    timezone: "America/New_York",
    lastConfirmedAt: "2026-12-18T16:30:00-05:00",
    lastConfirmedBy: "Coordinator Demo",
    notes: "4 blankets already reserved by a volunteer; 2 delivered earlier.",
    items: [
      { itemType: "blankets", requested: 14, reserved: 4, fulfilled: 2 },
      { itemType: "jackets", requested: 6, reserved: 2, fulfilled: 0 },
    ],
    isSample: true,
    createdAt: "2026-12-18T09:00:00-05:00",
    updatedAt: "2026-12-18T16:30:00-05:00",
  },
  {
    id: "req-sample-elm-1",
    shelterId: "sh-sample-elm",
    priority: "normal",
    neededBy: "2026-12-19T10:00:00-05:00",
    timezone: "America/New_York",
    lastConfirmedAt: "2026-12-18T13:00:00-05:00",
    lastConfirmedBy: "Coordinator Demo",
    notes: "Morning restock for weekend intake.",
    items: [
      { itemType: "blankets", requested: 10, reserved: 0, fulfilled: 0 },
      { itemType: "jackets", requested: 4, reserved: 0, fulfilled: 0 },
    ],
    isSample: true,
    createdAt: "2026-12-18T13:00:00-05:00",
    updatedAt: "2026-12-18T13:00:00-05:00",
  },
];

export const SAMPLE_CLAIMS: Claim[] = [
  {
    id: "claim-sample-1",
    collectionPointId: "cp-sample-oakwood",
    shelterId: "sh-sample-riverbend",
    requestId: "req-sample-riverbend-1",
    volunteerLabel: "Volunteer A (Sample)",
    status: "PICKED_UP",
    lines: [
      { itemType: "blankets", quantity: 4 },
      { itemType: "jackets", quantity: 2 },
    ],
    idempotencyKey: "sample-idem-claim-1",
    statusHistory: [
      {
        status: "CLAIMED",
        at: "2026-12-18T14:00:00-05:00",
        actor: "Volunteer A (Sample)",
      },
      {
        status: "PICKED_UP",
        at: "2026-12-18T15:10:00-05:00",
        actor: "Volunteer A (Sample)",
      },
    ],
    isSample: true,
    createdAt: "2026-12-18T14:00:00-05:00",
    updatedAt: "2026-12-18T15:10:00-05:00",
  },
];
