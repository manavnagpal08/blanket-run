# Deploying RELAY – The Blanket Run

> **Connecting resources. Coordinating relief.**

The AWS Amplify app is connected to `manavnagpal08/blanket-run`. Pushes to `master` trigger an automatic production build via [`amplify.jsonc`](amplify.jsonc) for `https://blanket-run-1gobed.amplify.app`. Other branches target preview environments and do not automatically replace production.

## Pre-Push Checks

Run locally before pushing:

```powershell
npm run typecheck
npm test
npm run build
```

> Notes:
> - Live AWS integration tests (`authz.test.ts`, `changed-need.test.ts`, `claims.test.ts`, `partial-receipts.integration.test.ts`, `repository.test.ts`) require AWS credentials and `DEMO_TEST_PASSWORD` in `.env.local`.
> - On Windows inside OneDrive directories where Turbopack junctions can fail with `os error 5`, use `npx next build --webpack`.
> - Never commit `.env.local`, AWS credentials, session secrets, private operational data, or Windows-only `package-lock.json` diffs (`npm ci` runs on Linux in Amplify).

## Post-Deploy Verification (AWS Console / Live HTTPS)

1. Confirm the Amplify build succeeded in the Amplify Console build history.
2. Sign in as a coordinator and inspect `GET /api/health` to verify real connectivity (`healthy`, `degraded`, `unavailable`, or `not-configured`) for DynamoDB, Cognito JWKS, S3, and optional CloudWatch.
3. Verify DynamoDB TTL is enabled on `expiresAt` on the auth/control table and tenant tables.
4. Confirm CloudWatch Logs retention (30–90 days) and log-based metric filter alarms (`RECOMMENDED_CLOUDWATCH_ALARMS` in `src/lib/aws/telemetry.ts`).
5. Leave `ENABLE_CLOUDWATCH_METRICS` unset/false unless custom-metric charges are approved. Leave `TRUSTED_PROXY_HOPS` and `TRUSTED_CLIENT_IP_HEADER` unset until Amplify/CloudFront proxy headers are verified.

Amplify builds and connected AWS services consume resources; AWS Budgets alerts do not impose a hard spending ceiling. See [`PRODUCTION_REVIEW.md`](PRODUCTION_REVIEW.md) for remaining production-readiness items.
