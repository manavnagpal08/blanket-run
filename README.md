# RELAY – The Blanket Run

> **Connecting resources. Coordinating relief.**

**RELAY – The Blanket Run** is a volunteer coordination application for winter blanket and jacket distribution, built with Next.js (App Router, TypeScript, Tailwind CSS) and AWS services (Amazon DynamoDB, Amazon Cognito, Amazon S3, Amazon CloudWatch, and AWS Amplify).

**Hosted Demo (Fictional Data):** https://blanket-run-1gobed.amplify.app  
For local development, run `npm run dev` and open `http://127.0.0.1:3000/login`. Demo credentials are stored strictly in the ignored local `.env.local` file (`DEMO_TEST_PASSWORD` / Cognito test users) and must never be committed or published.

> **Release status:** The application implements organisation-level data isolation, atomic DynamoDB inventory transactions, API idempotency with expiry, live-probe AWS health checks, DynamoDB-backed distributed rate limiting with safe proxy handling, query projections/pagination with `GSI1` write population, and structured redacted JSON logging. It remains a **fictional-data demonstration** until the deployment tasks listed in [`PRODUCTION_REVIEW.md`](PRODUCTION_REVIEW.md) (such as DynamoDB TTL activation, CloudWatch log alarms/retention, backups, and legacy `GSI1` backfill) are completed and verified against live AWS. AWS Budgets sends email alerts only and does not enforce a hard spending ceiling.

---

## Core Technical Capabilities

1. **Sample Mode & Live AWS Mode**
   - Separates in-memory fictional sample data from live Amazon DynamoDB persistence.
2. **Organisation-Level Data Isolation**
   - Derives `orgId`, `userId`, and `role` exclusively from verified server-side Cognito/session state — never from client-supplied payloads or headers.
   - Routes each organisation to its own DynamoDB business table via server-only `ORG_TABLE_MAP` (`src/lib/db/tenant-table.ts`), distinct from the shared auth/control table (`DYNAMODB_TABLE_NAME`).
   - Enforces `orgId` ownership checks and atomic conditional expressions (`ConditionCheck` / `ConditionExpression`) across all reads and transactional mutations (`src/lib/db/tenant-scope.ts`), rejecting unscoped records in strict multi-organisation mode.
3. **Atomic Claims, Receipts & Reconciliation (`TransactWriteItems`)**
   - Reserves collection-point inventory (`available >= qty`) and shelter demand (`outstanding >= qty`) atomically in a single conditional DynamoDB transaction.
   - Enforces conditional lifecycle transitions: `CLAIMED → PICKED_UP → DELIVERED` and `CLAIMED → CANCELLED`.
   - Supports coordinator-only incremental partial receipts (`POST /api/claims/[id]/receipt`) and full reconciliation of unreceived stock (`POST /api/claims/[id]/reconcile`) returning units to stock or recording write-offs atomically while keeping invariants balanced.
   - Enforces SHA-256 payload-bound idempotency (`IDEMPOTENCY#`, `RECEIPT_OPERATION#`, `RECONCILE#`) with 7-day `expiresAt` timestamps, exact replay responses, and `409 Conflict` rejection on mismatched payloads or expired keys.
4. **Changed-Need-During-Delivery**
   - Applies increases or valid reductions (`proposedRequested >= reserved + fulfilled`) atomically with conditional checks on `reserved`, `fulfilled`, and `updatedAt`.
   - Flags reductions below committed quantities for coordinator review without altering stock, demand, or active claims.
5. **Distributed Abuse Protection**
   - Replaces process-local in-memory limiting across all API routes with atomic fixed-window DynamoDB counters (`RATE_LIMIT#` and `LOGIN_RATE#`) on the shared auth/control table (`src/lib/security/rate-limit.ts`, `src/lib/security/login-limiter.ts`).
   - Fails closed (`503 Service Unavailable`) if rate-limit storage is unavailable, ignores spoofed leftmost `X-Forwarded-For` headers by default, and returns consistent HTTP `429` responses with `Retry-After` and `Cache-Control: no-store`.
6. **Actual AWS Health Verification (`GET /api/health`)**
   - Coordinator-only endpoint (`src/lib/aws/health-checks.ts`) executing read-only connectivity probes with a `4000ms` timeout against the tenant-resolved DynamoDB table (`DescribeTable`), Cognito JWKS endpoint, the organisation's S3 archive prefix, and CloudWatch (`GetMetricData` when enabled).
   - Reports distinct `healthy`, `degraded`, `unavailable`, and `not-configured` states while masking raw identifiers and sanitizing AWS errors.
