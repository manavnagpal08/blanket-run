import { createHash, randomUUID } from "node:crypto";
import {
  GetCommand,
  PutCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type {
  Claim,
  ClaimLine,
  ClaimStatus,
  ClaimStatusEvent,
  CollectionPoint,
  InventoryRecord,
  ItemType,
  PendingNeedChange,
  RequestItemLine,
  RequestPriority,
  Shelter,
  ShelterRequest,
} from "@/lib/types";
import { getDynamoDocClient, getTableName } from "./client";
import { loadClaimsForRequest, loadRequestItems } from "./request-data";
import {
  assertIdempotencyNotExpired,
  assertItemBelongsToOrg,
  assertOrgScopeRequired,
  idempotencyExpiresAt,
  isStrictOrgMode,
  matchesExpectedOrg,
  orgConditionClause,
  resolveStoredOrg,
} from "./tenant-scope";
import {
  extractTransactionCancellationCodes,
  logEvent,
} from "@/lib/observability/logger";

export interface AuditEvent {
  at: string;
  actor: string;
  action: string;
  detail?: string;
}

export type DashboardEntityType =
  | "COLLECTION_POINT"
  | "INVENTORY"
  | "SHELTER"
  | "REQUEST"
  | "REQUEST_ITEM"
  | "CLAIM";

export interface DashboardReadOptions {
  entityTypes?: DashboardEntityType[];
  includeAuditEvents?: boolean;
  includeClaimHistory?: boolean;
}

const ALL_DASHBOARD_ENTITY_TYPES: DashboardEntityType[] = [
  "COLLECTION_POINT",
  "INVENTORY",
  "SHELTER",
  "REQUEST",
  "REQUEST_ITEM",
  "CLAIM",
];

function buildDashboardProjection(
  entityTypes: Set<DashboardEntityType>,
  includeAuditTrail: boolean,
  includeClaimHistory: boolean
): {
  projectionExpression: string;
  expressionAttributeNames: Record<string, string>;
} {
  const attrs = new Set<string>(["entityType", "orgId", "createdAt", "updatedAt"]);
  const names: Record<string, string> = {};
  const add = (attr: string) => {
    if (["id", "name", "status", "timezone", "notes", "priority", "lines"].includes(attr)) {
      names[`#${attr}`] = attr;
      attrs.add(`#${attr}`);
    } else {
      attrs.add(attr);
    }
  };

  if (entityTypes.has("COLLECTION_POINT") || entityTypes.has("SHELTER")) {
    add("id");
    add("name");
    add("areaLabel");
  }
  if (entityTypes.has("INVENTORY")) {
    add("collectionPointId");
    add("itemType");
    add("totalReceived");
    add("writtenOff");
    add("available");
    add("reserved");
    add("delivered");
    add("conditionNote");
  }
  if (entityTypes.has("REQUEST")) {
    add("id");
    add("shelterId");
    add("priority");
    add("neededBy");
    add("timezone");
    add("lastConfirmedAt");
    add("lastConfirmedBy");
    add("notes");
    add("pendingNeedChanges");
    if (includeAuditTrail) add("auditTrail");
  }
  if (entityTypes.has("REQUEST_ITEM")) {
    add("requestId");
    add("itemType");
    add("requested");
    add("reserved");
    add("fulfilled");
  }
  if (entityTypes.has("CLAIM")) {
    add("id");
    add("collectionPointId");
    add("shelterId");
    add("requestId");
    add("volunteerLabel");
    add("ownerSub");
    add("reconciliation");
    add("receivedQuantities");
    add("receiptHistory");
    add("receipt");
    add("deliveryAcknowledgement");
    add("status");
    add("lines");
    add("idempotencyKey");
    if (includeClaimHistory) add("statusHistory");
  }

  return {
    projectionExpression: [...attrs].join(", "),
    expressionAttributeNames: names,
  };
}

export async function listLiveDashboardData(
  tableName = getTableName(),
  scope?: { orgId: string; role: "coordinator" | "volunteer"; userId: string },
  options: DashboardReadOptions = {}
): Promise<{
  collectionPoints: CollectionPoint[];
  inventory: InventoryRecord[];
  shelters: Shelter[];
  requests: ShelterRequest[];
  claims: Claim[];
  auditEvents: AuditEvent[];
}> {
  if (isStrictOrgMode() && !scope) {
    throw new Error("FORBIDDEN: Organization scope required.");
  }
  if (scope) {
    assertOrgScopeRequired(scope.orgId);
  }
  const selectedTypes = new Set<DashboardEntityType>(
    options.entityTypes && options.entityTypes.length > 0
      ? options.entityTypes
      : ALL_DASHBOARD_ENTITY_TYPES
  );
  const includeAuditEvents =
    options.includeAuditEvents ?? scope?.role === "coordinator";
  const includeClaimHistory = options.includeClaimHistory ?? true;
  const includeAuditTrail = includeAuditEvents && selectedTypes.has("REQUEST");
  const { projectionExpression, expressionAttributeNames } =
    buildDashboardProjection(
      selectedTypes,
      includeAuditTrail,
      includeClaimHistory || includeAuditEvents
    );

  const filterValues: Record<string, unknown> = {};
  const etPlaceholders = [...selectedTypes].map((et, i) => {
    filterValues[`:et${i}`] = et;
    return `:et${i}`;
  });
  let filterExpression = `entityType IN (${etPlaceholders.join(", ")})`;
  if (scope) {
    filterExpression += " AND (attribute_not_exists(orgId) OR orgId = :scopeOrg)";
    filterValues[":scopeOrg"] = scope.orgId;
  }

  const doc = getDynamoDocClient();
  const items: Record<string, unknown>[] = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;

  do {
    const res = await doc.send(
      new ScanCommand({
        TableName: tableName,
        FilterExpression: filterExpression,
        ProjectionExpression: projectionExpression,
        ...(Object.keys(expressionAttributeNames).length > 0
          ? { ExpressionAttributeNames: expressionAttributeNames }
          : {}),
        ExpressionAttributeValues: filterValues,
        ExclusiveStartKey: exclusiveStartKey,
      })
    );
    if (res.Items) {
      items.push(...res.Items);
    }
    exclusiveStartKey = res.LastEvaluatedKey;
  } while (exclusiveStartKey);

  const collectionPoints: CollectionPoint[] = [];
  const inventory: InventoryRecord[] = [];
  const claims: Claim[] = [];
  const shelters: Shelter[] = [];
  const requestHeaders = new Map<string, Omit<ShelterRequest, "items">>();
  const requestLinesByReqId = new Map<string, RequestItemLine[]>();
  const auditEvents: AuditEvent[] = [];

  const matchesScopeOrg = (itemOrg: unknown) =>
    !scope ? !isStrictOrgMode() || resolveStoredOrg(itemOrg) !== null : matchesExpectedOrg(itemOrg, scope.orgId);

  for (const item of items) {
    const entityType = item.entityType as string | undefined;
    if (entityType === "COLLECTION_POINT") {
      if (!selectedTypes.has("COLLECTION_POINT")) continue;
      if (!matchesScopeOrg(item.orgId)) continue;
      collectionPoints.push({
        id: item.id as string,
        orgId: resolveStoredOrg(item.orgId) ?? undefined,
        name: item.name as string,
        areaLabel: item.areaLabel as string,
        isSample: false,
        createdAt: item.createdAt as string,
      });
    } else if (entityType === "INVENTORY") {
      if (!selectedTypes.has("INVENTORY")) continue;
      if (scope && item.orgId !== undefined && !matchesScopeOrg(item.orgId)) continue;
      inventory.push({
        collectionPointId: item.collectionPointId as string,
        itemType: item.itemType as ItemType,
        totalReceived: item.totalReceived as number,
        writtenOff: (item.writtenOff as number | undefined) ?? 0,
        available: item.available as number,
        reserved: item.reserved as number,
        delivered: item.delivered as number,
        conditionNote: item.conditionNote as string | undefined,
        updatedAt: item.updatedAt as string,
      });
    } else if (entityType === "SHELTER") {
      if (!selectedTypes.has("SHELTER")) continue;
      if (!matchesScopeOrg(item.orgId)) continue;
      shelters.push({
        id: item.id as string,
        orgId: resolveStoredOrg(item.orgId) ?? undefined,
        name: item.name as string,
        areaLabel: item.areaLabel as string,
        isSample: false,
        createdAt: item.createdAt as string,
      });
    } else if (entityType === "REQUEST") {
      if (!selectedTypes.has("REQUEST")) continue;
      if (!matchesScopeOrg(item.orgId)) continue;
      requestHeaders.set(item.id as string, {
        id: item.id as string,
        orgId: resolveStoredOrg(item.orgId) ?? undefined,
        shelterId: item.shelterId as string,
        priority: item.priority as RequestPriority,
        neededBy: item.neededBy as string,
        timezone: item.timezone as string,
        lastConfirmedAt: item.lastConfirmedAt as string,
        lastConfirmedBy: item.lastConfirmedBy as string,
        notes: item.notes as string | undefined,
        pendingNeedChanges: item.pendingNeedChanges as
          | Partial<Record<ItemType, PendingNeedChange>>
          | undefined,
        isSample: false,
        createdAt: item.createdAt as string,
        updatedAt: item.updatedAt as string,
      });
      if (includeAuditEvents && Array.isArray(item.auditTrail)) {
        for (const ev of item.auditTrail as AuditEvent[]) {
          auditEvents.push(ev);
        }
      }
    } else if (entityType === "REQUEST_ITEM") {
      if (!selectedTypes.has("REQUEST_ITEM")) continue;
      if (scope && item.orgId !== undefined && !matchesScopeOrg(item.orgId)) continue;
      const reqId = item.requestId as string;
      const lines = requestLinesByReqId.get(reqId) ?? [];
      lines.push({
        itemType: item.itemType as ItemType,
        requested: item.requested as number,
        reserved: item.reserved as number,
        fulfilled: item.fulfilled as number,
      });
      requestLinesByReqId.set(reqId, lines);
    } else if (entityType === "CLAIM") {
      if (!selectedTypes.has("CLAIM")) continue;
      if (!matchesScopeOrg(item.orgId)) continue;
      if (scope?.role === "volunteer" && item.ownerSub !== scope.userId) {
        continue;
      }
      const claimObj: Claim = {
        id: item.id as string,
        orgId: resolveStoredOrg(item.orgId) ?? undefined,
        collectionPointId: item.collectionPointId as string,
        shelterId: item.shelterId as string,
        requestId: item.requestId as string,
        volunteerLabel: item.volunteerLabel as string,
        ownerSub: item.ownerSub as string | undefined,
        reconciliation: item.reconciliation as Claim["reconciliation"],
        receivedQuantities: item.receivedQuantities as Claim["receivedQuantities"],
        receiptHistory: item.receiptHistory as Claim["receiptHistory"],
        receipt: item.receipt as Claim["receipt"],
        deliveryAcknowledgement:
          item.deliveryAcknowledgement as Claim["deliveryAcknowledgement"],
        status: item.status as ClaimStatus,
        lines: item.lines as ClaimLine[],
        idempotencyKey: item.idempotencyKey as string,
        statusHistory: (item.statusHistory as ClaimStatusEvent[] | undefined) ?? [],
        isSample: false,
        createdAt: item.createdAt as string,
        updatedAt: item.updatedAt as string,
      };
      claims.push(claimObj);
      if (includeAuditEvents) {
        for (const sh of claimObj.statusHistory ?? []) {
          auditEvents.push({
            at: sh.at,
            actor: sh.actor,
            action: `CLAIM_${sh.status}`,
            detail: claimObj.lines
              .map((l) => `${l.quantity} ${l.itemType}`)
              .join(", "),
          });
        }
      }
    }
  }

  const allowedPointIds = new Set(collectionPoints.map((cp) => cp.id));
  const scopedInventory = scope
    ? inventory.filter((inv) => allowedPointIds.has(inv.collectionPointId))
    : inventory;

  const requests: ShelterRequest[] = [];
  for (const [id, header] of requestHeaders.entries()) {
    requests.push({
      ...header,
      items: requestLinesByReqId.get(id) ?? [],
    });
  }

  collectionPoints.sort((a, b) => a.name.localeCompare(b.name));
  shelters.sort((a, b) => a.name.localeCompare(b.name));
  claims.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  auditEvents.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return {
    collectionPoints,
    inventory: scopedInventory,
    shelters,
    requests,
    claims,
    auditEvents: auditEvents.slice(0, 30),
  };
}

export async function createCollectionPoint(
  input: { name: string; areaLabel: string; orgId?: string },
  tableName = getTableName()
): Promise<CollectionPoint> {
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  const now = new Date().toISOString();
  const record: CollectionPoint = {
    id: `cp-${randomUUID()}`,
    orgId: input.orgId ?? "org-north",
    name: input.name,
    areaLabel: input.areaLabel,
    isSample: false,
    createdAt: now,
  };

  await doc.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        PK: `COLLECTION_POINT#${record.id}`,
        SK: "METADATA",
        GSI1PK: `ORG#${record.orgId}`,
        GSI1SK: `COLLECTION_POINT#${record.id}`,
        entityType: "COLLECTION_POINT",
        ...record,
      },
      ConditionExpression: "attribute_not_exists(PK)",
    })
  );

  return record;
}

