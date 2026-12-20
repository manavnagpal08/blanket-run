# Production & Release Review — RELAY – The Blanket Run

> **Connecting resources. Coordinating relief.**

## Deployment Snapshot
The fictional-data HTTPS demo is hosted on AWS Amplify (`https://blanket-run-1gobed.amplify.app`, auto-deploying from `master` via `amplify.jsonc`). It uses Cognito authentication with a verified membership registry, a server-side session signing secret, separate DynamoDB business tables per organisation (`ORG_TABLE_MAP`), and S3 shift-handoff archiving.

Earlier live smoke tests (18 December 2026) verified sign-in, north/south table separation, cross-organisation and role denial, claim/pickup flow, partial receipts, reconciliation, CSV export, S3 archive presigned download, and logout/revocation. On 20 December, live sign-in, dashboard, and health checks succeeded with DynamoDB, Cognito, and S3 reported healthy. The full test suite passed, and the opt-in tenant integration test also passed separately against temporary AWS tables. These checks do not replace independent security review or a full production readiness assessment.

## Completed Backend Hardening
- **Organisation-level data isolation:** Server-derived `orgId`, strict unscoped-record rejection, and atomic `orgId` conditions in transactions (`src/lib/db/tenant-scope.ts`).
- **Inventory concurrency protection:** Conditional `TransactWriteItems`, positive safe integer guards, duplicate-line rejection, and canonical sorted-line receipt/reconciliation hashes.
- **API idempotency:** 7-day `expiresAt` expiry enforcement, org-scoped hash checks, exact receipt replay results, and `409` mismatch rejection.
- **Actual AWS health verification:** Real read-only probes (`DescribeTable`, Cognito JWKS, organisation-scoped S3 listing, optional CloudWatch `GetMetricData`) with `4000ms` timeouts, tenant-table resolution, `healthy | degraded | unavailable | not-configured` states, and masked identifiers (`src/lib/aws/health-checks.ts`).
- **Distributed abuse protection:** Replaced process-local `Map` limiting with atomic DynamoDB counters across all API routes (`src/lib/security/rate-limit.ts`), fail-closed `503`, standardized `429` + `Retry-After`, and safe trusted-proxy IP parsing.
- **DynamoDB query efficiency:** Added `GSI1PK`/`GSI1SK` writes on new `INVENTORY`, `REQUEST`, `REQUEST_ITEM`, and `CLAIM` records; added server-side `FilterExpression`/`ProjectionExpression`; removed wasted claims scans on non-conflicting need changes; added org-bound `GSI1`/inventory query helpers and optional dashboard claims pagination.
- **Observability & recovery:** Structured redacted JSON logs with `X-Correlation-Id` (`src/lib/observability/logger.ts`), extended CloudWatch metric names and cost-controlled alarm/log-filter definitions (`src/lib/aws/telemetry.ts`), and safe transaction cancellation reason codes.

## Remaining Tasks Before Production Use
1. **Continue live health checks:** The deployed health endpoint reported DynamoDB, Cognito, and S3 healthy on 20 December 2026. Optional CloudWatch application metrics remain disabled.
2. **DynamoDB TTL:** `expiresAt` is enabled on the control and both tenant tables. TTL deletion is asynchronous and expired idempotency keys can eventually be deleted, so retries outside the seven-day window are not protected by those records.
3. **Monitoring:** Amplify build, access, and runtime logs have 30-day retention. A log-based transaction-failure alarm and SNS email subscription are configured; the recipient must confirm the SNS subscription before receiving alerts. Further alarms and end-to-end notification testing remain.
4. **Verify trusted proxy headers (optional):** Confirm actual Amplify/CloudFront request headers before setting `TRUSTED_PROXY_HOPS` or `TRUSTED_CLIENT_IP_HEADER` (default safely ignores forwarded headers).
5. **Backfill `GSI1PK`/`GSI1SK` on legacy operational records:** Existing `INVENTORY`, `REQUEST`, `REQUEST_ITEM`, and `CLAIM` rows created prior to `124a079` lack `GSI1PK`/`GSI1SK`, so `listLiveDashboardData` still uses a filtered/projected `ScanCommand` until backfilled.
6. **Add request-to-claim index (if claim volume scales):** `loadClaimsForRequest` still scans (projected, org-filtered, only on `proposedRequested < committed`) because there is no `REQUEST#<id>` → `CLAIM#` pointer or `GSI2`.
7. **Monitor auth-table throughput:** Every authenticated API call performs one atomic `UpdateItem` for distributed rate limiting; confirm provisioned WCU or `PAY_PER_REQUEST` billing fits expected volunteer bursts.
8. **Backups, key rotation & S3 lifecycle:** Point-in-time recovery is enabled on the control table and both tenant tables. A 20 December restore drill recovered 25 records matching the source tenant table; the temporary restore table was deleted after verification. Define `SESSION_SECRET` rotation, decide on S3 archive retention, and complete an independent security review.
9. **Cost governance:** The configured $3 monthly AWS Budget sends email alerts (50%, 80%, forecasted 100%) only — it is **not** a hard spending cap.
10. **Legacy code cleanup (later):** The legacy `LOCAL_DEMO_PASSWORD` path (`src/proxy.ts` / `src/lib/security/session-store.ts`), unused groundwork modules (`organization-membership.ts`, `policy.ts`), and `aws-jwt-verify` can be retired after confirming local dev rollback needs.
11. **Live demo seeding:** The coordinator-only seed action adds fictional records each time and is not atomic across the entire dataset. A failed run can leave partial data; use an isolated demo organization and do not treat the action as a reset. An idempotent, transactional seed workflow remains future work.
12. **Account onboarding:** Requests and requested roles are unverified until a coordinator checks the person out of band. Approval creates the Cognito account and membership in several steps, so a failed approval is marked `NEEDS_ADMIN_REVIEW` and must be repaired manually; it is not safe to blindly retry. The application role has `AdminCreateUser` and `AdminAddUserToGroup` on the configured Cognito pool only. The full invitation email flow should be monitored and independently security-reviewed before real-world use.

## Known Scalability Limits
- `listLiveDashboardData` remains a filtered/projected `ScanCommand` until legacy rows are backfilled with `GSI1PK`/`GSI1SK`.
- `loadClaimsForRequest` remains a projected, org-filtered `ScanCommand` for conflict-review reductions only.
- `GET /api/dashboard` computes `rankedCoverage` over all org records before slicing optional `?claimsLimit` pages.
- Unbounded growth of embedded `REQUEST.auditTrail` and `CLAIM.statusHistory` arrays is constrained by DynamoDB's 400 KB item size limit.
