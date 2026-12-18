# Blanket Run — phased instructions for Antigravity

Read `PRD.md` and `BUILD_PLAN.md` first. Work through these phases in order. At the end of each phase report files changed, how to run and verify it, test results, and blockers. Keep the app runnable; do not claim a feature is working without testing it. Use fictional, clearly labeled data. The phase numbers are checkpoints, not separate apps.

## Phase 0 — prove AWS access (first)

Inspect the repository and local tools; preserve planning files. Check Node/npm, AWS identity and region without exposing credentials. Verify DynamoDB access and choose a table/key design capable of transactional conditional updates. Provide `.env.example` with variable names only. If access or credentials are missing, report exactly what is required; do not pretend local fixtures are AWS. Avoid creating billable resources without the user's agreement. Do not wait on AWS to prepare a local data schema and UI plan.

**Done when:** the environment and DynamoDB access are verified or an explicit blocker and next action are documented. No secrets printed or committed.

## Phase 1 — foundation and demo data

Initialize Next.js/TypeScript in this folder while preserving documents. Add validation, shared types, dashboard shell and representative labeled sample data. Define inventory, requests and claims and the accounting invariants in `PRD.md`. Implement the Tonight's Coverage display with human-set urgency, needed-by time and 24-hour stale warnings, deterministic order and transparent coverage math. Separate sample mode visibly.

**Done when:** the app runs locally; the sample 30 blankets/5 jackets and request for 20/10 produces 20/5 coverage and a shortage of 5 jackets for the selected point. This phase alone does not implement AWS or persistence.

## Phase 2 — real inventory and requests

Implement server-side validated create/list/update of collection points, shelters, inventory and shelter requests in DynamoDB; include needed-by, priority and last confirmation. Implement reconfirmation and persistent audit timestamps. Keep credentials server-side and use least-privilege IAM. Test persistence, invalid inputs, ordering, staleness and coverage calculations.

**Done when:** real records survive reload, the dashboard clearly distinguishes live and sample data, and validation runs on the server.

## Phase 3 — atomic claims and delivery

Implement conditional transactional reservations of both stock and outstanding demand, with idempotency. Enforce `CLAIMED → PICKED_UP → DELIVERED` and claimed-only cancellation, atomically updating inventory and request totals. Provide meaningful conflict messages and record events. Test concurrent requests on a real DynamoDB test table, idempotent retries, invalid/repeated transitions and accounting invariants. Clean up test data safely.

**Done when:** competing claims cannot oversubscribe and an entire claim completes with correct persisted totals.

## Phase 4 — identity and security

For any multi-user or publicly accessible deployment, implement managed identity such as Cognito, verified server-side sessions, coordinator/volunteer authorization and organization/object-level checks on every endpoint; bind claim ownership to the authenticated identity. Users cannot self-assign roles. Apply appropriate secure cookie and CSRF protections, restrictive CORS, rate limits, validation, least-privilege IAM, minimal logging, and audit history. Test unauthenticated, cross-user, cross-organization, forged-role and expired-session denial. No secrets in code, logs or browser bundles.

**Done when:** security checks actually pass, or the app remains restricted to local synthetic-data demonstration with the missing controls explicitly documented. UI-only role toggles do not count as access control.

## Phase 5 — polish and submission

Test the whole scenario on desktop and a phone-sized screen, fix errors and check accessibility basics. Prepare README, setup and architecture, actual test results, limitations, licenses and AI-tool disclosure. Write a sub-three-minute demo script: urgent stale need → reconfirm → explain stock coverage → reserve → conflict → delivery → show real AWS. Label simulated data and pre-run work. Check current official rules, required public repo, YouTube link and deadline. Do not publish or deploy without the user's direction.

**Done when:** the documented workflow runs and the demo materials reflect only implemented, tested features.

## Scope control

First cut animations, maps, notifications, route optimization, AI and sophisticated analytics. Preserve safe stock/demand accounting, understandable recommendation, a working AWS-backed path and truthful demonstration. If identity cannot be finished, keep the application local and clearly state the limitation; do not expose an insecure prototype.
