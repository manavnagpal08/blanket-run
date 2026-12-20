import { createHash } from "node:crypto";
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoDocClient, getTableName } from "./client";
import {
  assertIdempotencyNotExpired,
  assertItemBelongsToOrg,
  assertOrgScopeRequired,
  idempotencyExpiresAt,
  orgConditionClause,
} from "./tenant-scope";
import {
  extractTransactionCancellationCodes,
  logEvent,
} from "@/lib/observability/logger";

type ReceiptLine = { itemType: "blankets" | "jackets"; quantity: number };

function receiptPayloadHash(input: {
  claimId: string;
  operationId: string;
  actor: string;
  orgId?: string;
  lines: ReceiptLine[];
  discrepancy?: string;
}): string {
  const normalizedLines = [...input.lines]
    .sort((a, b) => a.itemType.localeCompare(b.itemType))
    .map((line) => ({ itemType: line.itemType, quantity: line.quantity }));
  return createHash("sha256")
    .update(
      JSON.stringify({
        claimId: input.claimId,
        operationId: input.operationId,
        actor: input.actor,
        orgId: input.orgId ?? "",
        discrepancy: input.discrepancy ?? "",
        lines: normalizedLines,
      })
    )
    .digest("hex");
}

function replayReceiptResult(item: Record<string, unknown>) {
  const stored = item.result as
    | { complete?: boolean; remaining?: Record<string, number> }
    | undefined;
  return {
    replay: true as const,
    ...(stored && typeof stored.complete === "boolean"
      ? { complete: stored.complete }
      : {}),
    ...(stored?.remaining ? { remaining: stored.remaining } : {}),
  };
}

