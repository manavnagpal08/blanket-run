# Blanket Run — Winter Hacks Submission Writeup

## The Problem
During winter relief drives, volunteer groups collect blankets and jackets at collection points while shelters report changing needs. When stock, requests, and pickups are tracked in separate chat messages, coordinators struggle to see which shelter has the most urgent uncovered need, two volunteers can accidentally claim the same stock, and a shelter's need can drop mid-route after a volunteer has already picked up supplies.

## What Works
- **Tonight's Coverage:** Ranks active requests deterministically (coordinator-set `urgent` first, earliest `neededBy`, oldest `createdAt`), flags requests unconfirmed for 24+ hours (`Needs reconfirmation`) without hiding them, and shows transparent `min(available, outstanding)` coverage math while keeping **Available**, **Reserved**, **Delivered**, and **Outstanding** totals separate.
- **Atomic Claims & Delivery Transitions:** Volunteers reserve stock and shelter demand in one conditional DynamoDB `TransactWriteItems` call with SHA-256 idempotency keys (preventing double-booking on competing claims or retries) and conditional `CLAIMED → PICKED_UP → DELIVERED` / `CLAIMED → CANCELLED` transitions.
- **Changed-Need-During-Delivery:** Coordinators can propose updated requested quantities (including `0`). If the new quantity is below `reserved + fulfilled`, the app refuses to corrupt accounting, persists a **"Coordinator review needed"** warning and audit event, and guides manual coordination for `PICKED_UP` claims (or cancellation of `CLAIMED` pickups).
- **Clear Data Separation:** Fictional sample data (`Sample Demo`) is visibly separated from live AWS DynamoDB persistence (`Live AWS`).
- **Partial receipts:** A coordinator records self-reported quantities received and optional discrepancy notes; unreceived items remain reserved until separately resolved. Cognito-backed volunteer claims are bound to the signed-in identity in the single-organization demo.

## How AWS DynamoDB Is Used
All live entities live in a single on-demand (`PAY_PER_REQUEST`) DynamoDB table (`blanket-run`, `PK`/`SK`) in `us-east-1`:
- `TransactWriteItems` with `ConditionExpression` checks (`available >= :qty`, `outstanding >= :qty`, `shelterId = :shelterId`, and `attribute_not_exists(PK)` on `IDEMPOTENCY#<key>`) ensures competing claims either reserve both stock and demand together or fail cleanly with zero partial writes.
- Strongly consistent reads (`ConsistentRead: true`) and bounded retries handle simultaneous same-key retries.
- Conditional `Update` / `TransactWriteItems` on `reserved`, `fulfilled`, and `updatedAt` protect need-change updates against concurrent claims or deliveries.

## Current Limitations
- **Single-organization local demo:** Cognito coordinator and volunteer roles and owner-bound volunteer claims are implemented. Multi-organization isolation and production-grade security remain unfinished; keep it local with fictional data. Partial receipts and discrepancy notes are self-reported; coordinators can account for the remainder as returned or written off.
- No live volunteer notifications, route optimization, or maps are included.

## AI Coding Tools & Credits
- Built with **Antigravity** for application scaffolding, DynamoDB implementation, tests and UI; **OpenAI Codex** assisted with planning, review and local demo security.
- Built on Next.js, React, Tailwind CSS, Zod, Vitest, and AWS SDK for JavaScript v3.
