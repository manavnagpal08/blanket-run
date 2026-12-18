import { createHash } from "node:crypto";
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoDocClient, getTableName } from "./client";

type ReceiptLine = { itemType: "blankets" | "jackets"; quantity: number };

/** Record an incremental, self-reported receipt. Unreceived items stay reserved. */
export async function recordPartialReceipt(input: { claimId: string; operationId: string; actor: string; lines: ReceiptLine[]; discrepancy?: string }, tableName = getTableName()) {
  if (!input.claimId || !/^[a-zA-Z0-9_-]{8,128}$/.test(input.operationId) || !input.actor || !input.lines.length || input.lines.length > 2 || new Set(input.lines.map(x => x.itemType)).size !== input.lines.length || input.lines.some(x => !["blankets", "jackets"].includes(x.itemType) || !Number.isSafeInteger(x.quantity) || x.quantity < 0) || !input.lines.some(x => x.quantity > 0) || (input.discrepancy?.length ?? 0) > 300) throw new Error("INVALID_INPUT: Invalid receipt");
  const doc = getDynamoDocClient();
  const payloadHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const opKey = { PK: `RECEIPT_OPERATION#${input.operationId}`, SK: "METADATA" };
  const previous = await doc.send(new GetCommand({ TableName: tableName, Key: opKey, ConsistentRead: true }));
  if (previous.Item) {
    if (previous.Item.payloadHash !== payloadHash) throw new Error("CONFLICT: Receipt operation ID already used");
    return { replay: true };
  }
  const claimKey = { PK: `CLAIM#${input.claimId}`, SK: "METADATA" };
  const result = await doc.send(new GetCommand({ TableName: tableName, Key: claimKey, ConsistentRead: true }));
  const claim = result.Item;
  if (!claim || claim.status !== "PICKED_UP" || !Array.isArray(claim.lines)) throw new Error("CONFLICT: Claim must be picked up");
  const prior = (claim.receivedQuantities ?? {}) as Record<string, number>;
  const totals: Record<string, number> = {};
  for (const line of claim.lines) totals[line.itemType] = line.quantity;
  const next = { ...prior };
  for (const line of input.lines) {
    if (totals[line.itemType] === undefined || (prior[line.itemType] ?? 0) + line.quantity > totals[line.itemType]) throw new Error("INVALID_INPUT: Receipt exceeds claimed quantity");
    next[line.itemType] = (prior[line.itemType] ?? 0) + line.quantity;
  }
  const complete = Object.keys(totals).every(key => (next[key] ?? 0) === totals[key]);
  const now = new Date().toISOString();
  const version = typeof claim.receiptVersion === "number" ? claim.receiptVersion : 0;
  const receipt = { at: now, actor: input.actor, lines: input.lines, discrepancy: input.discrepancy ?? "", operationId: input.operationId, selfReported: true };
  const changes = input.lines.filter(x => x.quantity > 0).flatMap(line => [
    { Update: { TableName: tableName, Key: { PK: `COLLECTION_POINT#${claim.collectionPointId}`, SK: `INVENTORY#${line.itemType}` }, UpdateExpression: "SET reserved = reserved - :qty, delivered = delivered + :qty, updatedAt = :now", ConditionExpression: "reserved >= :qty", ExpressionAttributeValues: { ":qty": line.quantity, ":now": now } } },
    { Update: { TableName: tableName, Key: { PK: `REQUEST#${claim.requestId}`, SK: `ITEM#${line.itemType}` }, UpdateExpression: "SET reserved = reserved - :qty, fulfilled = fulfilled + :qty, updatedAt = :now", ConditionExpression: "reserved >= :qty", ExpressionAttributeValues: { ":qty": line.quantity, ":now": now } } },
  ]);
  try {
    await doc.send(new TransactWriteCommand({ TransactItems: [
      { Put: { TableName: tableName, Item: { ...opKey, payloadHash, claimId: input.claimId, entityType: "RECEIPT_OPERATION", createdAt: now }, ConditionExpression: "attribute_not_exists(PK)" } },
      { Update: { TableName: tableName, Key: claimKey, UpdateExpression: "SET receiptVersion = :nextVersion, receivedQuantities = :received, receiptHistory = list_append(if_not_exists(receiptHistory, :empty), :receipt), #status = :status, updatedAt = :now" + (complete ? ", statusHistory = list_append(statusHistory, :event)" : ""), ConditionExpression: "#status = :expected AND (attribute_not_exists(receiptVersion) OR receiptVersion = :version)", ExpressionAttributeNames: { "#status": "status" }, ExpressionAttributeValues: { ":nextVersion": version + 1, ":version": version, ":received": next, ":empty": [], ":receipt": [receipt], ":status": complete ? "DELIVERED" : "PICKED_UP", ":expected": "PICKED_UP", ":now": now, ...(complete ? { ":event": [{ status: "DELIVERED", at: now, actor: input.actor }] } : {}) } } },
      ...changes,
    ] }));
    return { replay: false, complete, remaining: Object.fromEntries(Object.entries(totals).map(([key, count]) => [key, count - (next[key] ?? 0)])) };
  } catch (error) {
    if (error && typeof error === "object" && "name" in error && error.name === "TransactionCanceledException") throw new Error("CONFLICT: Receipt or inventory changed; refresh and retry with the same operation ID");
    throw error;
  }
}