export async function createShelter(
  input: { name: string; areaLabel: string; orgId?: string },
  tableName = getTableName()
): Promise<Shelter> {
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  const now = new Date().toISOString();
  const record: Shelter = {
    id: `sh-${randomUUID()}`,
    orgId: input.orgId ?? "org-north",
    name: input.name,
    areaLabel: input.areaLabel,
    isSample: false,
    createdAt: now,
  };

  await doc.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        PK: `SHELTER#${record.id}`,
        SK: "METADATA",
        GSI1PK: `ORG#${record.orgId}`,
        GSI1SK: `SHELTER#${record.id}`,
        entityType: "SHELTER",
        ...record,
      },
      ConditionExpression: "attribute_not_exists(PK)",
    })
  );

  return record;
}

export async function addInventoryStock(
  input: {
    collectionPointId: string;
    itemType: ItemType;
    quantityDelta: number;
    conditionNote?: string;
    orgId?: string;
  },
  tableName = getTableName()
): Promise<InventoryRecord> {
  if (!Number.isSafeInteger(input.quantityDelta) || input.quantityDelta <= 0) {
    throw new Error("INVALID_INPUT: Stock quantityDelta must be a positive integer.");
  }
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  const now = new Date().toISOString();

  // Verify collection point exists and belongs to caller's organization
  const cpRes = await doc.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `COLLECTION_POINT#${input.collectionPointId}`, SK: "METADATA" },
      ProjectionExpression: "PK, orgId",
      ConsistentRead: true,
    })
  );
  if (!cpRes.Item) {
    throw new Error("NOT_FOUND: Collection point does not exist.");
  }
  assertItemBelongsToOrg(cpRes.Item.orgId, input.orgId, "collection point");
  const ownerOrg = resolveStoredOrg(cpRes.Item.orgId) ?? input.orgId;

  const res = await doc.send(
    new UpdateCommand({
      TableName: tableName,
      Key: {
        PK: `COLLECTION_POINT#${input.collectionPointId}`,
        SK: `INVENTORY#${input.itemType}`,
      },
      UpdateExpression:
        "SET entityType = if_not_exists(entityType, :et), " +
        "collectionPointId = if_not_exists(collectionPointId, :cpId), " +
        "itemType = if_not_exists(itemType, :itemType), " +
        (ownerOrg
          ? "orgId = if_not_exists(orgId, :ownerOrg), GSI1PK = if_not_exists(GSI1PK, :gsi1pk), GSI1SK = if_not_exists(GSI1SK, :gsi1sk), "
          : "") +
        "totalReceived = if_not_exists(totalReceived, :zero) + :delta, " +
        "available = if_not_exists(available, :zero) + :delta, " +
        "reserved = if_not_exists(reserved, :zero), " +
        "delivered = if_not_exists(delivered, :zero), " +
        "updatedAt = :now" +
        (input.conditionNote ? ", conditionNote = :note" : ""),
      ...(input.orgId
        ? {
            ConditionExpression:
              "attribute_not_exists(orgId) OR orgId = :expectedOrgId",
          }
        : {}),
      ExpressionAttributeValues: {
        ":et": "INVENTORY",
        ":cpId": input.collectionPointId,
        ":itemType": input.itemType,
        ...(ownerOrg
          ? {
              ":ownerOrg": ownerOrg,
              ":gsi1pk": `ORG#${ownerOrg}`,
              ":gsi1sk": `INVENTORY#${input.collectionPointId}#${input.itemType}`,
            }
          : {}),
        ...(input.orgId ? { ":expectedOrgId": input.orgId } : {}),
        ":zero": 0,
        ":delta": input.quantityDelta,
        ":now": now,
        ...(input.conditionNote ? { ":note": input.conditionNote } : {}),
      },
      ReturnValues: "ALL_NEW",
    })
  );

  const attrs = res.Attributes!;
  return {
    collectionPointId: attrs.collectionPointId as string,
    itemType: attrs.itemType as ItemType,
    totalReceived: attrs.totalReceived as number,
    writtenOff: (attrs.writtenOff as number | undefined) ?? 0,
    available: attrs.available as number,
    reserved: attrs.reserved as number,
    delivered: attrs.delivered as number,
    conditionNote: attrs.conditionNote as string | undefined,
    updatedAt: attrs.updatedAt as string,
  };
}

