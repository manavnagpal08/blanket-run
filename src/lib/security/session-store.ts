import { DeleteCommand, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoDocClient, getTableName } from "@/lib/db/client";

export async function createSession(id: string, sub: string, role: string, exp: number) {
  await getDynamoDocClient().send(new PutCommand({ TableName: getTableName(), Item: { PK: `SESSION#${id}`, SK: "METADATA", sub, role, exp, expiresAt: exp, entityType: "SESSION" }, ConditionExpression: "attribute_not_exists(PK)" }));
}
export async function sessionActive(id: string, sub: string, role: string): Promise<boolean> {
  const result = await getDynamoDocClient().send(new GetCommand({ TableName: getTableName(), Key: { PK: `SESSION#${id}`, SK: "METADATA" }, ConsistentRead: true }));
  return !!result.Item && result.Item.sub === sub && result.Item.role === role && typeof result.Item.exp === "number" && result.Item.exp > Date.now() / 1000;
}
export async function revokeSession(id: string) {
  await getDynamoDocClient().send(new DeleteCommand({ TableName: getTableName(), Key: { PK: `SESSION#${id}`, SK: "METADATA" } }));
}
