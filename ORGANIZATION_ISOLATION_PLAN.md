# Organization isolation implementation plan

Status: not implemented. The current prototype is a local, single-organization demo. Do not expose it publicly or add multiple organizations until isolation and verification are complete.

## Trusted identity

Establish an administrator-managed membership registry mapping a verified Cognito subject to organization ID and role. Derive organization membership server-side after token verification; never accept organization identifiers, roles, or ownership as authoritative from the client. Bind both subject and organization to the revocable session. If a user has multiple memberships, require explicit server-validated selection. Reject missing, disabled, or ambiguous memberships.

## Storage and migration

Introduce organization-prefixed keys for every business record: points, inventory, shelters, requests, request lines, claims, idempotency records, receipt operations, reconciliation operations and audit records. Scope all reads, writes, conditional checks and parent-child relationships to the session organization. Do not rely on filtering a global scan after reading. Keep auth/rate-limit records separately scoped by their own purpose.

The existing table contains unscoped records. Do not assign them implicitly. Create a fresh, separate test table and dry-run migration that validates invariants and reports counts without exposing contents. Explicitly classify approved demo records, copy them with collision checks and audit logs, verify totals and counts, then switch configuration. Keep a rollback path; do not overwrite or delete existing records. No production data migration has been performed.

## Required behavior and tests

- Coordinator and volunteer in organization A cannot read, claim, update, reconcile, or infer resources in B, even with known identifiers or reused operation keys.
- Multi-item transactions reject mixed-organization parents and preserve inventory and demand invariants under concurrent requests.
- A volunteer can change only their own claims; unowned legacy claims fail closed.
- Changed-need, partial receipt, returned/lost reconciliation and replay protection retain all existing guarantees after migration.
- Tests must cover direct API calls, dashboard reads, idempotency-key collisions, unauthorized session claims, membership removal, and live DynamoDB races on isolated test records.
- Only after these checks, evaluate HTTPS deployment, distributed abuse protection, key rotation, observability, backups and incident response. A public source repository does not mean a public production deployment is safe.
