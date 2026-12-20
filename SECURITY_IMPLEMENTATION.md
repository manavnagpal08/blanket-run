# Security Implementation — RELAY – The Blanket Run

> **Connecting resources. Coordinating relief.**

This document reflects the security controls currently implemented in the **RELAY – The Blanket Run** codebase and distinguishes them from configuration/verification required in the live AWS environment. Never commit credentials, `.env.local`, session secrets, or real personal data.

## Implemented Controls

### 1. Authentication, Sessions & CSRF
- **Cognito Identity Verification (`src/lib/auth/session.ts`):** Verifies Cognito ID tokens via `jose` against the pool's remote JWKS endpoint (`issuer`, `audience`, `token_use === "id"`). Roles (`coordinator`, `volunteer`) are derived from `cognito:groups` and validated against the administrator-managed membership registry.
- **Revocable Persisted Sessions:** Issues HS256-signed HttpOnly cookies (`br_session`, `SameSite=Lax`, `Secure` in production) backed by `SESSION#<sid>` records in the shared auth/control DynamoDB table (`ConsistentRead: true`). Logout deletes the session record server-side.
- **CSRF & Origin Protection:** Double-submit CSRF cookie/header check (`br_csrf` + `x-csrf-token`) with `timingSafeEqual` on state-changing requests. Same-origin validation uses preconfigured `PUBLIC_HTTPS_ORIGIN` (or loopback in local dev) via `src/lib/security/request-origin.ts` without trusting arbitrary forwarded host/proto headers.
- **Legacy Local Fallback:** A loopback-only `LOCAL_DEMO_PASSWORD` path remains in `src/proxy.ts` (using `src/lib/security/session-store.ts`) for local legacy compatibility. It is bypassed when `COGNITO_USER_POOL_ID` and `SESSION_SECRET` are active.

### 2. Organisation-Level Data Isolation
- **Strict Multi-Org Mode (`src/lib/db/tenant-scope.ts`, `src/lib/db/tenant-table.ts`):** Enabled when `REQUIRE_ORGANIZATION_MEMBERSHIP === "true"`, `PUBLIC_HTTPS_ORIGIN` is set, or `ORG_TABLE_MAP` is configured.
- **Server-Derived Identity:** Every route derives `orgId`, `userId`, and `role` solely from `requireAuth()`. Client-supplied organisation IDs, roles, or volunteer labels are ignored or rejected.
- **Table-Per-Organisation Routing:** Business tables are resolved via server-only `ORG_TABLE_MAP`, validated to ensure distinct tables separate from the auth/control table (`DYNAMODB_TABLE_NAME`).
- **Transactional Ownership Guards:** Every related `COLLECTION_POINT`, `SHELTER`, `REQUEST`, `CLAIM`, and idempotency record is checked before mutation and guarded atomically with `ConditionExpression` / `ConditionCheck` inside `TransactWriteItems` and `UpdateItem`. Unscoped records are rejected in strict mode.
- **Object Ownership:** Volunteers can only read/transition their own claims (`ownerSub === user.userId`). Coordinators are restricted to their verified organisation.
- **Org-Bound Pagination Cursors:** Cursor tokens in `src/lib/db/query-helpers.ts` and `GET /api/dashboard` embed and validate `orgId` to prevent cross-organisation cursor replay.

### 3. Concurrency & Idempotency
- **Atomic Transactions:** Claims, cancellations, deliveries, partial receipts, and reconciliations execute inside DynamoDB `TransactWriteItems` with conditional checks (`available >= qty`, `outstanding >= qty`, `reserved >= qty`, `receiptVersion`, `status`).
- **Input Validation:** Positive safe integer quantities, unique `itemType` lines, Zod schema enforcement, and strict `operationId` regex validation (`/^[a-zA-Z0-9_-]{8,128}$/`).
- **Idempotency & Expiry:** `IDEMPOTENCY#`, `RECEIPT_OPERATION#`, and `RECONCILE#` records persist collision-free SHA-256 payload hashes (including sorted lines, actor/owner, and `orgId`), `expiresAt` (7-day TTL), and exact replay payloads. Reused keys with different payloads return `409 Conflict`; expired keys fail closed.