7. **Observability & Query Efficiency**
   - Single-line structured JSON logs (`src/lib/observability/logger.ts`) with validated `X-Correlation-Id` propagation, recursive PII/secret redaction, and safe DynamoDB transaction cancellation codes.
   - Optional CloudWatch custom metrics (`ENABLE_CLOUDWATCH_METRICS === "true"`) and reusable log-filter alarm definitions (`RECOMMENDED_CLOUDWATCH_ALARMS` in `src/lib/aws/telemetry.ts`).
   - Populates existing `GSI1PK` / `GSI1SK` keys on all new `INVENTORY`, `REQUEST`, `REQUEST_ITEM`, and `CLAIM` writes (alongside existing `COLLECTION_POINT` and `SHELTER` records), adds server-side `FilterExpression` / `ProjectionExpression` on remaining scans, eliminates wasted scans on non-conflicting need updates, and provides org-bound cursor pagination (`src/lib/db/query-helpers.ts`, optional `?claimsLimit` / `?claimsCursor` on `GET /api/dashboard`).

---

## AWS Architecture

| Service | Usage | Status |
| --- | --- | --- |
| **Amazon DynamoDB** | Single-table auth/control table (`SESSION#`, `MEMBERSHIP#`, `LOGIN_RATE#`, `RATE_LIMIT#`) + separate per-organisation business tables via `ORG_TABLE_MAP` | Implemented in code; requires `expiresAt` TTL & legacy `GSI1` backfill in AWS |
| **Amazon Cognito** | Server-side JWT verification (`jose`) against pool JWKS, `USER_PASSWORD_AUTH` login flow, revocable HttpOnly sessions, double-submit CSRF | Implemented in code; pool/client managed in Amplify env |
| **Amazon S3** | Org-prefixed shift handoff archive (`handoffs/<orgId>/...`) with SSE-AES256 and short-lived presigned downloads (`src/lib/aws/s3-archive.ts`) | Implemented & configurable via `S3_ARCHIVE_BUCKET` |
| **Amazon CloudWatch** | Structured JSON logs on stdout/stderr; optional custom metrics (`BlanketRun/Operations`) gated by `ENABLE_CLOUDWATCH_METRICS` | Implemented; log filters, alarms & retention configured in AWS |
| **AWS Amplify** | Next.js SSR build & hosting (`amplify.jsonc`, auto-deploys from `master`) | Configured for `https://blanket-run-1gobed.amplify.app` |

### DynamoDB Entity Key Schema (Business Tables)
- `COLLECTION_POINT#<id>` / `METADATA` (`GSI1PK=ORG#<orgId>`, `GSI1SK=COLLECTION_POINT#<id>`)
- `COLLECTION_POINT#<id>` / `INVENTORY#<itemType>` (`GSI1PK=ORG#<orgId>`, `GSI1SK=INVENTORY#<cpId>#<itemType>` on new writes)
- `SHELTER#<id>` / `METADATA` (`GSI1PK=ORG#<orgId>`, `GSI1SK=SHELTER#<id>`)
- `REQUEST#<id>` / `METADATA` (`GSI1PK=ORG#<orgId>`, `GSI1SK=REQUEST#<id>` on new writes)
- `REQUEST#<id>` / `ITEM#<itemType>` (`GSI1PK=ORG#<orgId>`, `GSI1SK=REQUEST_ITEM#<reqId>#<itemType>` on new writes)
- `CLAIM#<id>` / `METADATA` (`GSI1PK=ORG#<orgId>`, `GSI1SK=CLAIM#<id>` on new writes)
- `IDEMPOTENCY#<key>`, `RECEIPT_OPERATION#<opId>`, `RECONCILE#<opId>` / `METADATA` (`expiresAt` 7-day TTL)

---

## Local Development

1. Authenticate your local AWS CLI session (never store AWS credentials in `.env` or Git):
   ```powershell
   aws login --remote
   ```
2. Ensure required DynamoDB tables exist in your AWS region (default `us-east-1`).
3. If `.env.local` does not exist, copy `.env.example` to `.env.local` and configure required values without overwriting existing local credentials:
   ```powershell
   if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
   ```
4. Install dependencies and start the loopback dev server:
   ```powershell
   npm install
   npm run dev
   ```
   Open `http://127.0.0.1:3000`.

---

## Verification Commands

```powershell
npm run typecheck
npm test
npm run build
```

Note: Several integration tests (`authz.test.ts`, `changed-need.test.ts`, `claims.test.ts`, `partial-receipts.integration.test.ts`, `repository.test.ts`) require active AWS credentials and `DEMO_TEST_PASSWORD` in `.env.local`; `tenant-isolation.integration.test.ts` is opt-in (`RUN_TENANT_INTEGRATION=1`). On Windows inside OneDrive folders where Turbopack junctions can fail with `os error 5`, use `npx next build --webpack`.

---

## Technical Documents

- [`SECURITY_IMPLEMENTATION.md`](SECURITY_IMPLEMENTATION.md) — Current security controls and deployment verification requirements
- [`PRODUCTION_REVIEW.md`](PRODUCTION_REVIEW.md) — Deployment review, completed hardening, and remaining operational work
- [`DEPLOYMENT.md`](DEPLOYMENT.md) — Amplify deployment workflow and pre-push checks
- [`ORGANIZATION_ISOLATION_PLAN.md`](ORGANIZATION_ISOLATION_PLAN.md) · [`HTTPS_DEPLOYMENT_PLAN.md`](HTTPS_DEPLOYMENT_PLAN.md)
