# Production & Release Review — RELAY – The Blanket Run

> **Connecting resources. Coordinating relief.**

## Deployment Snapshot
The fictional-data HTTPS demo is hosted on AWS Amplify (`https://blanket-run-1gobed.amplify.app`, auto-deploying from `master` via `amplify.jsonc`). It uses Cognito authentication with a verified membership registry, a server-side session signing secret, separate DynamoDB business tables per organisation (`ORG_TABLE_MAP`), and S3 shift-handoff archiving.

Earlier live smoke tests (18 December 2026) verified sign-in, north/south table separation, cross-organisation and role denial, claim/pickup flow, partial receipts, reconciliation, CSV export, S3 archive presigned download, and logout/revocation. The backend hardening updates below have been **verified locally with mocked AWS tests, TypeScript check, and production webpack build**, and must still be verified against live AWS after deployment.

## Completed Backend Hardening
- **Organisation-level data isolation:** Server-derived `orgId`, strict unscoped-record rejection, and atomic `orgId` conditions in transactions (`src/lib/db/tenant-scope.ts`).
- **Inventory concurrency protection:** Conditional `TransactWriteItems`, positive safe integer guards, duplicate-line rejection, and canonical sorted-line receipt/reconciliation hashes.
- **API idempotency:** 7-day `expiresAt` expiry enforcement, org-scoped hash checks, exact receipt replay results, and `409` mismatch rejection.
- **Actual AWS health verification:** Real read-only probes (`DescribeTable`, Cognito JWKS, organisation-scoped S3 listing, optional CloudWatch `GetMetricData`) with `4000ms` timeouts, tenant-table resolution, `healthy | degraded | unavailable | not-configured` states, and masked identifiers (`src/lib/aws/health-checks.ts`).
- **Distributed abuse protection:** Replaced process-local `Map` limiting with atomic DynamoDB counters across all API routes (`src/lib/security/rate-limit.ts`), fail-closed `503`, standardized `429` + `Retry-After`, and safe trusted-proxy IP parsing.
- **DynamoDB query efficiency:** Added `GSI1PK`/`GSI1SK` writes on new `INVENTORY`, `REQUEST`, `REQUEST_ITEM`, and `CLAIM` records; added server-side `FilterExpression`/`ProjectionExpression`; removed wasted claims scans on non-conflicting need changes; added org-bound `GSI1`/inventory query helpers and optional dashboard claims pagination.
- **Observability & recovery:** Structured redacted JSON logs with `X-Correlation-Id` (`src/lib/observability/logger.ts`), extended CloudWatch metric names and cost-controlled alarm/log-filter definitions (`src/lib/aws/telemetry.ts`), and safe transaction cancellation reason codes.

## Remaining Tasks Before Production Use
1. **Verify `/api/health` on live AWS** after Amplify deploys the latest `master` build (confirm DynamoDB, Cognito JWKS, S3, and optional CloudWatch return accurate statuses).
2. **Verify DynamoDB TTL activation:** `expiresAt` was already enabled on the auth/control table and requested on both tenant tables on 20 December 2026; check that both reach `ENABLED`. TTL deletion is asynchronous and expired idempotency keys can eventually be deleted, so retries outside the seven-day window are not protected by those records.
3. **Configure CloudWatch log retention & alarms:** Set a 30–90 day retention policy on the Amplify SSR Log Group and create metric filters/alarms from `RECOMMENDED_CLOUDWATCH_ALARMS` (with SNS notifications). Keep `ENABLE_CLOUDWATCH_METRICS` off unless custom-metric charges are approved.
4. **Verify trusted proxy headers (optional):** Confirm actual Amplify/CloudFront request headers before setting `TRUSTED_PROXY_HOPS` or `TRUSTED_CLIENT_IP_HEADER` (default safely ignores forwarded headers).
5. **Backfill `GSI1PK`/`GSI1SK` on legacy operational records:** Existing `INVENTORY`, `REQUEST`, `REQUEST_ITEM`, and `CLAIM` rows created prior to `124a079` lack `GSI1PK`/`GSI1SK`, so `listLiveDashboardData` still uses a filtered/projected `ScanCommand` until backfilled.
6. **Add request-to-claim index (if claim volume scales):** `loadClaimsForRequest` still scans (projected, org-filtered, only on `proposedRequested < committed`) because there is no `REQUEST#<id>` → `CLAIM#` pointer or `GSI2`.
7. **Monitor auth-table throughput:** Every authenticated API call performs one atomic `UpdateItem` for distributed rate limiting; confirm provisioned WCU or `PAY_PER_REQUEST` billing fits expected volunteer bursts.
8. **Backups, restore drills, key rotation & S3 lifecycle:** Enable DynamoDB point-in-time recovery (PITR), test restoration, define `SESSION_SECRET` rotation, configure S3 archive retention lifecycle rules, and complete an independent security review.
9. **Cost governance:** The configured $3 monthly AWS Budget sends email alerts (50%, 80%, forecasted 100%) only — it is **not** a hard spending cap.
10. **Legacy code cleanup (later):** The legacy `LOCAL_DEMO_PASSWORD` path (`src/proxy.ts` / `src/lib/security/session-store.ts`), unused groundwork modules (`organization-membership.ts`, `policy.ts`), and `aws-jwt-verify` can be retired after confirming local dev rollback needs.

## Known Scalability Limits
- `listLiveDashboardData` remains a filtered/projected `ScanCommand` until legacy rows are backfilled with `GSI1PK`/`GSI1SK`.
- `loadClaimsForRequest` remains a projected, org-filtered `ScanCommand` for conflict-review reductions only.
- `GET /api/dashboard` computes `rankedCoverage` over all org records before slicing optional `?claimsLimit` pages.
- Unbounded growth of embedded `REQUEST.auditTrail` and `CLAIM.statusHistory` arrays is constrained by DynamoDB's 400 KB item size limit.
