import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { DeleteCommand, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import { getDynamoDocClient, getTableName } from "@/lib/db/client";
import { membershipRequired } from "@/lib/security/membership-mode";
import { resolveVerifiedMembership } from "@/lib/security/verified-membership";

export type UserRole = "coordinator" | "volunteer";

export interface VerifiedUser {
  userId: string;
  email: string;
  role: UserRole;
  orgId: string;
  sid?: string;
  exp?: number;
}

export const SESSION_COOKIE_NAME = "br_session";
export const CSRF_COOKIE_NAME = "br_csrf";
export const SESSION_TTL_SECONDS = 2 * 60 * 60; // 2 hours

const globalForJwks = globalThis as unknown as {
  cognitoJwks?: ReturnType<typeof createRemoteJWKSet>;
};

function getSessionSecretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("SERVER_CONFIG: SESSION_SECRET is not configured.");
  }
  return new TextEncoder().encode(secret);
}

function getCognitoConfig() {
  const region = process.env.AWS_REGION || "us-east-1";
  const userPoolId = process.env.COGNITO_USER_POOL_ID;
  const clientId = process.env.COGNITO_CLIENT_ID;
  if (!userPoolId || !clientId) {
    throw new Error(
      "SERVER_CONFIG: COGNITO_USER_POOL_ID or COGNITO_CLIENT_ID is not configured."
    );
  }
  return {
    region,
    userPoolId,
    clientId,
    issuer: `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`,
  };
}

export async function verifyCognitoIdToken(
  idToken: string
): Promise<VerifiedUser> {
  const { issuer, clientId } = getCognitoConfig();
  if (!globalForJwks.cognitoJwks) {
    globalForJwks.cognitoJwks = createRemoteJWKSet(
      new URL(`${issuer}/.well-known/jwks.json`)
    );
  }

  const { payload } = await jwtVerify(idToken, globalForJwks.cognitoJwks, {
    issuer,
    audience: clientId,
  });

  if (payload.token_use !== "id") {
    throw new Error("UNAUTHORIZED: Invalid token_use claim.");
  }

  const userId = typeof payload.sub === "string" ? payload.sub : "";
  const email = typeof payload.email === "string" ? payload.email : typeof payload["cognito:username"] === "string" ? payload["cognito:username"] : "";
  let orgId =
    typeof payload["custom:orgId"] === "string" ? payload["custom:orgId"] : "";
  const groups = Array.isArray(payload["cognito:groups"])
    ? (payload["cognito:groups"] as unknown[])
    : [];

  let role: UserRole | null = null;
  if (groups.includes("coordinator")) {
    role = "coordinator";
  } else if (groups.includes("volunteer")) {
    role = "volunteer";
  }

  if (userId && role && membershipRequired()) {
    orgId = (await resolveVerifiedMembership(userId, role)) ?? "";
  }
  if (!userId || !email || !orgId || !role) {
    throw new Error(
      "FORBIDDEN: Account is missing required role group or organization assignment."
    );
  }

  return { userId, email, role, orgId };
}

export async function createSessionToken(
  user: VerifiedUser,
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  const key = getSessionSecretKey();
  return new SignJWT({
    email: user.email,
    role: user.role,
    orgId: user.orgId,
    ...(user.sid ? { sid: user.sid } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.userId)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(key);
}

export async function createPersistedSession(
  user: VerifiedUser,
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<{ token: string; sid: string }> {
  const sid = randomUUID();
  const doc = getDynamoDocClient();
  const nowSec = Math.floor(Date.now() / 1000);
  await doc.send(
    new PutCommand({
      TableName: getTableName(),
      Item: {
        PK: `SESSION#${sid}`,
        SK: "METADATA",
        entityType: "SESSION",
        sid,
        userId: user.userId,
        orgId: user.orgId,
        expiresAt: nowSec + ttlSeconds,
        createdAt: new Date().toISOString(),
      },
    })
  );
  const token = await createSessionToken({ ...user, sid }, ttlSeconds);
  return { token, sid };
}

export async function revokePersistedSession(sid: string): Promise<void> {
  const doc = getDynamoDocClient();
  await doc.send(
    new DeleteCommand({
      TableName: getTableName(),
      Key: { PK: `SESSION#${sid}`, SK: "METADATA" },
    })
  );
}

export async function verifySessionToken(
  token: string
): Promise<VerifiedUser> {
  try {
    const key = getSessionSecretKey();
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
    });
    const userId = typeof payload.sub === "string" ? payload.sub : "";
    const email = typeof payload.email === "string" ? payload.email : "";
    const role = payload.role;
    const orgId = typeof payload.orgId === "string" ? payload.orgId : "";

    if (
      !userId ||
      !email ||
      !orgId ||
      (role !== "coordinator" && role !== "volunteer")
    ) {
      throw new Error("UNAUTHORIZED: Invalid session payload.");
    }

    return {
      userId,
      email,
      role,
      orgId,
      sid: typeof payload.sid === "string" ? payload.sid : undefined,
      exp: payload.exp,
    };
  } catch {
    throw new Error("UNAUTHORIZED: Session is invalid or expired.");
  }
}

export function generateCsrfToken(): string {
  return randomBytes(24).toString("base64url");
}

export function parseCookieHeader(
  cookieHeader: string | null
): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) result[k] = decodeURIComponent(v);
  }
  return result;
}

export function verifyCsrfRequest(request: Request): void {
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const cookieToken = cookies[CSRF_COOKIE_NAME];
  const headerToken = request.headers.get("x-csrf-token");

  if (!cookieToken || !headerToken) {
    throw new Error("FORBIDDEN: Missing CSRF token.");
  }

  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error("FORBIDDEN: Invalid CSRF token.");
  }
}

export async function getOptionalSession(
  request: Request
): Promise<VerifiedUser | null> {
  try {
    return await requireAuth(request, { requireCsrf: false });
  } catch {
    return null;
  }
}

export async function requireAuth(
  request: Request,
  options: {
    allowedRoles?: UserRole[];
    requireCsrf?: boolean;
  } = {}
): Promise<VerifiedUser> {
  const { allowedRoles, requireCsrf = true } = options;
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) {
    throw new Error("UNAUTHORIZED: Authentication required.");
  }

  const user = await verifySessionToken(token);
  if (membershipRequired()) {
    if (!user.sid || user.orgId !== await resolveVerifiedMembership(user.userId, user.role)) {
      throw new Error("UNAUTHORIZED: Active organization membership required.");
    }
  }
  if (user.sid) {
    const doc = getDynamoDocClient();
    const sessRes = await doc.send(
      new GetCommand({
        TableName: getTableName(),
        Key: { PK: `SESSION#${user.sid}`, SK: "METADATA" },
        ConsistentRead: true,
      })
    );
    if (!sessRes.Item || sessRes.Item.userId !== user.userId || sessRes.Item.orgId !== user.orgId || typeof sessRes.Item.expiresAt !== "number" || sessRes.Item.expiresAt <= Math.floor(Date.now() / 1000)) {
      throw new Error("UNAUTHORIZED: Session has been revoked.");
    }
  }

  if (
    requireCsrf &&
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    request.method !== "OPTIONS"
  ) {
    verifyCsrfRequest(request);
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw new Error(
      `FORBIDDEN: Role '${user.role}' is not authorized for this action.`
    );
  }

  return user;
}
