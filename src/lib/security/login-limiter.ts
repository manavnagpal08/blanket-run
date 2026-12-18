import { createHash } from "node:crypto";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoDocClient, getTableName } from "@/lib/db/client";

/** Fixed-window per-account attempt budget shared by server instances. */
export async function consumeLoginAttempt(username: string, nowMs = Date.now()): Promise<boolean> {
  const bucket = Math.floor(nowMs / 60_000);
  const digest = createHash("sha256").update(username.trim().toLowerCase()).digest("hex");
  try {
    await getDynamoDocClient().send(new UpdateCommand({
      TableName: getTableName(),
      Key: { PK: `LOGIN_RATE#${digest}#${bucket}`, SK: "METADATA" },
      UpdateExpression: "SET entityType = :type, expiresAt = :expiry ADD attempts :one",
      ConditionExpression: "attribute_not_exists(attempts) OR attempts < :limit",
      ExpressionAttributeValues: { ":type": "LOGIN_RATE", ":expiry": (bucket + 2) * 60, ":one": 1, ":limit": 5 },
    }));
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "name" in error && error.name === "ConditionalCheckFailedException") return false;
    throw error;
  }
}
