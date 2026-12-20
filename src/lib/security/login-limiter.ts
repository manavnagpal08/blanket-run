import { createHash } from "node:crypto";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoDocClient, getTableName } from "@/lib/db/client";

/** Fixed-window per-account attempt budget shared by server instances with safe retry metadata. */
export async function consumeLoginAttemptWithRetry(
  username: string,
  nowMs = Date.now()
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const windowMs = 60_000;
  const bucket = Math.floor(nowMs / windowMs);
  const windowEndMs = (bucket + 1) * windowMs;
  const retryAfterSeconds = Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000));
  const digest = createHash("sha256").update(username.trim().toLowerCase()).digest("hex");
  try {
    await getDynamoDocClient().send(new UpdateCommand({
      TableName: getTableName(),
      Key: { PK: `LOGIN_RATE#${digest}#${bucket}`, SK: "METADATA" },
      UpdateExpression: "SET entityType = :type, expiresAt = :expiry ADD attempts :one",
      ConditionExpression: "attribute_not_exists(attempts) OR attempts < :limit",
      ExpressionAttributeValues: { ":type": "LOGIN_RATE", ":expiry": (bucket + 2) * 60, ":one": 1, ":limit": 5 },
    }));
    return { allowed: true, retryAfterSeconds: 0 };
  } catch (error) {
    if (error && typeof error === "object" && "name" in error && error.name === "ConditionalCheckFailedException") {
      return { allowed: false, retryAfterSeconds };
    }
    throw error;
  }
}

/** Fixed-window per-account attempt budget shared by server instances. */
export async function consumeLoginAttempt(username: string, nowMs = Date.now()): Promise<boolean> {
  const result = await consumeLoginAttemptWithRetry(username, nowMs);
  return result.allowed;
}