export async function writeOffInventoryStock(
  input: {
    collectionPointId: string;
    itemType: ItemType;
    quantity: number;
    reason: string;
    orgId?: string;
    actor?: string;
  },
  tableName = getTableName()
): Promise<InventoryRecord> {
  if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
    throw new Error("INVALID_INPUT: Write-off quantity must be a positive integer.");
  }
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  const now = new Date().toISOString();

  const cpRes = await doc.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `COLLECTION_POINT#${input.collectionPointId}`, SK: "METADATA" },
      ProjectionExpression: "PK, orgId",
      ConsistentRead: true,
    })
  );
  if (!cpRes.Item) {
    throw new Error("NOT_FOUND: Collection point does not exist.");
  }
  assertItemBelongsToOrg(cpRes.Item.orgId, input.orgId, "collection point");

  try {
    const res = await doc.send(
      new UpdateCommand({
        TableName: tableName,
        Key: {
          PK: `COLLECTION_POINT#${input.collectionPointId}`,
          SK: `INVENTORY#${input.itemType}`,
        },
        UpdateExpression:
          "SET available = available - :qty, writtenOff = if_not_exists(writtenOff, :zero) + :qty, lastWriteOffReason = :reason, lastWriteOffBy = :actor, updatedAt = :now",
        ConditionExpression:
          "attribute_exists(PK) AND available >= :qty" +
          (input.orgId ? " AND (attribute_not_exists(orgId) OR orgId = :expectedOrgId)" : ""),
        ExpressionAttributeValues: {
          ":qty": input.quantity,
          ":zero": 0,
          ":reason": input.reason,
          ":actor": input.actor ?? "Coordinator (Local Demo)",
          ":now": now,
          ...(input.orgId ? { ":expectedOrgId": input.orgId } : {}),
        },
        ReturnValues: "ALL_NEW",
      })
    );
    const attrs = res.Attributes!;
    return {
      collectionPointId: attrs.collectionPointId as string,
      itemType: attrs.itemType as ItemType,
      totalReceived: attrs.totalReceived as number,
      writtenOff: (attrs.writtenOff as number | undefined) ?? 0,
      available: attrs.available as number,
      reserved: attrs.reserved as number,
      delivered: attrs.delivered as number,
      conditionNote: attrs.conditionNote as string | undefined,
      updatedAt: attrs.updatedAt as string,
    };
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "name" in err &&
      err.name === "ConditionalCheckFailedException"
    ) {
      throw new Error(
        "CONFLICT: Insufficient unreserved available stock to write off that quantity."
      );
    }
    throw err;
  }
}

export async function createShelterRequest(
  input: {
    shelterId: string;
    priority: RequestPriority;
    neededBy: string;
    timezone: string;
    notes?: string;
    items: Array<{ itemType: ItemType; requested: number }>;
    actor?: string;
    orgId?: string;
  },
  tableName = getTableName()
): Promise<ShelterRequest> {
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  const now = new Date().toISOString();
  const actor = input.actor ?? "Coordinator (Local Demo)";

  const shelterRes = await doc.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `SHELTER#${input.shelterId}`, SK: "METADATA" },
      ProjectionExpression: "PK, orgId",
      ConsistentRead: true,
    })
  );
  if (!shelterRes.Item) {
    throw new Error("NOT_FOUND: Shelter does not exist.");
  }
  assertItemBelongsToOrg(shelterRes.Item.orgId, input.orgId, "shelter");
  const shelterOrg = resolveStoredOrg(shelterRes.Item.orgId) ?? input.orgId ?? "org-north";
  const orgCond = orgConditionClause(input.orgId);

  // Deduplicate itemTypes by summing if repeated, or reject duplicates
  const seenTypes = new Set<ItemType>();
  for (const item of input.items) {
    if (seenTypes.has(item.itemType)) {
      throw new Error(`INVALID_INPUT: Duplicate itemType '${item.itemType}'.`);
    }
    seenTypes.add(item.itemType);
  }

  const reqId = `req-${randomUUID()}`;
  const header: Omit<ShelterRequest, "items"> = {
    id: reqId,
    orgId: input.orgId ?? shelterOrg,
    shelterId: input.shelterId,
    priority: input.priority,
    neededBy: input.neededBy,
    timezone: input.timezone,
    lastConfirmedAt: now,
    lastConfirmedBy: actor,
    notes: input.notes,
    isSample: false,
    createdAt: now,
    updatedAt: now,
  };

  const lines: RequestItemLine[] = input.items.map((i) => ({
    itemType: i.itemType,
    requested: i.requested,
    reserved: 0,
    fulfilled: 0,
  }));

  const auditEvent: AuditEvent = {
    at: now,
    actor,
    action: "REQUEST_CREATED",
    detail: `Priority=${input.priority}, neededBy=${input.neededBy}`,
  };

  await doc.send(
    new TransactWriteCommand({
      TransactItems: [
        ...(orgCond
          ? [
              {
                ConditionCheck: {
                  TableName: tableName,
                  Key: { PK: `SHELTER#${input.shelterId}`, SK: "METADATA" },
                  ConditionExpression: `attribute_exists(PK) AND ${orgCond.expr}`,
                  ExpressionAttributeValues: orgCond.values,
                },
              },
            ]
          : []),
        {
          Put: {
            TableName: tableName,
            Item: {
              PK: `REQUEST#${reqId}`,
              SK: "METADATA",
              GSI1PK: `ORG#${header.orgId}`,
              GSI1SK: `REQUEST#${reqId}`,
              entityType: "REQUEST",
              ...header,
              auditTrail: [auditEvent],
            },
            ConditionExpression: "attribute_not_exists(PK)",
          },
        },
        ...lines.map((line) => ({
          Put: {
            TableName: tableName,
            Item: {
              PK: `REQUEST#${reqId}`,
              SK: `ITEM#${line.itemType}`,
              GSI1PK: `ORG#${header.orgId}`,
              GSI1SK: `REQUEST_ITEM#${reqId}#${line.itemType}`,
              entityType: "REQUEST_ITEM",
              requestId: reqId,
              orgId: header.orgId,
              itemType: line.itemType,
              requested: line.requested,
              reserved: 0,
              fulfilled: 0,
              outstanding: line.requested,
              updatedAt: now,
            },
            ConditionExpression: "attribute_not_exists(PK)",
          },
        })),
      ],
    })
  );

  return {
    ...header,
    items: lines,
  };
}

