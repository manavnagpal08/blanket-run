import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { CollectionPoint, InventoryRecord, ItemType, Shelter } from "@/lib/types";
import { getDynamoDocClient } from "./client";
import {
  assertOrgScopeRequired,
  matchesExpectedOrg,
  resolveStoredOrg,
} from "./tenant-scope";

export const GSI1_INDEX_NAME = "GSI1";
export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 200;

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
}

export function parsePaginationLimit(
  raw: string | null | undefined,
  defaultLimit = DEFAULT_PAGE_LIMIT,
  maxLimit = MAX_PAGE_LIMIT
): number {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return defaultLimit;
  }
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error("INVALID_INPUT: Pagination limit must be a positive integer.");
  }
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value < 1 || value > maxLimit) {
    throw new Error(`INVALID_INPUT: Pagination limit must be between 1 and ${maxLimit}.`);
  }
  return value;
}

export function encodePageCursor(
  key: Record<string, unknown> | undefined,
  orgId?: string
): string | null {
  if (!key) return null;
  const payload = orgId ? { k: key, o: orgId } : { k: key };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodePageCursor(
  token: string | null | undefined,
  expectedOrgId?: string
): Record<string, unknown> | undefined {
  if (!token) return undefined;
  if (token.length > 2048) {
    throw new Error("INVALID_INPUT: Invalid pagination cursor.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    throw new Error("INVALID_INPUT: Invalid pagination cursor.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("INVALID_INPUT: Invalid pagination cursor.");
  }
  const envelope = parsed as { k?: unknown; o?: unknown };
  if (expectedOrgId && envelope.o !== expectedOrgId) {
    throw new Error("FORBIDDEN: Pagination cursor does not match organization scope.");
  }
  if (!envelope.k || typeof envelope.k !== "object" || Array.isArray(envelope.k)) {
    throw new Error("INVALID_INPUT: Invalid pagination cursor.");
  }
  return envelope.k as Record<string, unknown>;
}

/**
 * Paginated Query against the existing GSI1 (`GSI1PK = ORG#<orgId>`).
 * Enforces organisation scope both in the key condition and in post-read validation.
 */
export async function queryOrgGsi1Page(params: {
  tableName: string;
  orgId: string;
  skPrefix?: string;
  limit?: number;
  cursor?: string | null;
  projectionExpression?: string;
  expressionAttributeNames?: Record<string, string>;
  scanIndexForward?: boolean;
}): Promise<PaginatedResult<Record<string, unknown>>> {
  assertOrgScopeRequired(params.orgId);
  const limit = Math.max(
    1,
    Math.min(MAX_PAGE_LIMIT, Math.floor(params.limit ?? DEFAULT_PAGE_LIMIT))
  );
  const exclusiveStartKey = decodePageCursor(params.cursor, params.orgId);
  const values: Record<string, unknown> = { ":pk": `ORG#${params.orgId}` };
  let keyCondition = "GSI1PK = :pk";
  if (params.skPrefix) {
    keyCondition += " AND begins_with(GSI1SK, :prefix)";
    values[":prefix"] = params.skPrefix;
  }

  const res = await getDynamoDocClient().send(
    new QueryCommand({
      TableName: params.tableName,
      IndexName: GSI1_INDEX_NAME,
      KeyConditionExpression: keyCondition,
      ExpressionAttributeValues: values,
      ...(params.projectionExpression
        ? { ProjectionExpression: params.projectionExpression }
        : {}),
      ...(params.expressionAttributeNames
        ? { ExpressionAttributeNames: params.expressionAttributeNames }
        : {}),
      ...(params.scanIndexForward !== undefined
        ? { ScanIndexForward: params.scanIndexForward }
        : {}),
      Limit: limit,
      ExclusiveStartKey: exclusiveStartKey,
    })
  );

  const items = (res.Items ?? []).filter((item) =>
    matchesExpectedOrg(item.orgId, params.orgId)
  );
  return {
    items,
    nextCursor: encodePageCursor(res.LastEvaluatedKey, params.orgId),
  };
}

/**
 * Paginated Query for org collection points via existing GSI1.
 * All COLLECTION_POINT records already populate GSI1PK/GSI1SK.
 */
export async function queryOrgCollectionPointsPage(
  tableName: string,
  orgId: string,
  options: { limit?: number; cursor?: string | null } = {}
): Promise<PaginatedResult<CollectionPoint>> {
  const page = await queryOrgGsi1Page({
    tableName,
    orgId,
    skPrefix: "COLLECTION_POINT#",
    limit: options.limit,
    cursor: options.cursor,
    projectionExpression: "#id, orgId, #name, areaLabel, createdAt",
    expressionAttributeNames: { "#id": "id", "#name": "name" },
  });
  return {
    items: page.items.map((item) => ({
      id: item.id as string,
      orgId: resolveStoredOrg(item.orgId) ?? undefined,
      name: item.name as string,
      areaLabel: item.areaLabel as string,
      isSample: false,
      createdAt: item.createdAt as string,
    })),
    nextCursor: page.nextCursor,
  };
}

/**
 * Paginated Query for org shelters via existing GSI1.
 * All SHELTER records already populate GSI1PK/GSI1SK.
 */
export async function queryOrgSheltersPage(
  tableName: string,
  orgId: string,
  options: { limit?: number; cursor?: string | null } = {}
): Promise<PaginatedResult<Shelter>> {
  const page = await queryOrgGsi1Page({
    tableName,
    orgId,
    skPrefix: "SHELTER#",
    limit: options.limit,
    cursor: options.cursor,
    projectionExpression: "#id, orgId, #name, areaLabel, createdAt",
    expressionAttributeNames: { "#id": "id", "#name": "name" },
  });
  return {
    items: page.items.map((item) => ({
      id: item.id as string,
      orgId: resolveStoredOrg(item.orgId) ?? undefined,
      name: item.name as string,
      areaLabel: item.areaLabel as string,
      isSample: false,
      createdAt: item.createdAt as string,
    })),
    nextCursor: page.nextCursor,
  };
}

/**
 * Paginated base-table Query for inventory records within a single collection point partition.
 * Avoids scanning the entire table when inspecting one collection point's stock.
 */
export async function queryCollectionPointInventoryPage(params: {
  tableName: string;
  collectionPointId: string;
  orgId: string;
  limit?: number;
  cursor?: string | null;
}): Promise<PaginatedResult<InventoryRecord>> {
  assertOrgScopeRequired(params.orgId);
  const limit = Math.max(
    1,
    Math.min(MAX_PAGE_LIMIT, Math.floor(params.limit ?? DEFAULT_PAGE_LIMIT))
  );
  const exclusiveStartKey = decodePageCursor(params.cursor, params.orgId);

  const res = await getDynamoDocClient().send(
    new QueryCommand({
      TableName: params.tableName,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: {
        ":pk": `COLLECTION_POINT#${params.collectionPointId}`,
        ":prefix": "INVENTORY#",
      },
      ProjectionExpression:
        "collectionPointId, orgId, itemType, totalReceived, writtenOff, available, reserved, delivered, conditionNote, updatedAt",
      ConsistentRead: true,
      Limit: limit,
      ExclusiveStartKey: exclusiveStartKey,
    })
  );

  const items: InventoryRecord[] = (res.Items ?? [])
    .filter((item) => matchesExpectedOrg(item.orgId, params.orgId))
    .map((item) => ({
      collectionPointId: item.collectionPointId as string,
      itemType: item.itemType as ItemType,
      totalReceived: item.totalReceived as number,
      writtenOff: (item.writtenOff as number | undefined) ?? 0,
      available: item.available as number,
      reserved: item.reserved as number,
      delivered: item.delivered as number,
      conditionNote: item.conditionNote as string | undefined,
      updatedAt: item.updatedAt as string,
    }));

  return {
    items,
    nextCursor: encodePageCursor(res.LastEvaluatedKey, params.orgId),
  };
}
