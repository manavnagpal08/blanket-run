# Organization Isolation Implementation Plan — RELAY – The Blanket Run

Status: table-per-organization isolation, verified membership, strict unscoped-record rejection, and transactional `orgId` ownership guards are implemented and tested locally (with mocked suites) and previously smoke-tested on demo tables. Operational safeguards listed in `PRODUCTION_REVIEW.md` remain required before production use. Existing unscoped legacy business data has not been migrated.

## Trusted identity

Establish an administrator-managed membership registry mapping a verified Cognito subject to organization ID and role. Derive organization membership server-side after token verification; never accept organization identifiers, roles, or ownership as authoritative from the client. Bind both subject and organization to the revocable session. If a user has multiple memberships, require explicit server-validated selection. Reject missing, disabled, or ambiguous memberships.

## Storage and migration

Business records use a separate DynamoDB table for each organization. The server resolves the table from the verified membership and a server-only `ORG_TABLE_MAP`; clients cannot select it. Auth and membership records remain in the separate auth table. Missing, duplicate, or auth-table mappings fail closed.

The existing table contains unscoped records. Do not assign them implicitly. Create a fresh, separate test table and dry-run migration that validates invariants and reports counts without exposing contents. Explicitly classify approved demo records, copy them with collision checks and audit logs, verify totals and counts, then switch configuration. Keep a rollback path; do not overwrite or delete existing records. No production data migration has been performed.

## Required behavior and tests

- Coordinator and volunteer in organization A cannot read, claim, update, reconcile, or infer resources in B, even with known identifiers or reused operation keys.
- Multi-item transactions reject mixed-organization parents and preserve inventory and demand invariants under concurrent requests.
- A volunteer can change only their own claims; unowned legacy claims fail closed.
- Changed-need, partial receipt, returned/lost reconciliation and replay protection retain all existing guarantees after migration.
- Tests must cover direct API calls, dashboard reads, idempotency-key collisions, unauthorized session claims, membership removal, and live DynamoDB races on isolated test records.
- Only after these checks, evaluate HTTPS deployment, distributed abuse protection, key rotation, observability, backups and incident response. A public source repository does not mean a public production deployment is safe.