export async function reconfirmShelterRequest(
  input: {
    requestId: string;
    priority?: RequestPriority;
    neededBy?: string;
    actor?: string;
    orgId?: string;
    /** Optional override used only by automated tests to simulate stale timestamps */
    confirmedAt?: string;
  },
  tableName = getTableName()
): Promise<ShelterRequest> {
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  if (input.orgId) {
    const existingReq = await doc.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
        ProjectionExpression: "PK, orgId",
        ConsistentRead: true,
      })
    );
    if (!existingReq.Item) {
      throw new Error("NOT_FOUND: Shelter request does not exist.");
    }
    assertItemBelongsToOrg(existingReq.Item.orgId, input.orgId, "request");
  }
  const orgCond = orgConditionClause(input.orgId);
  const now = input.confirmedAt ?? new Date().toISOString();
  const actor = input.actor ?? "Coordinator (Local Demo)";

  const auditEvent: AuditEvent = {
    at: now,
    actor,
    action: "REQUEST_RECONFIRMED",
    detail: input.priority
      ? `Updated priority=${input.priority}`
      : "Confirmed need is still active",
  };

  const setParts = [
    "lastConfirmedAt = :now",
    "lastConfirmedBy = :actor",
    "updatedAt = :now",
    "auditTrail = list_append(if_not_exists(auditTrail, :emptyList), :audit)",
  ];
  const exprValues: Record<string, unknown> = {
    ":now": now,
    ":actor": actor,
    ":emptyList": [],
    ":audit": [auditEvent],
    ...(orgCond ? orgCond.values : {}),
  };

  if (input.priority) {
    setParts.push("priority = :priority");
    exprValues[":priority"] = input.priority;
  }
  if (input.neededBy) {
    setParts.push("neededBy = :neededBy");
    exprValues[":neededBy"] = input.neededBy;
  }

  let updatedAttrs: Record<string, unknown>;
  try {
    const res = await doc.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
        UpdateExpression: `SET ${setParts.join(", ")}`,
        ConditionExpression:
          "attribute_exists(PK)" + (orgCond ? ` AND ${orgCond.expr}` : ""),
        ExpressionAttributeValues: exprValues,
        ReturnValues: "ALL_NEW",
      })
    );
    updatedAttrs = res.Attributes!;
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "name" in err &&
      err.name === "ConditionalCheckFailedException"
    ) {
      throw new Error("NOT_FOUND: Shelter request does not exist.");
    }
    throw err;
  }

  // Fetch item lines
  const linesRes = { Items: await loadRequestItems(tableName, input.requestId) };

  const items: RequestItemLine[] = (linesRes.Items ?? []).map((item) => ({
    itemType: item.itemType as ItemType,
    requested: item.requested as number,
    reserved: item.reserved as number,
    fulfilled: item.fulfilled as number,
  }));

  return {
    id: updatedAttrs.id as string,
    orgId: resolveStoredOrg(updatedAttrs.orgId) ?? undefined,
    shelterId: updatedAttrs.shelterId as string,
    priority: updatedAttrs.priority as RequestPriority,
    neededBy: updatedAttrs.neededBy as string,
    timezone: updatedAttrs.timezone as string,
    lastConfirmedAt: updatedAttrs.lastConfirmedAt as string,
    lastConfirmedBy: updatedAttrs.lastConfirmedBy as string,
    notes: updatedAttrs.notes as string | undefined,
    items,
    isSample: false,
    createdAt: updatedAttrs.createdAt as string,
    updatedAt: updatedAttrs.updatedAt as string,
  };
}

function computeClaimPayloadHash(input: {
  collectionPointId: string;
  shelterId: string;
  requestId: string;
  lines: ClaimLine[];
}): string {
  const normalizedLines = [...input.lines]
    .sort((a, b) => a.itemType.localeCompare(b.itemType))
    .map((l) => ({ itemType: l.itemType, quantity: l.quantity }));
  const canonical = JSON.stringify({
    collectionPointId: input.collectionPointId,
    shelterId: input.shelterId,
    requestId: input.requestId,
    lines: normalizedLines,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

function toClaimModel(item: Record<string, unknown>): Claim {
  return {
    id: item.id as string,
    orgId: resolveStoredOrg(item.orgId) ?? undefined,
    collectionPointId: item.collectionPointId as string,
    shelterId: item.shelterId as string,
    requestId: item.requestId as string,
    volunteerLabel: item.volunteerLabel as string,
    ownerSub: item.ownerSub as string | undefined,
    reconciliation: item.reconciliation as Claim["reconciliation"],
    receivedQuantities: item.receivedQuantities as Claim["receivedQuantities"],
    receiptHistory: item.receiptHistory as Claim["receiptHistory"],
    receipt: item.receipt as Claim["receipt"],
    status: item.status as ClaimStatus,
    lines: item.lines as ClaimLine[],
    idempotencyKey: item.idempotencyKey as string,
    statusHistory: item.statusHistory as ClaimStatusEvent[],
    isSample: false,
    createdAt: item.createdAt as string,
    updatedAt: item.updatedAt as string,
  };
}

export const DEFAULT_IDEMPOTENCY_RETRY_DELAYS_MS = [50, 100, 200, 400, 600];

export async function resolveExistingIdempotentClaim(
  doc: Pick<ReturnType<typeof getDynamoDocClient>, "send">,
  tableName: string,
  idempotencyKey: string,
  payloadHash: string,
  retryDelaysMs: number[] = [],
  sleepFn: (ms: number) => Promise<void> = (ms) =>
    new Promise((r) => setTimeout(r, ms)),
  orgId?: string
): Promise<{ claim: Claim; idempotentReplay: boolean } | null> {
  assertOrgScopeRequired(orgId);
  let idemRes = await doc.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `IDEMPOTENCY#${idempotencyKey}`, SK: "METADATA" },
      ConsistentRead: true,
    })
  );

  // Bounded backoff loop if a competing TransactionConflict is still committing
  for (const delayMs of retryDelaysMs) {
    if (idemRes.Item) break;
    await sleepFn(delayMs);
    idemRes = await doc.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `IDEMPOTENCY#${idempotencyKey}`, SK: "METADATA" },
        ConsistentRead: true,
      })
    );
  }

  if (!idemRes.Item) {
    return null;
  }

  assertItemBelongsToOrg(idemRes.Item.orgId, orgId, "idempotency record");
  assertIdempotencyNotExpired(idemRes.Item);

  if (idemRes.Item.payloadHash !== payloadHash) {
    throw new Error(
      "CONFLICT: Idempotency key was already used with a different claim payload."
    );
  }

  const existingClaim = await doc.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `CLAIM#${idemRes.Item.claimId as string}`, SK: "METADATA" },
      ConsistentRead: true,
    })
  );

  if (!existingClaim.Item) {
    throw new Error("NOT_FOUND: Existing idempotent claim record missing.");
  }
  assertItemBelongsToOrg(existingClaim.Item.orgId, orgId, "claim");

  return {
    claim: toClaimModel(existingClaim.Item),
    idempotentReplay: true,
  };
}

