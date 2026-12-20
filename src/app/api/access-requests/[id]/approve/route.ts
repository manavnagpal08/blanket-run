import { AdminAddUserToGroupCommand, AdminCreateUserCommand, CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { getDynamoDocClient, getTableName } from "@/lib/db/client";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { logEvent } from "@/lib/observability/logger";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const coordinator = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const limited = await enforceRateLimit({ scope: "access-request-approve", limit: 10, windowMs: 60_000, key: `${coordinator.orgId}:${coordinator.userId}` });
    if (limited) return limited;
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("INVALID_INPUT: Invalid request ID.");
    const pool = process.env.COGNITO_USER_POOL_ID;
    if (!pool) throw new Error("SERVER_CONFIG: Account provisioning is not configured.");
    const doc = getDynamoDocClient();
    const TableName = getTableName();
    const Key = { PK: `ACCESS_REQUEST#${coordinator.orgId}`, SK: `REQUEST#${id}` };
    const existing = await doc.send(new GetCommand({ TableName, Key, ConsistentRead: true }));
    const item = existing.Item;
    const now = Math.floor(Date.now() / 1000);
    if (!item || item.organizationId !== coordinator.orgId || item.status !== "PENDING" || typeof item.expiresAt !== "number" || item.expiresAt <= now || !["volunteer", "coordinator"].includes(item.requestedRole) || typeof item.email !== "string") throw new Error("NOT_FOUND: Pending request not found.");
    let stage = "create-user";
    try {
      await doc.send(new UpdateCommand({ TableName, Key, UpdateExpression: "SET #status = :working, reviewedBy = :reviewer", ConditionExpression: "#status = :pending AND organizationId = :org AND expiresAt > :now", ExpressionAttributeNames: { "#status": "status" }, ExpressionAttributeValues: { ":working": "PROVISIONING", ":pending": "PENDING", ":reviewer": coordinator.userId, ":org": coordinator.orgId, ":now": now } }));
    } catch { throw new Error("CONFLICT: This request is no longer pending."); }
    try {
      const cognito = new CognitoIdentityProviderClient({ region: process.env.AWS_REGION || "us-east-1" });
      // Suppress the first message until group and membership are both in place.
      const created = await cognito.send(new AdminCreateUserCommand({ UserPoolId: pool, Username: item.email, UserAttributes: [{ Name: "email", Value: item.email }], MessageAction: "SUPPRESS" }));
      const username = created.User?.Username;
      const subject = created.User?.Attributes?.find((attribute) => attribute.Name === "sub")?.Value;
      if (!username || !subject) throw new Error("Cognito did not return a subject.");
      stage = "assign-role";
      await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: pool, Username: username, GroupName: item.requestedRole }));
      stage = "store-membership";
      await doc.send(new PutCommand({ TableName, Item: { PK: `MEMBERSHIP#${subject}`, SK: `ORG#${coordinator.orgId}`, entityType: "MEMBERSHIP", subject, organizationId: coordinator.orgId, role: item.requestedRole, active: true, createdAt: new Date().toISOString() }, ConditionExpression: "attribute_not_exists(PK) AND attribute_not_exists(SK)" }));
      stage = "send-invitation";
      // Email-username pools require the email address for AdminCreateUser RESEND.
      await cognito.send(new AdminCreateUserCommand({ UserPoolId: pool, Username: item.email, DesiredDeliveryMediums: ["EMAIL"], MessageAction: "RESEND" }));
      stage = "complete-request";
      await doc.send(new UpdateCommand({ TableName, Key, UpdateExpression: "SET #status = :approved, reviewedAt = :now", ExpressionAttributeNames: { "#status": "status" }, ExpressionAttributeValues: { ":approved": "APPROVED", ":now": new Date().toISOString() } }));
      return NextResponse.json({ approved: true });
    } catch (error) {
      // Never automatically retry a partially provisioned account: an administrator must investigate.
      logEvent("error", "account.provisioning_failed", { orgId: coordinator.orgId, stage, errorName: error instanceof Error ? error.name : "UnknownError" });
      await doc.send(new UpdateCommand({ TableName, Key, UpdateExpression: "SET #status = :failed, reviewedAt = :now", ExpressionAttributeNames: { "#status": "status" }, ExpressionAttributeValues: { ":failed": "NEEDS_ADMIN_REVIEW", ":now": new Date().toISOString() } }));
      throw new Error("SERVICE_UNAVAILABLE: Account provisioning needs administrator review. Do not retry this request.");
    }
  } catch (error) { return handleApiError(error); }
}
