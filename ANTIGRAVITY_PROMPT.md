# Prompt for Antigravity

Build **Blanket Run**, a winter donation and volunteer coordination app for AWS Winter Hacks. Read `PRD.md`, `BUILD_PLAN.md`, and `ANTIGRAVITY_PHASES.md` first; follow the phases in order and report validation at each checkpoint. Start with Phase 0 and proceed to Phase 1 when possible. The project has changed from Dadi Says: do not implement recipe generation, cooking videos, Transcribe or Bedrock.

Use Next.js, TypeScript, AWS SDK v3 and DynamoDB. Implement a responsive coordinator dashboard, collection points and shelters, blanket and jacket inventory and requests, deterministic matching, volunteer claims, pickup, delivery and cancellation. Use clearly labeled fictional sample data.

The distinguishing feature is safe concurrent claims. Follow the accounting invariants and acceptance tests in the PRD: use conditional DynamoDB transactions to reserve stock and demand together, idempotency for retries, and conditional status transitions. Explain conflicts and validate quantities server-side. Test concurrent requests against a test table when available.

Make the first screen **Tonight's Coverage**: show coordinator-set urgency, needed-by time, last confirmation, stale warnings, unreserved need and a transparent stock-coverage recommendation. Follow the deterministic sort and matching rules in the PRD. Allow coordinators to reconfirm; never silently discard stale needs or portray reservations as delivered. Do not imply the app predicts risk or selects the nearest route.

Implement the PRD's security requirements for any deployed multi-user version: managed identity, verified server-side sessions, coordinator/volunteer roles, organization and object-level checks on every endpoint, CSRF protection where applicable, rate limits, least-privilege IAM, safe logging and audit history. Users cannot select their own role. Test cross-user and cross-organization denials. If access or time blocks authentication, keep the demo restricted to local synthetic data and explicitly state the limitation. Never claim unimplemented protections.

Start with a local demo. Keep AWS credentials server-side, use least-privilege IAM, and provide `.env.example` and setup instructions. Never expose unauthenticated endpoints publicly or treat opaque IDs as authorization. Do not deploy public infrastructure, incur significant charges, or publish a repository without discussing those actions with me. Explain what was actually tested and any AWS blockers. Preserve the planning documents.