export async function createAtomicClaim(
  input: {
    ownerSub?: string;
    orgId?: string;
    collectionPointId: string;
    shelterId: string;
    requestId: string;
    volunteerLabel: string;
    idempotencyKey: string;
    lines: ClaimLine[];
  },
  tableName = getTableName()
): Promise<{ claim: Claim; idempotentReplay: boolean }> {
  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 8) {
    throw new Error("INVALID_INPUT: Claim idempotencyKey must be at least 8 characters.");
  }
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new Error("INVALID_INPUT: Claim must include at least one item line.");
  }
  const seenItemTypes = new Set<ItemType>();
  for (const line of input.lines) {
    if (!["blankets", "jackets"].includes(line.itemType)) {
      throw new Error(`INVALID_INPUT: Invalid itemType '${String(line.itemType)}'.`);
    }
    if (seenItemTypes.has(line.itemType)) {
      throw new Error(`INVALID_INPUT: Duplicate itemType '${line.itemType}' in claim.`);
    }
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw new Error("INVALID_INPUT: Claim quantity must be a positive integer.");
    }
    seenItemTypes.add(line.itemType);
  }
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  if (input.orgId) {
    const [reqCheck, cpCheck, shelterCheck] = await Promise.all([
      doc.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
          ProjectionExpression: "PK, orgId, shelterId",
          ConsistentRead: true,
        })
      ),
      doc.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `COLLECTION_POINT#${input.collectionPointId}`, SK: "METADATA" },
          ProjectionExpression: "PK, orgId",
          ConsistentRead: true,
        })
      ),
      doc.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `SHELTER#${input.shelterId}`, SK: "METADATA" },
          ProjectionExpression: "PK, orgId",
          ConsistentRead: true,
        })
      ),
    ]);
    if (!reqCheck.Item || !cpCheck.Item || !shelterCheck.Item) {
      throw new Error("NOT_FOUND: Request, shelter, or collection point does not exist.");
    }
    assertItemBelongsToOrg(reqCheck.Item.orgId, input.orgId, "request");
    assertItemBelongsToOrg(cpCheck.Item.orgId, input.orgId, "collection point");
    assertItemBelongsToOrg(shelterCheck.Item.orgId, input.orgId, "shelter");
  }
  const orgCond = orgConditionClause(input.orgId);
  const payloadHash = createHash("sha256")
    .update(
      JSON.stringify({
        base: computeClaimPayloadHash(input),
        ownerSub: input.ownerSub ?? "",
        orgId: input.orgId ?? "",
      })
    )
    .digest("hex");

  // Fast-path strongly consistent idempotency check
  const fastExisting = await resolveExistingIdempotentClaim(
    doc,
    tableName,
    input.idempotencyKey,
    payloadHash,
    [],
    undefined,
    input.orgId
  );
  if (fastExisting) {
    return fastExisting;
  }

  const now = new Date().toISOString();
  const expiresAt = idempotencyExpiresAt();
  const claimId = `claim-${randomUUID()}`;
  const claim: Claim = {
    ownerSub: input.ownerSub,
    orgId: input.orgId ?? "org-north",
    id: claimId,
    collectionPointId: input.collectionPointId,
    shelterId: input.shelterId,
    requestId: input.requestId,
    volunteerLabel: input.volunteerLabel,
    status: "CLAIMED",
    lines: input.lines,
    idempotencyKey: input.idempotencyKey,
    statusHistory: [
      {
        status: "CLAIMED",
        at: now,
        actor: input.volunteerLabel,
      },
    ],
    isSample: false,
    createdAt: now,
    updatedAt: now,
  };

  const transactItems = [
    // 0: Ensure request exists, belongs to the selected shelter, and matches org atomically
    {
      ConditionCheck: {
        TableName: tableName,
        Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
        ConditionExpression:
          "attribute_exists(PK) AND shelterId = :shelterId" +
          (orgCond ? ` AND ${orgCond.expr}` : ""),
        ExpressionAttributeValues: {
          ":shelterId": input.shelterId,
          ...(orgCond ? orgCond.values : {}),
        },
      },
    },
    // 1: Idempotency guard
    {
      Put: {
        TableName: tableName,
        Item: {
          PK: `IDEMPOTENCY#${input.idempotencyKey}`,
          SK: "METADATA",
          entityType: "IDEMPOTENCY",
          idempotencyKey: input.idempotencyKey,
          payloadHash,
          claimId,
          ...(input.orgId ? { orgId: input.orgId } : {}),
          createdAt: now,
          expiresAt,
        },
        ConditionExpression: "attribute_not_exists(PK)",
      },
    },
    // 2: Claim record
    {
      Put: {
        TableName: tableName,
        Item: {
          PK: `CLAIM#${claimId}`,
          SK: "METADATA",
          GSI1PK: `ORG#${claim.orgId}`,
          GSI1SK: `CLAIM#${claimId}`,
          entityType: "CLAIM",
          ...claim,
        },
        ConditionExpression: "attribute_not_exists(PK)",
      },
    },
    // 3..: Per-item atomic inventory + shelter demand updates
    ...input.lines.flatMap((line) => [
      {
        Update: {
          TableName: tableName,
          Key: {
            PK: `COLLECTION_POINT#${input.collectionPointId}`,
            SK: `INVENTORY#${line.itemType}`,
          },
          UpdateExpression:
            "SET available = available - :qty, reserved = reserved + :qty, updatedAt = :now",
          ConditionExpression: "attribute_exists(PK) AND available >= :qty",
          ExpressionAttributeValues: {
            ":qty": line.quantity,
            ":now": now,
          },
        },
      },
      {
        Update: {
          TableName: tableName,
          Key: {
            PK: `REQUEST#${input.requestId}`,
            SK: `ITEM#${line.itemType}`,
          },
          UpdateExpression:
            "SET reserved = reserved + :qty, outstanding = outstanding - :qty, updatedAt = :now",
          ConditionExpression: "attribute_exists(PK) AND outstanding >= :qty",
          ExpressionAttributeValues: {
            ":qty": line.quantity,
            ":now": now,
          },
        },
      },
    ]),
    // Final atomic org ownership guards for collection point & shelter
    ...(orgCond
      ? [
          {
            ConditionCheck: {
              TableName: tableName,
              Key: { PK: `COLLECTION_POINT#${input.collectionPointId}`, SK: "METADATA" },
              ConditionExpression: `attribute_exists(PK) AND ${orgCond.expr}`,
              ExpressionAttributeValues: orgCond.values,
            },
          },
          {
            ConditionCheck: {
              TableName: tableName,
              Key: { PK: `SHELTER#${input.shelterId}`, SK: "METADATA" },
              ConditionExpression: `attribute_exists(PK) AND ${orgCond.expr}`,
              ExpressionAttributeValues: orgCond.values,
            },
          },
        ]
      : []),
  ];

  // Competing transactions can both be cancelled while DynamoDB resolves locks.
  // Retry a bounded number of times with jitter; every retry retains the same
  // idempotency condition and transaction payload.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await doc.send(new TransactWriteCommand({ TransactItems: transactItems }));
      return { claim, idempotentReplay: false };
    } catch (err: unknown) {
      if (
        err &&
        typeof err === "object" &&
        "name" in err &&
        err.name === "TransactionCanceledException"
      ) {
        logEvent("warn", "dynamodb.transaction_canceled", {
          operation: "createAtomicClaim",
          orgId: input.orgId,
          requestId: input.requestId,
          collectionPointId: input.collectionPointId,
          attempt: attempt + 1,
          cancellationCodes: extractTransactionCancellationCodes(err),
        });
        const reasons =
          "CancellationReasons" in err &&
          Array.isArray((err as { CancellationReasons?: unknown[] }).CancellationReasons)
            ? (err as { CancellationReasons: Array<{ Code?: string }> }).CancellationReasons
            : [];

        const resolved = await resolveExistingIdempotentClaim(
          doc,
          tableName,
          input.idempotencyKey,
          payloadHash,
          DEFAULT_IDEMPOTENCY_RETRY_DELAYS_MS,
          undefined,
          input.orgId
        );
        if (resolved) {
          return resolved;
        }

        if (
          attempt < 4 &&
          reasons.some((r) => r?.Code === "TransactionConflict")
        ) {
          await new Promise((r) => setTimeout(r, 80 * (attempt + 1) + Math.floor(Math.random() * 160)));
          continue;
        }

        if (reasons[1]?.Code === "ConditionalCheckFailed") {
          throw new Error(
            "CONFLICT: Concurrent claim attempt with this idempotency key did not complete; retry with the same key without creating a second reservation."
          );
        }

        // Check if request/shelter mismatch occurred
        if (reasons[0]?.Code === "ConditionalCheckFailed") {
          const reqRes = await doc.send(
            new GetCommand({
              TableName: tableName,
              Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
            })
          );
          if (!reqRes.Item) {
            throw new Error("NOT_FOUND: Shelter request does not exist.");
          }
          if (input.orgId && !matchesExpectedOrg(reqRes.Item.orgId, input.orgId)) {
            throw new Error("FORBIDDEN: Cross-organization access denied.");
          }
          throw new Error(
            "INVALID_INPUT: Request does not belong to the selected shelter."
          );
        }

        throw new Error(
          "CONFLICT: Available stock or shelter demand may have changed. Refresh and retry using the same claim attempt."
        );
      }
      throw err;
    }
  }
  throw new Error(
    "CONFLICT: Available stock or shelter demand may have changed. Refresh and retry using the same claim attempt."
  );
}

