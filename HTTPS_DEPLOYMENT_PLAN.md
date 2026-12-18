# HTTPS deployment readiness

Status: **not deployed and not safe to expose publicly**. The proxy, login, and logout use centralized origin checks. Local HTTP is the default. HTTPS requires explicit `PUBLIC_HTTPS_ENABLED=true`, `REQUIRE_ORGANIZATION_MEMBERSHIP=true`, a valid `PUBLIC_HTTPS_ORIGIN`, and an `ORG_TABLE_MAP` whose distinct tenant tables exclude the auth table. These checks validate configuration, not the actual isolation implementation. Do not set these production options until all tenant and HTTPS tests below pass.

Before enabling a public endpoint:

1. Provision and validate administrator-managed memberships and separate business tables for each organization as described in `ORGANIZATION_ISOLATION_PLAN.md`. Existing business records are unscoped and must not be implicitly migrated. The live isolation test has passed on temporary tables, but deployed end-to-end validation remains outstanding.
2. Evaluate AWS Amplify's current Next.js adapter for the installed Next.js version, with managed TLS, a separate test environment and least-privilege IAM. AWS documents Next.js 16.2+ proxy support using its current adapter; verify the exact adapter, runtime, region and costs before deployment. Configure an exact HTTPS application origin; never construct trusted origins from arbitrary forwarded headers.
3. After isolation is verified, review the centralized origin validation for proxy, login and logout. Permit only the configured origin and same-origin mutations, preserve `Secure`, `HttpOnly`, `SameSite` session cookies, and reject an absent or malformed configuration. Do not log credentials or cookies.
4. Configure network-wide abuse protection, session signing-key rotation, monitoring, backups and retention. The current per-account login limiter is not a complete anti-abuse system.
5. Verify using real HTTPS in the deployed test environment: login, logout and revoked session, coordinator/volunteer permissions, cross-tenant denial, CSRF/origin rejection, concurrent claims, partial deliveries and reconciliation. Enforce authorization inside route/data handlers as well as the proxy; AWS notes that proxy and server routes may execute separately, and that proxy-only access checks are insufficient. Test DynamoDB session lookups within the proxy's shorter timeout. Validate AWS costs and remove only explicitly identified test resources afterward.

Reference: [AWS Amplify Next.js support and middleware guidance](https://docs.aws.amazon.com/amplify/latest/userguide/ssr-amplify-support.html).

## Cost and CLI constraints

AWS documents a free Amplify Basic plan with usage limits, but DynamoDB, Cognito, CloudWatch and other independently provisioned services can be billed separately. A per-account ₹500/month ceiling cannot be guaranteed from the hosting plan alone. Set a conservative budget alarm and monitor all service usage; budget alerts do not automatically stop charges. Verify the actual account, region, free-tier and usage assumptions before creating anything. The system AWS CLI was version 2.40.3 and did not recognize `amplifygen3`; an isolated AWS-signed CLI 2.44.3 was extracted under `F:\PROJECTS\.blanket-aws-tools` without replacing the system installation. No hosting service has been provisioned.

References: [Amplify pricing](https://aws.amazon.com/amplify/pricing/), [pricing and spend limits](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html), [AWS Builder Center CLI guide](https://builder.aws.com/content/3NAOwCCvWFVv6OBDblSEhXcaFDg/how-to-build-and-deploy-a-full-stack-app-with-aws-amplify).

The public GitHub repository is source code, not an HTTPS deployment of the application.
