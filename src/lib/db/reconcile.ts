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

/** Return or write off all remaining goods for a picked-up claim, atomically. */
export async function reconcileClaim(input: { claimId: string; operationId: string; actor: string; orgId?: string; lines: Array<{ itemType: "blankets" | "jackets"; returned: number; lost: number }> }, tableName = getTableName()) {
  if (!input.claimId || !input.actor || !/^[\w-]{8,128}$/.test(input.operationId) || !input.lines.length || input.lines.length > 2 || new Set(input.lines.map(x => x.itemType)).size !== input.lines.length || input.lines.some(x => !["blankets", "jackets"].includes(x.itemType) || !Number.isSafeInteger(x.returned) || !Number.isSafeInteger(x.lost) || x.returned < 0 || x.lost < 0)) throw new Error("INVALID_INPUT: Invalid reconciliation");
  assertOrgScopeRequired(input.orgId);
  const doc = getDynamoDocClient();
  const normalizedLines = [...input.lines]
    .sort((a, b) => a.itemType.localeCompare(b.itemType))
    .map((line) => ({ itemType: line.itemType, returned: line.returned, lost: line.lost }));
  const hash = createHash("sha256")
    .update(
      JSON.stringify({
        claimId: input.claimId,
        operationId: input.operationId,
        actor: input.actor,
        orgId: input.orgId ?? "",
        lines: normalizedLines,
      })
    )
    .digest("hex");
  const opKey = { PK: `RECONCILE#${input.operationId}`, SK: "METADATA" };
  const old = await doc.send(new GetCommand({ TableName: tableName, Key: opKey, ConsistentRead: true }));
  if (old.Item) {
    assertItemBelongsToOrg(old.Item.orgId, input.orgId, "reconciliation operation");
    assertIdempotencyNotExpired(old.Item);
    if (old.Item.hash !== hash) throw new Error("CONFLICT: Operation ID reused");
    return { replay: true };
  }
  const claimKey = { PK: `CLAIM#${input.claimId}`, SK: "METADATA" };
  const claim = (await doc.send(new GetCommand({ TableName: tableName, Key: claimKey, ConsistentRead: true }))).Item;
  if (!claim || claim.status !== "PICKED_UP" || !Array.isArray(claim.lines)) throw new Error("CONFLICT: Claim must be picked up");
  assertItemBelongsToOrg(claim.orgId, input.orgId, "claim");
  const orgCond = orgConditionClause(input.orgId);
  const received = (claim.receivedQuantities ?? {}) as Record<string, number>;
  if (claim.lines.length !== input.lines.length || claim.lines.some((line: { itemType: string; quantity: number }) => { const entry = input.lines.find(x => x.itemType === line.itemType); return !entry || entry.returned + entry.lost !== line.quantity - (received[line.itemType] ?? 0); })) throw new Error("INVALID_INPUT: Account for every unreceived item");
  const version = typeof claim.receiptVersion === "number" ? claim.receiptVersion : 0;
  const now = new Date().toISOString();
  const expiresAt = idempotencyExpiresAt();
  const changes = input.lines.filter(x => x.returned + x.lost > 0).flatMap(line => {
    const qty = line.returned + line.lost;
    return [
      { Update: { TableName: tableName, Key: { PK: `COLLECTION_POINT#${claim.collectionPointId}`, SK: `INVENTORY#${line.itemType}` }, UpdateExpression: "SET reserved = reserved - :qty, available = available + :returned, updatedAt = :now ADD writtenOff :lost", ConditionExpression: "reserved >= :qty", ExpressionAttributeValues: { ":qty": qty, ":returned": line.returned, ":lost": line.lost, ":now": now } } },
      { Update: { TableName: tableName, Key: { PK: `REQUEST#${claim.requestId}`, SK: `ITEM#${line.itemType}` }, UpdateExpression: "SET reserved = reserved - :qty, outstanding = outstanding + :qty, updatedAt = :now", ConditionExpression: "reserved >= :qty", ExpressionAttributeValues: { ":qty": qty, ":now": now } } },
    ];
  });
  const orgChecks = orgCond ? [
    { ConditionCheck: { TableName: tableName, Key: { PK: `COLLECTION_POINT#${claim.collectionPointId}`, SK: "METADATA" }, ConditionExpression: `attribute_exists(PK) AND ${orgCond.expr}`, ExpressionAttributeValues: orgCond.values } },
    { ConditionCheck: { TableName: tableName, Key: { PK: `REQUEST#${claim.requestId}`, SK: "METADATA" }, ConditionExpression: `attribute_exists(PK) AND ${orgCond.expr}`, ExpressionAttributeValues: orgCond.values } },
  ] : [];
  for (let attempt = 0; attempt < 4; attempt++) try {
    await doc.send(new TransactWriteCommand({ TransactItems: [
      ...orgChecks,
      { Put: { TableName: tableName, Item: { ...opKey, hash, claimId: input.claimId, ...(input.orgId ? { orgId: input.orgId } : {}), createdAt: now, expiresAt }, ConditionExpression: "attribute_not_exists(PK)" } },
      { Update: { TableName: tableName, Key: claimKey, UpdateExpression: "SET #status = :status, reconciliation = :detail, updatedAt = :now, statusHistory = list_append(statusHistory, :event)", ConditionExpression: "#status = :expected AND (attribute_not_exists(receiptVersion) OR receiptVersion = :version)" + (orgCond ? ` AND ${orgCond.expr}` : ""), ExpressionAttributeNames: { "#status": "status" }, ExpressionAttributeValues: { ":status": "RECONCILED", ":expected": "PICKED_UP", ":version": version, ":detail": { lines: input.lines, actor: input.actor, at: now }, ":now": now, ...(orgCond ? orgCond.values : {}), ":event": [{ status: "RECONCILED", actor: input.actor, at: now }] } } },
      ...changes,
    ] }));
    return { replay: false };
  } catch (error) {
    if (error && typeof error === "object" && "name" in error && error.name === "TransactionCanceledException") {
      logEvent("warn", "dynamodb.transaction_canceled", {
        operation: "reconcileClaim",
        orgId: input.orgId,
        claimId: input.claimId,
        attempt: attempt + 1,
        cancellationCodes: extractTransactionCancellationCodes(error),
      });
      if (attempt < 3) {
        await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1) + Math.floor(Math.random() * 100)));
        const existing = await doc.send(new GetCommand({ TableName: tableName, Key: opKey, ConsistentRead: true }));
        if (existing.Item) {
          assertItemBelongsToOrg(existing.Item.orgId, input.orgId, "reconciliation operation");
          assertIdempotencyNotExpired(existing.Item);
          if (existing.Item.hash !== hash) throw new Error("CONFLICT: Operation ID reused");
          return { replay: true };
        }
        continue;
      }
      throw new Error("CONFLICT: Claim changed; refresh and retry");
    }
    throw error;
  }
  throw new Error("CONFLICT: Reconciliation did not complete");
}
