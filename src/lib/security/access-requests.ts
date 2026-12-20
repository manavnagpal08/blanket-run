import { randomUUID } from "node:crypto";
import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { z } from "zod";
import { getDynamoDocClient, getTableName } from "@/lib/db/client";

export const accessRequestSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(120),
  organizationId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  requestedRole: z.enum(["coordinator", "volunteer"]),
});
export type AccessRequestInput = z.infer<typeof accessRequestSchema>;

export async function submitAccessRequest(input: AccessRequestInput) {
  const id = randomUUID();
  const now = new Date();
  await getDynamoDocClient().send(new PutCommand({
    TableName: getTableName(),
    Item: { PK: `ACCESS_REQUEST#${input.organizationId}`, SK: `REQUEST#${id}`, entityType: "ACCESS_REQUEST", id, ...input, status: "PENDING", createdAt: now.toISOString(), expiresAt: Math.floor(now.getTime() / 1000) + 30 * 24 * 3600 },
    ConditionExpression: "attribute_not_exists(PK) AND attribute_not_exists(SK)",
  }));
}

export async function listAccessRequests(orgId: string) {
  const result = await getDynamoDocClient().send(new QueryCommand({
    TableName: getTableName(),
    KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
    FilterExpression: "#status = :pending",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: { ":pk": `ACCESS_REQUEST#${orgId}`, ":prefix": "REQUEST#", ":pending": "PENDING" },
    Limit: 100,
  }));
  return (result.Items ?? []).map(({ id, name, email, requestedRole, createdAt }) => ({ id, name, email, requestedRole, createdAt }));
}