export async function transitionClaimStatus(
  input: {
    ownerSub?: string;
    orgId?: string;
    claimId: string;
    targetStatus: "PICKED_UP" | "DELIVERED" | "CANCELLED";
    actor: string;
    acknowledgedByLabel?: string;
    acknowledgementNote?: string;
  },
  tableName = getTableName()
): Promise<Claim> {
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  const existingRes = await doc.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `CLAIM#${input.claimId}`, SK: "METADATA" },
      ConsistentRead: true,
    })
  );

  if (!existingRes.Item) {
    throw new Error("NOT_FOUND: Claim does not exist.");
  }

  const current = toClaimModel(existingRes.Item);
  assertItemBelongsToOrg(existingRes.Item.orgId, input.orgId, "claim");
  const orgCond = orgConditionClause(input.orgId);
  if (input.ownerSub && current.ownerSub !== input.ownerSub) throw new Error("FORBIDDEN: Claim is not assigned to you.");
  const allowed: Record<ClaimStatus, ClaimStatus[]> = {
    CLAIMED: ["PICKED_UP", "CANCELLED"],
    PICKED_UP: ["DELIVERED"],
    DELIVERED: [],
    CANCELLED: [],
    RECONCILED: [],
  };

  if (!allowed[current.status].includes(input.targetStatus)) {
    throw new Error(
      `CONFLICT: Cannot transition claim from ${current.status} to ${input.targetStatus}.`
    );
  }

  const now = new Date().toISOString();
  const event: ClaimStatusEvent = {
    status: input.targetStatus,
    at: now,
    actor: input.actor,
  };

  if (input.targetStatus === "PICKED_UP") {
    try {
      const res = await doc.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `CLAIM#${input.claimId}`, SK: "METADATA" },
          UpdateExpression:
            "SET #status = :target, updatedAt = :now, statusHistory = list_append(statusHistory, :evt)",
          ConditionExpression:
            (input.ownerSub ? "#status = :expected AND ownerSub = :owner" : "#status = :expected") +
            (orgCond ? ` AND ${orgCond.expr}` : ""),
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":target": "PICKED_UP",
            ":expected": "CLAIMED",
            ":now": now,
            ":evt": [event],
            ...(input.ownerSub ? { ":owner": input.ownerSub } : {}),
            ...(orgCond ? orgCond.values : {}),
          },
          ReturnValues: "ALL_NEW",
        })
      );
      return toClaimModel(res.Attributes!);
    } catch (err: unknown) {
      if (
        err &&
        typeof err === "object" &&
        "name" in err &&
        err.name === "ConditionalCheckFailedException"
      ) {
        throw new Error(
          "CONFLICT: Claim status changed concurrently; refresh and try again."
        );
      }
      throw err;
    }
  }

  const expectedCurrent =
    input.targetStatus === "DELIVERED" ? "PICKED_UP" : "CLAIMED";

  const deliveryAcknowledgement =
    input.targetStatus === "DELIVERED" && input.acknowledgedByLabel
      ? {
          acknowledgedByLabel: input.acknowledgedByLabel,
          ...(input.acknowledgementNote ? { note: input.acknowledgementNote } : {}),
          recordedAt: now,
          recordedBy: input.actor,
          selfReported: true as const,
        }
      : undefined;

  const transactItems = [
    ...(orgCond
      ? [
          {
            ConditionCheck: {
              TableName: tableName,
              Key: { PK: `COLLECTION_POINT#${current.collectionPointId}`, SK: "METADATA" },
              ConditionExpression: `attribute_exists(PK) AND ${orgCond.expr}`,
              ExpressionAttributeValues: orgCond.values,
            },
          },
          {
            ConditionCheck: {
              TableName: tableName,
              Key: { PK: `REQUEST#${current.requestId}`, SK: "METADATA" },
              ConditionExpression: `attribute_exists(PK) AND ${orgCond.expr}`,
              ExpressionAttributeValues: orgCond.values,
            },
          },
        ]
      : []),
    {
      Update: {
        TableName: tableName,
        Key: { PK: `CLAIM#${input.claimId}`, SK: "METADATA" },
        UpdateExpression:
          "SET #status = :target, updatedAt = :now, statusHistory = list_append(statusHistory, :evt)" +
          (input.targetStatus === "DELIVERED" ? ", receipt = :receipt" : "") +
          (deliveryAcknowledgement ? ", deliveryAcknowledgement = :ack" : ""),
        ConditionExpression:
          (input.targetStatus === "DELIVERED" ? "#status = :expected AND attribute_not_exists(receiptVersion)" : "#status = :expected") +
          (input.ownerSub ? " AND ownerSub = :owner" : "") +
          (orgCond ? ` AND ${orgCond.expr}` : ""),
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":target": input.targetStatus,
          ":expected": expectedCurrent,
          ":now": now,
          ":evt": [event],
          ...(input.ownerSub ? { ":owner": input.ownerSub } : {}),
          ...(orgCond ? orgCond.values : {}),
          ...(input.targetStatus === "DELIVERED" ? { ":receipt": { recordedAt: now, recordedBy: input.actor, type: "SELF_REPORTED_FULL", lines: current.lines } } : {}),
          ...(deliveryAcknowledgement ? { ":ack": deliveryAcknowledgement } : {}),
        },
      },
    },
    ...current.lines.flatMap((line) => {
      if (input.targetStatus === "DELIVERED") {
        return [
          {
            Update: {
              TableName: tableName,
              Key: {
                PK: `COLLECTION_POINT#${current.collectionPointId}`,
                SK: `INVENTORY#${line.itemType}`,
              },
              UpdateExpression:
                "SET reserved = reserved - :qty, delivered = delivered + :qty, updatedAt = :now",
              ConditionExpression: "reserved >= :qty",
              ExpressionAttributeValues: {
                ":qty": line.quantity,
                ":now": now,
              },
            },
          },
          {
            Update: {
              TableName: tableName,
              Key: {
                PK: `REQUEST#${current.requestId}`,
                SK: `ITEM#${line.itemType}`,
              },
              UpdateExpression:
                "SET reserved = reserved - :qty, fulfilled = fulfilled + :qty, updatedAt = :now",
              ConditionExpression: "reserved >= :qty",
              ExpressionAttributeValues: {
                ":qty": line.quantity,
                ":now": now,
              },
            },
          },
        ];
      }

      // CANCELLED (from CLAIMED): release reserved back to available & outstanding
      return [
        {
          Update: {
            TableName: tableName,
            Key: {
              PK: `COLLECTION_POINT#${current.collectionPointId}`,
              SK: `INVENTORY#${line.itemType}`,
            },
            UpdateExpression:
              "SET available = available + :qty, reserved = reserved - :qty, updatedAt = :now",
            ConditionExpression: "reserved >= :qty",
            ExpressionAttributeValues: {
              ":qty": line.quantity,
              ":now": now,
            },
          },
        },
        {
          Update: {
            TableName: tableName,
            Key: {
              PK: `REQUEST#${current.requestId}`,
              SK: `ITEM#${line.itemType}`,
            },
            UpdateExpression:
              "SET reserved = reserved - :qty, outstanding = outstanding + :qty, updatedAt = :now",
            ConditionExpression: "reserved >= :qty",
            ExpressionAttributeValues: {
              ":qty": line.quantity,
              ":now": now,
            },
          },
        },
      ];
    }),
  ];

  try {
    await doc.send(new TransactWriteCommand({ TransactItems: transactItems }));
    return {
      ...current,
      status: input.targetStatus,
      updatedAt: now,
      statusHistory: [...current.statusHistory, event],
      ...(input.targetStatus === "DELIVERED" ? { receipt: { recordedAt: now, recordedBy: input.actor, type: "SELF_REPORTED_FULL" as const, lines: current.lines } } : {}),
      ...(deliveryAcknowledgement ? { deliveryAcknowledgement } : {}),
    };
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "name" in err &&
      err.name === "TransactionCanceledException"
    ) {
      logEvent("warn", "dynamodb.transaction_canceled", {
        operation: "transitionClaimStatus",
        orgId: input.orgId,
        claimId: input.claimId,
        targetStatus: input.targetStatus,
        cancellationCodes: extractTransactionCancellationCodes(err),
      });
      throw new Error(
        "CONFLICT: Claim or inventory state changed concurrently; refresh and try again."
      );
    }
    throw err;
  }
}

