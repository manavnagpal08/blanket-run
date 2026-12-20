import { z } from "zod";
import {
  CLAIM_STATUSES,
  ITEM_TYPES,
  REQUEST_PRIORITIES,
  type InventoryRecord,
  type RequestItemLine,
} from "./types";

export const positiveIntSchema = z
  .number()
  .int("Quantity must be a whole number")
  .positive("Quantity must be greater than zero")
  .max(100_000, "Quantity exceeds maximum allowed bound");

export const nonNegativeIntSchema = z
  .number()
  .int("Quantity must be a whole number")
  .min(0, "Quantity cannot be negative")
  .max(100_000, "Quantity exceeds maximum allowed bound");

export const itemTypeSchema = z.enum(ITEM_TYPES);
export const prioritySchema = z.enum(REQUEST_PRIORITIES);
export const claimStatusSchema = z.enum(CLAIM_STATUSES);

export const isoTimestampSchema = z.iso.datetime({
  offset: true,
  error: "Use a valid ISO-8601 date and time with a timezone offset",
});

export const createCollectionPointSchema = z.object({
  name: z.string().trim().min(2).max(120),
  areaLabel: z.string().trim().min(2).max(120),
});

export const createShelterSchema = z.object({
  name: z.string().trim().min(2).max(120),
  areaLabel: z.string().trim().min(2).max(120),
});

export const inventoryUpdateSchema = z.object({
  collectionPointId: z.string().trim().min(1).max(80),
  itemType: itemTypeSchema,
  quantityDelta: positiveIntSchema,
  conditionNote: z.string().trim().max(120).optional(),
});

export const inventoryWriteOffSchema = z.object({
  collectionPointId: z.string().trim().min(1).max(80),
  itemType: itemTypeSchema,
  quantity: positiveIntSchema,
  reason: z.string().trim().min(3).max(160),
});

export const createRequestSchema = z.object({
  shelterId: z.string().trim().min(1).max(80),
  priority: prioritySchema,
  neededBy: isoTimestampSchema,
  timezone: z.string().trim().min(2).max(64).refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Select a valid time zone"),
  notes: z.string().trim().max(300).optional(),
  items: z
    .array(
      z.object({
        itemType: itemTypeSchema,
        requested: positiveIntSchema,
      })
    )
    .min(1, "At least one item is required")
    .max(ITEM_TYPES.length)
    .refine(
      (items) => new Set(items.map((item) => item.itemType)).size === items.length,
      { message: "Duplicate item types are not allowed in a single request" }
    ),
});

export const createClaimSchema = z.object({
  collectionPointId: z.string().trim().min(1).max(80),
  shelterId: z.string().trim().min(1).max(80),
  requestId: z.string().trim().min(1).max(80),
  volunteerLabel: z.string().trim().min(1).max(80).default("Volunteer (Local Demo)"),
  idempotencyKey: z.string().trim().min(8).max(128),
  lines: z
    .array(
      z.object({
        itemType: itemTypeSchema,
        quantity: positiveIntSchema,
      })
    )
    .min(1, "At least one item line is required")
    .max(ITEM_TYPES.length)
    .refine(
      (lines) => new Set(lines.map((l) => l.itemType)).size === lines.length,
      { message: "Duplicate item types are not allowed in a single claim" }
    ),
});

export const claimTransitionSchema = z.object({
  targetStatus: z.enum(["PICKED_UP", "DELIVERED", "CANCELLED"]),
  actor: z.string().trim().min(1).max(80).default("Coordinator (Local Demo)"),
  acknowledgedByLabel: z.string().trim().min(1).max(80).optional(),
  acknowledgementNote: z.string().trim().max(240).optional(),
});

export const proposeRequestChangeSchema = z.object({
  itemType: itemTypeSchema,
  proposedRequested: nonNegativeIntSchema,
  actor: z.string().trim().min(1).max(80).default("Coordinator (Local Demo)"),
});

export function assertInventoryInvariant(record: InventoryRecord): void {
  const { available, reserved, delivered, totalReceived } = record;
  const writtenOff = record.writtenOff ?? 0;
  if (
    !Number.isInteger(available) ||
    !Number.isInteger(reserved) ||
    !Number.isInteger(delivered) ||
    !Number.isInteger(totalReceived) || !Number.isInteger(writtenOff)
  ) {
    throw new Error("Inventory quantities must be integers.");
  }
  if (available < 0 || reserved < 0 || delivered < 0 || totalReceived < 0 || writtenOff < 0) {
    throw new Error("Inventory quantities cannot be negative.");
  }
  if (available + reserved + delivered + writtenOff !== totalReceived) {
    throw new Error(
      `Inventory invariant violated: ${available} + ${reserved} + ${delivered} !== ${totalReceived}`
    );
  }
}

export function getOutstandingQuantity(line: RequestItemLine): number {
  return line.requested - line.reserved - line.fulfilled;
}

export function assertRequestLineInvariant(line: RequestItemLine): void {
  const { requested, reserved, fulfilled } = line;
  if (
    !Number.isInteger(requested) ||
    !Number.isInteger(reserved) ||
    !Number.isInteger(fulfilled)
  ) {
    throw new Error("Request quantities must be integers.");
  }
  if (requested < 0 || reserved < 0 || fulfilled < 0) {
    throw new Error("Request quantities cannot be negative.");
  }
  if (reserved + fulfilled > requested) {
    throw new Error(
      `Request invariant violated: reserved (${reserved}) + fulfilled (${fulfilled}) > requested (${requested})`
    );
  }
}
