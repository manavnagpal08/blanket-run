import { QueryCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoDocClient } from "./client";

/** Read all item lines by request partition, including every page. */
export async function loadRequestItems(tableName: string, requestId: string) {
  const doc = getDynamoDocClient();
  const items: Record<string, unknown>[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await doc.send(new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `REQUEST#${requestId}`, ":prefix": "ITEM#" },
      ConsistentRead: true,
      ExclusiveStartKey: cursor,
    }));
    if (page.Items) items.push(...page.Items);
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  return items;
}

/** Current schema has no request-to-claim index; scan every page for correctness. */
export async function loadClaimsForRequest(tableName: string, requestId: string) {
  const doc = getDynamoDocClient();
  const items: Record<string, unknown>[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await doc.send(new ScanCommand({
      TableName: tableName,
      ConsistentRead: true,
      FilterExpression: "entityType = :et AND requestId = :reqId",
      ExpressionAttributeValues: { ":et": "CLAIM", ":reqId": requestId },
      ExclusiveStartKey: cursor,
    }));
    if (page.Items) items.push(...page.Items);
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  return items;
}