export async function proposeRequestItemChange(
  input: {
    requestId: string;
    itemType: ItemType;
    proposedRequested: number;
    actor: string;
    orgId?: string;
  },
  tableName = getTableName()
): Promise<{
  applied: boolean;
  reviewRequired: boolean;
  pendingChange?: PendingNeedChange;
  request: ShelterRequest;
}> {
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();

  const [headerRes, lineRes] = await Promise.all([
    doc.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
        ConsistentRead: true,
      })
    ),
    doc.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `REQUEST#${input.requestId}`, SK: `ITEM#${input.itemType}` },
        ConsistentRead: true,
      })
    ),
  ]);

  if (!headerRes.Item || !lineRes.Item) {
    throw new Error("NOT_FOUND: Shelter request or item line does not exist.");
  }
  assertItemBelongsToOrg(headerRes.Item.orgId, input.orgId, "request");
  const orgCond = orgConditionClause(input.orgId);

  const header = headerRes.Item;
  const line = lineRes.Item;
  const expectedReserved = line.reserved as number;
  const expectedFulfilled = line.fulfilled as number;
  const expectedUpdatedAt = header.updatedAt as string;
  const committed = expectedReserved + expectedFulfilled;
  const existingPending =
    (header.pendingNeedChanges as Partial<Record<ItemType, PendingNeedChange>> | undefined) ??
    {};

  const now = new Date().toISOString();

  // Case 1: Proposed quantity >= committed (reserved + fulfilled) -> apply atomically
  if (input.proposedRequested >= committed) {
    const newOutstanding = input.proposedRequested - committed;
    const nextPending = { ...existingPending };
    delete nextPending[input.itemType];

    const auditEvent: AuditEvent = {
      at: now,
      actor: input.actor,
      action: "REQUEST_QUANTITY_UPDATED",
      detail: `${input.itemType}: requested ${line.requested as number} -> ${input.proposedRequested} (committed=${committed}, outstanding=${newOutstanding})`,
    };

    try {
      await doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: tableName,
                Key: {
                  PK: `REQUEST#${input.requestId}`,
                  SK: `ITEM#${input.itemType}`,
                },
                UpdateExpression:
                  "SET requested = :proposed, outstanding = :outstanding, updatedAt = :now",
                ConditionExpression:
                  "attribute_exists(PK) AND reserved = :expectedReserved AND fulfilled = :expectedFulfilled",
                ExpressionAttributeValues: {
                  ":proposed": input.proposedRequested,
                  ":outstanding": newOutstanding,
                  ":now": now,
                  ":expectedReserved": expectedReserved,
                  ":expectedFulfilled": expectedFulfilled,
                },
              },
            },
            {
              Update: {
                TableName: tableName,
                Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
                UpdateExpression:
                  "SET pendingNeedChanges = :pending, updatedAt = :now, auditTrail = list_append(if_not_exists(auditTrail, :emptyList), :audit)",
                ConditionExpression:
                  "attribute_exists(PK) AND updatedAt = :expectedUpdatedAt" +
                  (orgCond ? ` AND ${orgCond.expr}` : ""),
                ExpressionAttributeValues: {
                  ":pending": nextPending,
                  ":now": now,
                  ":emptyList": [],
                  ":audit": [auditEvent],
                  ":expectedUpdatedAt": expectedUpdatedAt,
                  ...(orgCond ? orgCond.values : {}),
                },
              },
            },
          ],
        })
      );
    } catch (err: unknown) {
      if (
        err &&
        typeof err === "object" &&
        "name" in err &&
        err.name === "TransactionCanceledException"
      ) {
        throw new Error(
          "CONFLICT: Request or claim quantities changed concurrently while updating need; refresh and try again."
        );
      }
      throw err;
    }

    const updatedLinesRes = { Items: await loadRequestItems(tableName, input.requestId) };

    return {
      applied: true,
      reviewRequired: false,
      request: {
        id: header.id as string,
        orgId: resolveStoredOrg(header.orgId) ?? undefined,
        shelterId: header.shelterId as string,
        priority: header.priority as RequestPriority,
        neededBy: header.neededBy as string,
        timezone: header.timezone as string,
        lastConfirmedAt: header.lastConfirmedAt as string,
        lastConfirmedBy: header.lastConfirmedBy as string,
        notes: header.notes as string | undefined,
        pendingNeedChanges: nextPending,
        items: (updatedLinesRes.Items ?? []).map((item) => ({
          itemType: item.itemType as ItemType,
          requested: item.requested as number,
          reserved: item.reserved as number,
          fulfilled: item.fulfilled as number,
        })),
        isSample: false,
        createdAt: header.createdAt as string,
        updatedAt: now,
      },
    };
  }

  // Case 2: Proposed quantity < committed -> load claims only when a conflict review is needed
  const claimsRes = {
    Items: await loadClaimsForRequest(tableName, input.requestId, input.orgId),
  };
  const matchingClaims = (claimsRes.Items ?? []).filter((c) => {
    const status = c.status as ClaimStatus;
    if (status !== "CLAIMED" && status !== "PICKED_UP") return false;
    const cLines = (c.lines as ClaimLine[]) ?? [];
    return cLines.some((l) => l.itemType === input.itemType && l.quantity > 0);
  });

  const hasPickedUpClaim = matchingClaims.some(
    (c) => (c.status as ClaimStatus) === "PICKED_UP"
  );

  const reason = hasPickedUpClaim
    ? `Coordinator review needed: proposed ${input.proposedRequested} ${input.itemType}, but ${committed} already committed (including PICKED_UP stock). Manual coordination with the volunteer is needed; no automatic cancellation, rerouting, or notification was sent.`
    : `Coordinator review needed: proposed ${input.proposedRequested} ${input.itemType}, but ${committed} already committed. Cancel an active CLAIMED pickup to release its reservation, then retry the reduction.`;

  const pendingChange: PendingNeedChange = {
    itemType: input.itemType,
    proposedRequested: input.proposedRequested,
    committedQuantity: committed,
    hasPickedUpClaim,
    reason,
    requestedAt: now,
    requestedBy: input.actor,
  };

  const nextPending: Partial<Record<ItemType, PendingNeedChange>> = {
    ...existingPending,
    [input.itemType]: pendingChange,
  };

  const auditEvent: AuditEvent = {
    at: now,
    actor: input.actor,
    action: "NEED_CHANGE_REVIEW_REQUIRED",
    detail: `${input.itemType}: proposed ${input.proposedRequested} < committed ${committed} (hasPickedUp=${hasPickedUpClaim})`,
  };

  try {
    await doc.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
        UpdateExpression:
          "SET pendingNeedChanges = :pending, updatedAt = :now, auditTrail = list_append(if_not_exists(auditTrail, :emptyList), :audit)",
        ConditionExpression:
          "attribute_exists(PK) AND updatedAt = :expectedUpdatedAt" +
          (orgCond ? ` AND ${orgCond.expr}` : ""),
        ExpressionAttributeValues: {
          ":pending": nextPending,
          ":now": now,
          ":emptyList": [],
          ":audit": [auditEvent],
          ":expectedUpdatedAt": expectedUpdatedAt,
          ...(orgCond ? orgCond.values : {}),
        },
      })
    );
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "name" in err &&
      err.name === "ConditionalCheckFailedException"
    ) {
      throw new Error(
        "CONFLICT: Request metadata changed concurrently; refresh and try again."
      );
    }
    throw err;
  }

  const unchangedLinesRes = { Items: await loadRequestItems(tableName, input.requestId) };

  return {
    applied: false,
    reviewRequired: true,
    pendingChange,
    request: {
      id: header.id as string,
      orgId: resolveStoredOrg(header.orgId) ?? undefined,
      shelterId: header.shelterId as string,
      priority: header.priority as RequestPriority,
      neededBy: header.neededBy as string,
      timezone: header.timezone as string,
      lastConfirmedAt: header.lastConfirmedAt as string,
      lastConfirmedBy: header.lastConfirmedBy as string,
      notes: header.notes as string | undefined,
      pendingNeedChanges: nextPending,
      items: (unchangedLinesRes.Items ?? []).map((item) => ({
        itemType: item.itemType as ItemType,
        requested: item.requested as number,
        reserved: item.reserved as number,
        fulfilled: item.fulfilled as number,
      })),
      isSample: false,
      createdAt: header.createdAt as string,
      updatedAt: now,
    },
  };
}

