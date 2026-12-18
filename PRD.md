# Blanket Run — Product Requirements

**Status:** Planning · **Theme:** winter support · **Product:** responsive volunteer coordination app

## Problem

During winter, volunteer groups collect blankets and jackets while shelters communicate changing needs. Coordinators may track stock, requests and pickups in separate messages, making shortages and duplicate claims difficult to see. Blanket Run helps a coordinator track supplies and needs, and lets volunteers reserve and deliver them. This is a hypothesis to validate, not a claim of demonstrated impact.

## User and value

A volunteer coordinator manages collection points, shelters and pickups. The app shows what is available, what each shelter still needs and who claimed a delivery. Use clearly labeled fictional organizations unless a real organization consents.

## Differentiator: Tonight's Coverage

The opening screen answers: **which shelter has the most urgent uncovered need tonight, and what can our volunteers do about it?** Each request records its needed-by time, coordinator-set priority (normal or urgent), quantity, and last confirmed time. Show outstanding unreserved items, how many of those can be covered by available stock, and a transparent reason for the ordering. Label a request **needs reconfirmation** if it has not been confirmed within 24 hours or is past its needed-by time; this is a configurable demo rule, not proof that a need is invalid. Never silently discard or de-prioritize a stale request.

Sort active requests by urgent first, then earliest needed-by time, then oldest creation time. These are human-provided priorities, not predictions of risk or a claim to determine which people deserve help. Coordinators can edit and reconfirm them. Selecting a request shows a recommended collection point and quantities, with the calculation visible; choose the point covering the most requested units, break ties by name, and label this a stock-coverage suggestion, not the nearest or safest route. The coordinator chooses and approves the claim. Display priority, timestamps and stale warning alongside it. Show total requested, reserved, delivered and outstanding separately so reservations are never presented as completed deliveries.

This combination of transparent prioritization, stale information warnings and safe reservations is the product's distinctive story. No external weather feed, prediction, routing or AI is required; test with actual coordinators before claiming effectiveness.

## Core journey

1. Add a collection point with 30 blankets and 5 jackets.
2. Add a shelter request for 20 blankets and 10 jackets.
3. Show a suggested match of 20 blankets and 5 jackets and a shortage of 5 jackets for that selected collection point.
4. A volunteer claims the pickup. Atomically reserve both stock and unreserved shelter demand. If another claim conflicts, show an informative error and refreshed quantities.
5. Mark the claim picked up, then delivered. Update fulfilled quantities once.
6. Show remaining stock and shelter need.
7. Show an urgent, stale request on Tonight's Coverage; reconfirm it, inspect why it is ordered first, and reserve a suggestion. The request remains visible until a coordinator changes it.

## MVP requirements

- Dashboard for collection points, shelters, available inventory, requests and delivery status.
- Forms for collection points, shelters, inventory and requests. Support blankets and jackets; validate positive integer quantities server-side.
- Match view calculates `min(available stock, unreserved outstanding demand)` per item. Suggestions do not reserve stock. Show `max(0, outstanding demand - available)` as the shortage relative to the selected point.
- Claim one or more item types between one point and one shelter. Use a DynamoDB transaction with conditional updates on inventory and request records, so all lines are reserved or none are. Guard retries with an idempotency key; reject reuse with a different payload.
- Status transitions `CLAIMED → PICKED_UP → DELIVERED` must be conditional and applied once. Record status changes. Allow cancellation only while claimed, releasing both stock and demand atomically once. Reject invalid or repeated transitions.
- Responsive screens with loading, empty and conflict states; keyboard-accessible controls and clear labels. Mark all demo data as fictional.
- Tonight's Coverage supports needed-by time with timezone, normal/urgent priority, last confirmation, explicit reasons and stale/past-due warnings. Coordinator edits and reconfirmations are saved with actor and timestamp. Volunteers can see the information necessary for their assignments; avoid displaying sensitive addresses on the overview.

## Accounting rules

