# HTTPS Deployment Readiness — RELAY – The Blanket Run

Status: the fictional-data demo is deployed at https://blanket-run-1gobed.amplify.app. The two demo organizations use separate tables and verified memberships. Live smoke tests (18 December 2026) covered sign-in, role and cross-organization denial, claims, pickup, partial receipt, reconciliation, CSV export, S3 archive and logout. Subsequent backend hardening (including distributed rate limiting, live AWS health probes, idempotency expiry, query efficiency, and structured logging) is implemented and verified locally; see `PRODUCTION_REVIEW.md` for remaining live AWS verification and production tasks.

Before enabling a public endpoint:

1. Provision and validate administrator-managed memberships and separate business tables for each organization as described in `ORGANIZATION_ISOLATION_PLAN.md`. Existing business records are unscoped and must not be implicitly migrated. The live isolation test has passed on temporary tables, and live smoke tests ran on the demo tables.
2. Evaluate AWS Amplify's current Next.js adapter for the installed Next.js version, with managed TLS, a separate test environment and least-privilege IAM. AWS documents Next.js 16.2+ proxy support using its current adapter; verify the exact adapter, runtime, region and costs before deployment. Configure an exact HTTPS application origin; never construct trusted origins from arbitrary forwarded headers.
3. After isolation is verified, review the centralized origin validation for proxy, login and logout. Permit only the configured origin and same-origin mutations, preserve `Secure`, `HttpOnly`, `SameSite` session cookies, and reject an absent or malformed configuration. Do not log credentials or cookies.
4. Configure optional edge-level abuse protection (AWS WAF / Amplify Firewall), session signing-key rotation, CloudWatch alarms/retention, DynamoDB TTL, backups and retention. Distributed DynamoDB-backed rate limiting and trusted-proxy IP parsing are now implemented in code; verify Amplify/CloudFront headers before setting `TRUSTED_PROXY_HOPS` or `TRUSTED_CLIENT_IP_HEADER`.
5. Verify using real HTTPS in the deployed test environment: login, logout and revoked session, coordinator/volunteer permissions, cross-tenant denial, CSRF/origin rejection, concurrent claims, partial deliveries and reconciliation. Enforce authorization inside route/data handlers as well as the proxy; AWS notes that proxy and server routes may execute separately, and that proxy-only access checks are insufficient. Test DynamoDB session lookups within the proxy's shorter timeout. Validate AWS costs and remove only explicitly identified test resources afterward.

Reference: [AWS Amplify Next.js support and middleware guidance](https://docs.aws.amazon.com/amplify/latest/userguide/ssr-amplify-support.html).

## Cost and CLI constraints

AWS documents a free Amplify Basic plan with usage limits, but DynamoDB, Cognito, CloudWatch and other independently provisioned services can be billed separately. A per-account ₹500/month ceiling cannot be guaranteed from the hosting plan alone. A $3 account budget with email alerts is configured; it does not automatically stop charges. The system AWS CLI was version 2.40.3 and did not recognize `amplifygen3`; an isolated AWS-signed CLI 2.44.3 was extracted under `F:\PROJECTS\.blanket-aws-tools` without replacing the system installation.

References: [Amplify pricing](https://aws.amazon.com/amplify/pricing/), [pricing and spend limits](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html), [AWS Builder Center CLI guide](https://builder.aws.com/content/3NAOwCCvWFVv6OBDblSEhXcaFDg/how-to-build-and-deploy-a-full-stack-app-with-aws-amplify).

The public GitHub repository is source code, not an HTTPS deployment of the application.