export async function withdrawPendingNeedChange(
  input: {
    requestId: string;
    itemType: ItemType;
    actor: string;
    orgId?: string;
  },
  tableName = getTableName()
): Promise<{
  withdrawn: boolean;
  outcome: "WITHDRAWN";
  resolvedAt: string;
  request: ShelterRequest;
}> {
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  const headerRes = await doc.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
      ProjectionExpression: "PK, orgId, updatedAt, pendingNeedChanges",
      ConsistentRead: true,
    })
  );

  if (!headerRes.Item) {
    throw new Error("NOT_FOUND: Shelter request does not exist.");
  }
  assertItemBelongsToOrg(headerRes.Item.orgId, input.orgId, "request");
  const orgCond = orgConditionClause(input.orgId);

  const header = headerRes.Item;
  const expectedUpdatedAt = header.updatedAt as string;
  const pendingMap =
    (header.pendingNeedChanges as Partial<Record<ItemType, PendingNeedChange>> | undefined) ??
    {};

  if (!pendingMap[input.itemType]) {
    throw new Error(
      `CONFLICT: No unresolved need-change exception exists for ${input.itemType}; it may already be resolved or withdrawn.`
    );
  }

  const now = new Date().toISOString();
  const auditEvent: AuditEvent = {
    at: now,
    actor: input.actor,
    action: "NEED_CHANGE_WITHDRAWN",
    detail: `${input.itemType}: coordinator explicitly withdrew proposed ${pendingMap[input.itemType]!.proposedRequested} (request remains ${pendingMap[input.itemType]!.committedQuantity}+ committed)`,
  };

  let updatedAttrs: Record<string, unknown>;
  try {
    const res = await doc.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `REQUEST#${input.requestId}`, SK: "METADATA" },
        UpdateExpression:
          "REMOVE pendingNeedChanges.#itemType SET updatedAt = :now, auditTrail = list_append(if_not_exists(auditTrail, :emptyList), :audit)",
        ConditionExpression:
          "attribute_exists(PK) AND attribute_exists(pendingNeedChanges.#itemType) AND updatedAt = :expectedUpdatedAt" +
          (orgCond ? ` AND ${orgCond.expr}` : ""),
        ExpressionAttributeNames: {
          "#itemType": input.itemType,
        },
        ExpressionAttributeValues: {
          ":now": now,
          ":emptyList": [],
          ":audit": [auditEvent],
          ":expectedUpdatedAt": expectedUpdatedAt,
          ...(orgCond ? orgCond.values : {}),
        },
        ReturnValues: "ALL_NEW",
      })
    );
    updatedAttrs = res.Attributes!;
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "name" in err &&
      err.name === "ConditionalCheckFailedException"
    ) {
      throw new Error(
        "CONFLICT: Exception was already resolved/withdrawn or request changed concurrently; refresh and try again."
      );
    }
    throw err;
  }

  const linesRes = { Items: await loadRequestItems(tableName, input.requestId) };

  return {
    withdrawn: true,
    outcome: "WITHDRAWN",
    resolvedAt: now,
    request: {
      id: updatedAttrs.id as string,
      orgId: resolveStoredOrg(updatedAttrs.orgId) ?? undefined,
      shelterId: updatedAttrs.shelterId as string,
      priority: updatedAttrs.priority as RequestPriority,
      neededBy: updatedAttrs.neededBy as string,
      timezone: updatedAttrs.timezone as string,
      lastConfirmedAt: updatedAttrs.lastConfirmedAt as string,
      lastConfirmedBy: updatedAttrs.lastConfirmedBy as string,
      notes: updatedAttrs.notes as string | undefined,
      pendingNeedChanges: updatedAttrs.pendingNeedChanges as
        | Partial<Record<ItemType, PendingNeedChange>>
        | undefined,
      items: (linesRes.Items ?? []).map((item) => ({
        itemType: item.itemType as ItemType,
        requested: item.requested as number,
        reserved: item.reserved as number,
        fulfilled: item.fulfilled as number,
      })),
      isSample: false,
      createdAt: updatedAttrs.createdAt as string,
      updatedAt: now,
    },
  };
}