- Inventory: `totalReceived = available + reserved + delivered + writtenOff`. Claim moves available to reserved; cancellation reverses that; delivery moves reserved to delivered. Coordinator reconciliation moves returned items from reserved to available and lost items from reserved to writtenOff.
- Shelter request: `outstanding = requested - reserved - fulfilled`. Claim increases reserved; cancellation decreases it; delivery moves reserved to fulfilled. No quantity can be negative and `reserved + fulfilled` cannot exceed `requested`.
- All lines in a claim use positive integer quantities. Transactions check every affected record and either succeed together or fail together. Keep claim line counts within DynamoDB transaction limits.

## Technical design

Use Next.js with TypeScript, server endpoints, AWS SDK v3 and DynamoDB for persistent data and `TransactWriteItems`. Entity types: collection point, shelter, per-item inventory, per-item request, claim with line items and status history. A read followed by an unconditional write is insufficient for safe concurrent claims. Use local development against real AWS first; choose hosting later if time permits.

Use the AWS standard credentials chain on the server and least-privilege IAM. Never commit or expose secrets. A no-login demo must remain local or otherwise restricted and use sample data; before public deployment implement authentication, authorization and abuse controls. Opaque IDs alone are not access control. Do not store personal information or real shelter addresses without permission.

## Security requirements

- **Identity and roles:** For any deployed multi-user version, use a managed identity provider such as Amazon Cognito and verified server-side sessions. Invite or provision users rather than allowing users to choose their own role. Coordinator can manage requests, inventory, priority, assignments and cancellation; volunteer can view only authorized assignments and perform allowed transitions on their own claim. Confirm user identity, role and organization membership on every read and mutation, including object-level ownership; do not rely on UI controls, client-provided role fields or guess-resistant IDs. Bind claims to the authenticated user, not a client-supplied user ID.
- **Session and network:** use HTTPS in deployment, secure HttpOnly SameSite cookies where sessions use cookies, CSRF protection for state-changing cookie-authenticated requests, and strict origin/CORS policy. Set reasonable expiration and logout behavior. Restrict or disable unauthenticated access, demo endpoints and test credentials before public deployment.
- **Data and infrastructure:** server-side schema validation, strict quantity and length bounds, safe errors, security headers, least-privilege IAM for required table/actions, encryption in transit and at rest, and rate limiting on authentication and mutations. Never log tokens, credentials, personal addresses or sensitive data. Store minimal contact data and document deletion/retention. Enable audit records for identity, role/priority changes, claims and delivery transitions; protect logs from unauthorized editing.
- **Demo fallback:** If authentication is not completed, keep the demo on a restricted local environment with synthetic data and state clearly that it is not production-ready. A role selector alone is not security. Do not claim a security control exists until it is implemented and tested.

## Acceptance tests

1. For 30 blankets/5 jackets of stock and demand for 20/10, show a suggested 20/5 and shortage of 5 jackets.
2. Issue competing concurrent claims: no oversubscription; rejected requests do not partially change records; both accounting invariants remain true.
3. Retry a claim with the same idempotency key: reserve once; reject the same key with changed content.
4. Test pickup, delivery, repeated delivery, skipped status, cancellation and repeated cancellation. Verify quantities change only once.
5. Reject missing, zero, negative and fractional quantities; verify data persists after reload and the interface works on a phone.
6. Verify urgent/needed-by sorting, deterministic ties, 24-hour stale and past-due warnings, saved reconfirmation, coverage math and that reserved items are not shown as delivered.
7. For deployed multi-user access, test unauthenticated access, cross-organization access, a volunteer editing inventory or another user's claim, tampered role fields, expired session and CSRF. Each unauthorized operation must fail server-side without changing data. Verify audit entries and that secrets are absent from logs and client bundles.

## Scope and submission

No route optimization, public signup, payments, AI, recipe generation or live maps in the MVP. Present the concurrency protection as the technical highlight. Record a screen demo showing the app and actual AWS usage: a cooking video is unnecessary, but the event requires a YouTube demo under three minutes, public repository and short writeup. Disclose AI tools and credit licensed assets. Check the current [event page](https://www.wemakedevs.org/aws/winter) and [rules](https://www.wemakedevs.org/aws/winter/rules) for deadlines and eligibility.