### 4. Distributed Abuse Protection & Trusted Proxy Handling
- **DynamoDB-Backed Rate Limiting (`src/lib/security/rate-limit.ts`, `src/lib/security/login-limiter.ts`):** All production API routes enforce atomic conditional `UpdateCommand` counters on the shared auth/control table (`RATE_LIMIT#<scope>#<sha256>#<bucket>` and `LOGIN_RATE#<sha256>#<bucket>`). No production route relies on process-local `Map` limiting.
- **Fail-Closed & Consistent 429:** Storage failures fail closed with HTTP `503` and `Retry-After: 5`. Throttled requests return uniform HTTP `429` JSON `{ error, retryAfterSeconds }` with `Retry-After` and `Cache-Control: no-store`.
- **Safe Forwarded-IP Handling:** Ignores `X-Forwarded-For`, `X-Real-IP`, and `CF-Connecting-IP` by default (collapsing untrusted login callers into a shared `60/5m` bucket alongside `5/1m` per-account and `200/5m` global limits). Only trusts client IPs when `TRUSTED_PROXY_HOPS` (rightmost-by-hop) or an allowlisted `TRUSTED_CLIENT_IP_HEADER` (e.g. `cloudfront-viewer-address`) is explicitly configured and validated with `node:net` `isIP()`.

### 5. Security Headers, Health Checks & Safe Logging
- **HTTP Security Headers (`next.config.ts`):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Content-Security-Policy` (`frame-ancestors 'none'`).
- **S3 Archive Safety (`src/lib/aws/s3-archive.ts`):** Strict org-ID regex, `handoffs/<orgId>/` key prefixes, `ServerSideEncryption: "AES256"`, and short-lived presigned URLs (`60s`).
- **Health Endpoint (`GET /api/health`):** Coordinator-only, masked identifiers (`userPoolId: null`, `bucket: null`, `tableName: "tenant-table" | "unconfigured"`), sanitized errors, `Cache-Control: no-store`, and real read-only probes with `4000ms` timeouts.
- **Structured Redacted Logging (`src/lib/observability/logger.ts`):** Emits single-line JSON with `X-Correlation-Id`, strips CR/LF, and recursively redacts credentials, tokens, cookies, emails, actor labels, notes, discrepancies, and idempotency keys.

## Live AWS Verification & Remaining Controls
- **DynamoDB TTL:** Enable TTL on attribute `expiresAt` on the auth/control table (`SESSION#`, `LOGIN_RATE#`, `RATE_LIMIT#`) and every tenant business table (`IDEMPOTENCY#`, `RECEIPT_OPERATION#`, `RECONCILE#`).
- **Trusted Proxy Settings:** Verify actual Amplify/CloudFront headers before setting `TRUSTED_PROXY_HOPS` or `TRUSTED_CLIENT_IP_HEADER`.
- **Cognito App Client Settings:** Confirm app clients cannot write `custom:orgId` or assign `cognito:groups`.
- **IAM Least Privilege:** Restrict the Amplify SSR role to the exact auth table, tenant tables, `handoffs/<orgId>/*` S3 prefixes, Cognito read/auth actions, and optional CloudWatch metric actions.
- **Edge Protection & HSTS:** Consider AWS WAF / Amplify Firewall rules for volumetric DDoS protection (incurs extra cost) and HSTS at the HTTPS edge.
- **Legacy Modules:** `src/lib/security/organization-membership.ts`, `src/lib/security/policy.ts`, and the `aws-jwt-verify` dependency remain in the repo as unused earlier groundwork (not wired to production routes); `checkRateLimit` in `rate-limit.ts` is deprecated and kept bounded solely for `authz.test.ts`.
