# RELAY — The Blanket Run

**Connecting donated winter supplies with the people who need them.**
[Try RELAY – The Blanket Run](https://blanket-run-1gobed.amplify.app/)

[Try the app](https://blanket-run-1gobed.amplify.app/) · [Demo script](DEMO_SCRIPT.md) · [Submission writeup](SUBMISSION_WRITEUP.md) · [Production review](PRODUCTION_REVIEW.md)

RELAY helps volunteer coordinators see available blankets and jackets, prioritize shelter requests, and track pickups and deliveries. It was built for the Winter Hacks Blanket Run brief: prevent two volunteers from claiming the same stock, and handle a shelter's needs changing while supplies are already on the way.

> **Hackathon demonstration:** Practice data and demonstration organizations are fictional. This project has not undergone an independent security review and is not yet ready for real relief operations. See [limitations](#limitations-and-next-steps).

## The problem

Imagine a shelter needs 14 blankets. Four are already reserved for a volunteer who has picked them up, and two have been delivered. If the shelter now asks for only five, the coordinator cannot simply replace 14 with five: **six blankets have already been committed**. Meanwhile, two volunteers might try to reserve the same remaining stock.

RELAY makes those situations visible and protects the inventory accounting. It helps a coordinator decide what to do; it does not contact the volunteer automatically.

## Try the demo

1. Open the [hosted app](https://blanket-run-1gobed.amplify.app/) and select **Try the fictional demo**. No account is needed for this in-browser practice mode.
2. In **Tonight’s needs**, inspect the available stock, outstanding needs, reservations, deliveries, and the shared-stock plan. Select a request to see why it was ranked and what stock could cover it.
3. Select **Riverbend Overnight Shelter (Sample)**. Under **Adjust requested need**, choose blankets, enter **5**, and select **Propose Need**. Open **Needs attention**: the app flags the proposed reduction because four blankets are reserved and two have already been delivered.
4. Open **Deliveries** and **Collection Points** to inspect the fictional pickup, completed delivery, and stock totals.

Practice data is held in memory and resets on refresh. **Sign in** opens the separate live workspace; it is separate from practice data and requires a provisioned account. The optional live seed action adds fictional records on every use, is not a reset, and can leave partial records if it fails. Use it only in an isolated demo organization.

## What the app does

| Workflow | Behavior |
| --- | --- |
| Tonight’s needs | Ranks requests using urgency and deadlines, explains the ordering, and flags stale or overdue requests. |
| Shared-stock plan | Estimates coverage across requests while counting available stock once. It is a snapshot suggestion, not a reservation or route. |
| Pickup claims | Reserves inventory and outstanding shelter demand together with conditional DynamoDB transactions. Competing claims cannot both reserve the same units. |
| Delivery tracking | Tracks claimed, picked-up, delivered, and cancelled pickups. Coordinators can record partial receipts and reconcile the remainder as returned or written off. |
| Changed needs | A reduction below reserved plus fulfilled quantities becomes a coordinator-review item. For picked-up stock, the coordinator must contact the volunteer manually. |
| Organization access | Cognito-backed users have coordinator or volunteer roles. Live requests use a server-derived organization identity and organization-specific business table. |
| Handoff and health | Coordinators can archive a shift handoff to S3 and inspect configured AWS health checks. |

Receipts are self-reported and do not independently prove delivery. The app does not automatically send volunteer notifications, reroute deliveries, calculate distances, or provide route optimization.

## Join an organisation

A new volunteer or coordinator can open **Sign up**, provide the organisation code, name, email, and requested role, and submit the request. Submitting does not create an account or grant access. A signed-in coordinator opens **Account requests**, independently verifies the person's identity and role, and approves the request. Cognito then sends a temporary password by email; the invitee signs in and chooses a permanent password. Existing coordinators or administrators supply the organisation code. New organisations still require administrator provisioning.

Requests expire after 30 days. Email delivery and external identity verification depend on AWS and the organisation; approvals that fail partway require administrator review and must not be blindly retried.

## Architecture

```mermaid
flowchart TD
    U["Coordinator or volunteer"] --> UI["Next.js interface"]
    UI -->|Practice mode| SAMPLE["In-memory fictional data"]
    UI -->|Live mode over HTTPS| APP["Next.js API routes on AWS Amplify"]
    APP --> AUTH["Amazon Cognito sign-in"]
    APP --> CONTROL[("DynamoDB control table: sessions, memberships, rate limits")]
    APP -->|Verified organization selects table| TENANT[("Organization DynamoDB table: stock, requests, claims")]
    APP --> S3["Amazon S3: scoped shift handoff archives"]
    APP --> CW["Amazon CloudWatch: logs and alarm"]
    GH["GitHub master"] -->|Push triggers deployment| APP
```

**Live request flow:** A user signs in through Cognito. The server verifies identity and membership, issues a session, derives the user's role and organization server-side, and chooses the organization's configured business table. API routes validate inputs and authorize operations before reading or writing data. The client does not choose its own organization table.

**Inventory flow:** When a volunteer claims items, DynamoDB conditional transaction checks protect both available stock and outstanding demand. The operation succeeds as a whole or fails without a partial reservation. Supported idempotency keys help prevent a retry from creating a second reservation. Claim and receipt history support tracking, while discrepancies require coordinator action.

**AWS services:**

- **Amplify:** HTTPS hosting and automatic deployment from the repository's `master` branch.
- **Cognito:** Authentication for provisioned coordinator and volunteer accounts.
- **DynamoDB:** Separate control and organization business tables, conditional writes, transactional claims, sessions, and rate-limit counters.
- **S3:** Organization-prefixed shift handoff snapshots and short-lived download links.
- **CloudWatch:** Application logs and a log-based transaction-failure alarm; custom application metrics are optional.

## Data and safety model

For each item type, inventory tracks **available**, **reserved**, **delivered**, and any **written-off** quantities. A request tracks **requested**, **reserved**, and **fulfilled** quantities. The UI presents outstanding demand separately from stock and reservations.

The API validates whole-number quantities, unique item types, time zones, and ISO timestamps with an offset. Server-side authorization checks roles and organization scope. Sessions use HttpOnly cookies, mutations use CSRF protection, and DynamoDB-backed rate limits apply to live routes. These controls reduce risk; they are not a substitute for an independent review.

## Run locally

Prerequisites: Node.js and npm, plus AWS credentials and configured resources for **live mode**. Fictional practice mode is available without writing to AWS. Do not commit credentials or `.env.local`.

```powershell
npm ci
npm run dev
```

Open `http://127.0.0.1:3000` and choose **Try the demo**. For live mode, copy `.env.example` to `.env.local` if it does not already exist and configure the required Cognito, DynamoDB, session, and organization settings. The AWS SDK uses the standard AWS credential chain; see [DEPLOYMENT.md](DEPLOYMENT.md) and [SECURITY_IMPLEMENTATION.md](SECURITY_IMPLEMENTATION.md) for setup and access boundaries.

```powershell
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

`SESSION_SECRET` and other sensitive values must remain server-side. The public live setup needs verified memberships and separate organization tables; simply filling in `.env.example` does not provision those AWS resources.

## Test and build

```powershell
npm run typecheck
npm test
npm run build
```

Some integration tests create and clean up test records in AWS and require valid local credentials and demo test configuration. The organization-isolation integration test is opt-in because it creates two temporary on-demand DynamoDB tables:

```powershell
$env:RUN_TENANT_INTEGRATION = "1"
npx vitest run src/lib/db/tenant-isolation.integration.test.ts
Remove-Item Env:RUN_TENANT_INTEGRATION
```

For the competing-claims integration test used in the demo:

```powershell
npx vitest run src/lib/db/claims.test.ts
```

The latest full run after the validation and seed update passed **144 tests**, with one opt-in test skipped. The organization-isolation integration test passed separately on AWS during the preceding release. Tests and real AWS configuration can change, so rerun them before relying on a new version.

## Repository guide

```text
src/app/                 Pages, workspace routes, and server API endpoints
src/components/          Coordinator and volunteer interface components
src/lib/db/              DynamoDB repository, tenant scope, claims and receipts
src/lib/auth/            Session and authentication helpers
src/lib/security/        Membership, authorization, CSRF and rate limiting
src/lib/coverage.ts      Request ranking and coverage calculations
src/lib/shift-plan.ts    Shared-stock planning calculations
src/lib/sample-data.ts   Fictional in-memory practice scenario
src/lib/aws/             S3 archive, health checks and CloudWatch helpers
scripts/                 Repository audit utilities
```

Tests live alongside the modules they exercise. See [WORKSPACE_CODE_GUIDE.md](WORKSPACE_CODE_GUIDE.md) for the UI structure, [DEPLOYMENT.md](DEPLOYMENT.md) for deployment, and [PRODUCTION_REVIEW.md](PRODUCTION_REVIEW.md) for current operational gaps.

## Demo and submission

The [demo script](DEMO_SCRIPT.md) provides a timed walkthrough of the practice scenario, delivery workflow, live AWS health view, and competing-claims test. Record a video under three minutes, upload it as public or unlisted on YouTube, and check the link while signed out. Add that link to the [submission writeup](SUBMISSION_WRITEUP.md) before submitting the public repository, writeup, and video.

## Limitations and next steps

- An independent security review, routine restore drills, session-secret rotation, and a defined archive-retention policy remain necessary before real-world use.
- The live seed action is not atomic or idempotent. Dashboard and some changed-need reads still use scans; legacy indexing and larger-scale performance need further work.
- The SNS alarm email subscription must be confirmed by its recipient before email alerts can be delivered.
- Fictional sample labels and self-reported receipts are not evidence of real-world impact or independently verified deliveries.

## Tools and credits

Built with **Antigravity** and **OpenAI Codex**, using Next.js, React, TypeScript, Tailwind CSS, Zod, Vitest, AWS SDK for JavaScript, and the AWS services listed above. Team members should add any further tools, assets, and required credits used in their contribution.