/** Record an incremental, self-reported receipt. Unreceived items stay reserved. */
export async function recordPartialReceipt(input: { claimId: string; operationId: string; actor: string; orgId?: string; lines: ReceiptLine[]; discrepancy?: string }, tableName = getTableName()) {
  if (!input.claimId || !/^[a-zA-Z0-9_-]{8,128}$/.test(input.operationId) || !input.actor || !input.lines.length || input.lines.length > 2 || new Set(input.lines.map(x => x.itemType)).size !== input.lines.length || input.lines.some(x => !["blankets", "jackets"].includes(x.itemType) || !Number.isSafeInteger(x.quantity) || x.quantity < 0) || !input.lines.some(x => x.quantity > 0) || (input.discrepancy?.length ?? 0) > 300) throw new Error("INVALID_INPUT: Invalid receipt");
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  const payloadHash = receiptPayloadHash(input);
  const opKey = { PK: `RECEIPT_OPERATION#${input.operationId}`, SK: "METADATA" };
  const previous = await doc.send(new GetCommand({ TableName: tableName, Key: opKey, ConsistentRead: true }));
  if (previous.Item) {
    assertItemBelongsToOrg(previous.Item.orgId, input.orgId, "receipt operation");
    assertIdempotencyNotExpired(previous.Item);
    if (previous.Item.payloadHash !== payloadHash) throw new Error("CONFLICT: Receipt operation ID already used");
    return replayReceiptResult(previous.Item);
  }
  const claimKey = { PK: `CLAIM#${input.claimId}`, SK: "METADATA" };
  const result = await doc.send(new GetCommand({ TableName: tableName, Key: claimKey, ConsistentRead: true }));
  const claim = result.Item;
  if (!claim || claim.status !== "PICKED_UP" || !Array.isArray(claim.lines)) throw new Error("CONFLICT: Claim must be picked up");
  assertItemBelongsToOrg(claim.orgId, input.orgId, "claim");
  const orgCond = orgConditionClause(input.orgId);
  const prior = (claim.receivedQuantities ?? {}) as Record<string, number>;
  const totals: Record<string, number> = {};
  for (const line of claim.lines) totals[line.itemType] = line.quantity;
  const next = { ...prior };
  for (const line of input.lines) {
    if (totals[line.itemType] === undefined || (prior[line.itemType] ?? 0) + line.quantity > totals[line.itemType]) throw new Error("INVALID_INPUT: Receipt exceeds claimed quantity");
    next[line.itemType] = (prior[line.itemType] ?? 0) + line.quantity;
  }
  const complete = Object.keys(totals).every(key => (next[key] ?? 0) === totals[key]);
  const remaining = Object.fromEntries(Object.entries(totals).map(([key, count]) => [key, count - (next[key] ?? 0)]));
  const now = new Date().toISOString();
  const expiresAt = idempotencyExpiresAt();
  const version = typeof claim.receiptVersion === "number" ? claim.receiptVersion : 0;
  const receipt = { at: now, actor: input.actor, lines: input.lines, discrepancy: input.discrepancy ?? "", operationId: input.operationId, selfReported: true };
  const changes = input.lines.filter(x => x.quantity > 0).flatMap(line => [
    { Update: { TableName: tableName, Key: { PK: `COLLECTION_POINT#${claim.collectionPointId}`, SK: `INVENTORY#${line.itemType}` }, UpdateExpression: "SET reserved = reserved - :qty, delivered = delivered + :qty, updatedAt = :now", ConditionExpression: "reserved >= :qty", ExpressionAttributeValues: { ":qty": line.quantity, ":now": now } } },
    { Update: { TableName: tableName, Key: { PK: `REQUEST#${claim.requestId}`, SK: `ITEM#${line.itemType}` }, UpdateExpression: "SET reserved = reserved - :qty, fulfilled = fulfilled + :qty, updatedAt = :now", ConditionExpression: "reserved >= :qty", ExpressionAttributeValues: { ":qty": line.quantity, ":now": now } } },
  ]);
  const orgChecks = orgCond ? [
    { ConditionCheck: { TableName: tableName, Key: { PK: `COLLECTION_POINT#${claim.collectionPointId}`, SK: "METADATA" }, ConditionExpression: `attribute_exists(PK) AND ${orgCond.expr}`, ExpressionAttributeValues: orgCond.values } },
    { ConditionCheck: { TableName: tableName, Key: { PK: `REQUEST#${claim.requestId}`, SK: "METADATA" }, ConditionExpression: `attribute_exists(PK) AND ${orgCond.expr}`, ExpressionAttributeValues: orgCond.values } },
  ] : [];
  try {
    await doc.send(new TransactWriteCommand({ TransactItems: [
      ...orgChecks,
      { Put: { TableName: tableName, Item: { ...opKey, payloadHash, claimId: input.claimId, ...(input.orgId ? { orgId: input.orgId } : {}), result: { complete, remaining }, entityType: "RECEIPT_OPERATION", createdAt: now, expiresAt }, ConditionExpression: "attribute_not_exists(PK)" } },
      { Update: { TableName: tableName, Key: claimKey, UpdateExpression: "SET receiptVersion = :nextVersion, receivedQuantities = :received, receiptHistory = list_append(if_not_exists(receiptHistory, :empty), :receipt), #status = :status, updatedAt = :now" + (complete ? ", statusHistory = list_append(statusHistory, :event)" : ""), ConditionExpression: "#status = :expected AND (attribute_not_exists(receiptVersion) OR receiptVersion = :version)" + (orgCond ? ` AND ${orgCond.expr}` : ""), ExpressionAttributeNames: { "#status": "status" }, ExpressionAttributeValues: { ":nextVersion": version + 1, ":version": version, ":received": next, ":empty": [], ":receipt": [receipt], ":status": complete ? "DELIVERED" : "PICKED_UP", ":expected": "PICKED_UP", ":now": now, ...(orgCond ? orgCond.values : {}), ...(complete ? { ":event": [{ status: "DELIVERED", at: now, actor: input.actor }] } : {}) } } },
      ...changes,
    ] }));
    return { replay: false, complete, remaining };
  } catch (error) {
    if (error && typeof error === "object" && "name" in error && error.name === "TransactionCanceledException") {
      logEvent("warn", "dynamodb.transaction_canceled", {
        operation: "recordPartialReceipt",
        orgId: input.orgId,
        claimId: input.claimId,
        cancellationCodes: extractTransactionCancellationCodes(error),
      });
      const existing = await doc.send(new GetCommand({ TableName: tableName, Key: opKey, ConsistentRead: true }));
      if (existing.Item) {
        assertItemBelongsToOrg(existing.Item.orgId, input.orgId, "receipt operation");
        assertIdempotencyNotExpired(existing.Item);
        if (existing.Item.payloadHash !== payloadHash) throw new Error("CONFLICT: Receipt operation ID already used");
        return replayReceiptResult(existing.Item);
      }
      throw new Error("CONFLICT: Receipt or inventory changed; refresh and retry with the same operation ID");
    }
    throw error;
  }
}
