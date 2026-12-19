# Blanket Run

**Fictional demo:** The HTTPS demo is at https://blanket-run-1gobed.amplify.app. The demo account `coordinator@demo.local` and volunteer account `volunteer-a@demo.local` use the `DEMO_TEST_PASSWORD` value in the ignored local `.env.local`; never publish credentials. For local development, run `npm run dev` and open `http://127.0.0.1:3000/login`. Receipt operations are coordinator-only.

**Partial receipts:** The coordinator can record quantities received and an optional discrepancy note. Entries are self-reported; unreceived items remain reserved until a coordinator accounts for the remainder as returned or written off. Legacy full-delivery actions are blocked after a partial receipt.

**Winter Hacks MVP** — A responsive volunteer coordination app for winter blanket and jacket distribution, built with Next.js, TypeScript, and AWS DynamoDB.

> **Demo limitations:** This deployment is for fictional data. Verified Cognito memberships route each organization to a separate DynamoDB table. The application still needs distributed abuse protection, operational recovery, scalability work, and more deployment validation before production use. AWS Budgets sends alerts but cannot guarantee a spending cap. See `PRODUCTION_REVIEW.md`.

---

## Problem

During winter, volunteer groups collect blankets and jackets at collection points while shelters communicate changing needs. Tracking stock, requests, and pickups in separate messages makes shortages, stale requests, and duplicate claims hard to see—and shelter needs can change mid-route after a volunteer has already claimed or picked up supplies.

## Implemented Features

1. **Tonight's Coverage Overview**
   - Includes a shared-stock shift planner that allocates available units across requests in priority order and models incoming donations without making reservations or changing stock.
   - Ranks active shelter requests deterministically: coordinator-set `urgent` before `normal`, earliest `neededBy`, oldest `createdAt`.
   - Flags requests unconfirmed for 24+ hours (`Needs reconfirmation`) and past-due requests without hiding them.
   - Displays a transparent stock-coverage suggestion (`min(available, outstanding)` and `max(0, outstanding - available)`), choosing the collection point covering the most units (ties broken by name) and explicitly labeling it as a stock-coverage suggestion—not route distance or safety.
   - Keeps **Available**, **Outstanding**, **Reserved**, and **Delivered** totals strictly separate.
   - Refreshes age and overdue indicators while the dashboard is open; lets coordinators search shelter names or areas, filter urgent or stale requests, see the last refresh time, and export a spreadsheet-safe CSV snapshot.
   - Lets coordinators copy a timestamped shift handoff containing aggregate counts only. Reservations, exports and handoffs require a dashboard refresh within the last five minutes; concurrent changes can still happen immediately after a refresh.
2. **Sample Mode vs. Live AWS DynamoDB Mode**
   - Visibly separates fictional in-memory sample data (`Sample Demo`) from live AWS DynamoDB persistence (`Live AWS`).
3. **Atomic Claims & Delivery Lifecycle (`TransactWriteItems`)**
   - Reserves both collection-point inventory (`available >= qty`) and shelter demand (`outstanding >= qty`) in a single conditional DynamoDB transaction.
   - Enforces SHA-256 idempotency keys (bounded retry on concurrent `TransactionConflict`; replays identical requests once and rejects changed payloads with `409 Conflict`).
   - Reuses a pending claim key across retries and reloads in the same browser tab; if browser storage is unavailable, the key persists only until that page is closed. Reservation is disabled when the live dashboard cannot be refreshed.
   - Enforces conditional status transitions: `CLAIMED → PICKED_UP → DELIVERED` and `CLAIMED → CANCELLED`.
4. **Changed-Need-During-Delivery**
   - Allows coordinators to propose updated requested quantities (including `0`).
   - Applies increases or valid reductions (`proposedRequested >= reserved + fulfilled`) atomically with conditional checks on `reserved`, `fulfilled`, and `updatedAt`.
   - When `proposedRequested < reserved + fulfilled`, leaves stock, demand, and claim counts untouched, persists a **"Coordinator review needed"** warning + audit event, and distinguishes `CLAIMED` (cancelable to release reservation) from `PICKED_UP` (requires manual volunteer coordination; no automatic cancellation or notification is sent).

## AWS Architecture

- **Frontend & API Routes:** Next.js (App Router, TypeScript, Tailwind CSS) running locally.
- **Database:** AWS DynamoDB (`blanket-run` table, `PAY_PER_REQUEST`, single-table `PK` / `SK` key schema) accessed via AWS SDK v3 (`@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`) using the standard AWS credential chain on the server only.
- **Entity Keys:**
  - `COLLECTION_POINT#<id>` / `METADATA` & `INVENTORY#<itemType>`
  - `SHELTER#<id>` / `METADATA`
  - `REQUEST#<id>` / `METADATA` & `ITEM#<itemType>`
  - `CLAIM#<id>` / `METADATA`
  - `IDEMPOTENCY#<key>` / `METADATA`

## Local Setup

1. Authenticate your local AWS CLI session (never place credentials in `.env` or source code):
   ```powershell
   aws login --remote
   ```
2. Ensure the DynamoDB table `blanket-run` (`PK` String, `SK` String, `PAY_PER_REQUEST`) exists in your region (default `us-east-1`).
3. If `.env.local` does not already exist, copy `.env.example` to `.env.local` and configure the Cognito and local session values. Do not overwrite an existing file containing your demo credentials:
   ```powershell
   if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
   ```
4. Install dependencies and start the local server:
   ```powershell
   npm install
   npm run dev
   ```
   Open `http://127.0.0.1:3000` and authenticate as described above.

## Reproducible Tests

The test suite runs unit, API validation, and live AWS DynamoDB integration tests (creating and cleaning up temporary test records in `blanket-run`):

```powershell
npm test
npm run typecheck
npm run build
```

## Limitations & Unimplemented Features

- **Multi-user authorization:** Cognito coordinator and volunteer sessions and owner-bound claims are implemented for a single organization. Logout revokes the stored session. New sessions and login-rate records use DynamoDB TTL where configured; older session records need manual cleanup. The shared per-account login limit is not a complete anti-abuse system, and organization isolation is not implemented. Keep this app local; legacy unowned claims are unavailable to volunteers. See [the organization isolation plan](ORGANIZATION_ISOLATION_PLAN.md).
- **Scale:** Claim lookup for changed requests and dashboard aggregation still scan the table. Reads are paginated, but a production deployment needs indexes, scoped queries and load testing.
- **HTTPS:** Origin checks are centralized, but a public HTTPS origin remains blocked until tenant isolation is implemented and verified. No public HTTPS deployment has been configured; see [the deployment plan](HTTPS_DEPLOYMENT_PLAN.md).
- **Notifications, Maps, Route Optimization, AI:** Out of scope for MVP. No automated notifications are sent to volunteers.

## Planning & Submission Documents

- [PRD.md](PRD.md) · [BUILD_PLAN.md](BUILD_PLAN.md) · [ANTIGRAVITY_PHASES.md](ANTIGRAVITY_PHASES.md) · [WINNING_RESEARCH.md](WINNING_RESEARCH.md)
- [SUBMISSION_WRITEUP.md](SUBMISSION_WRITEUP.md) · [DEMO_SCRIPT.md](DEMO_SCRIPT.md)
