import { QueryCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoDocClient } from "./client";
import { assertOrgScopeRequired, matchesExpectedOrg } from "./tenant-scope";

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
      ProjectionExpression: "itemType, requested, reserved, fulfilled",
      ConsistentRead: true,
      ExclusiveStartKey: cursor,
    }));
    if (page.Items) items.push(...page.Items);
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  return items;
}

/**
 * Current schema has no request-to-claim GSI; scan every page with server-side
 * filtering and minimal projection so empty filtered pages are handled correctly.
 */
export async function loadClaimsForRequest(
  tableName: string,
  requestId: string,
  orgId?: string
) {
  assertOrgScopeRequired(orgId);
  const doc = getDynamoDocClient();
  const items: Record<string, unknown>[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await doc.send(new ScanCommand({
      TableName: tableName,
      ConsistentRead: true,
      FilterExpression:
        "entityType = :et AND requestId = :reqId" +
        (orgId ? " AND orgId = :orgId" : ""),
      ExpressionAttributeNames: { "#id": "id", "#status": "status", "#lines": "lines" },
      ProjectionExpression: "#id, orgId, requestId, #status, #lines",
      ExpressionAttributeValues: {
        ":et": "CLAIM",
        ":reqId": requestId,
        ...(orgId ? { ":orgId": orgId } : {}),
      },
      ExclusiveStartKey: cursor,
    }));
    if (page.Items) {
      for (const item of page.Items) {
        if (!orgId || matchesExpectedOrg(item.orgId, orgId)) {
          items.push(item);
        }
      }
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  return items;
}
