import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoDocClient, getTableName } from "@/lib/db/client";

/** Admin-provisioned, unique membership. Never accepts organization IDs from the client. */
export async function resolveVerifiedMembership(subject: string, role: string): Promise<string | null> {
  if (!subject || !["coordinator", "volunteer"].includes(role)) return null;
  const records: Record<string, unknown>[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await getDynamoDocClient().send(new QueryCommand({
      TableName: getTableName(),
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `MEMBERSHIP#${subject}`, ":prefix": "ORG#" },
      ConsistentRead: true,
      ExclusiveStartKey: cursor,
    }));
    records.push(...(page.Items ?? []));
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  const active = records.filter(r => r.subject === subject && r.active === true);
  if (active.length !== 1) return null;
  const record = active[0];
  return record.role === role && typeof record.organizationId === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(record.organizationId) && record.SK === `ORG#${record.organizationId}` ? record.organizationId : null;
}
