# HTTPS deployment readiness

Status: **not deployed and not safe to expose publicly**. The proxy, login, and logout use centralized origin checks. They accept local HTTP access; a configured HTTPS origin still fails closed while the tenant-isolation gate remains disabled. This is groundwork, not a completed deployment.

Before enabling a public endpoint:

1. Complete and test tenant isolation described in `ORGANIZATION_ISOLATION_PLAN.md`. Existing business records are not tenant scoped. Do not switch on public access merely by removing the loopback check.
2. Choose an AWS host supporting the installed Next.js version and Node-runtime proxy, with TLS termination managed by that host. Use a separate test environment and least-privilege IAM. Configure an exact HTTPS application origin; never construct trusted origins from arbitrary forwarded headers.
3. After isolation is verified, review the centralized origin validation for proxy, login and logout. Permit only the configured origin and same-origin mutations, preserve `Secure`, `HttpOnly`, `SameSite` session cookies, and reject an absent or malformed configuration. Do not log credentials or cookies.
4. Configure network-wide abuse protection, session signing-key rotation, monitoring, backups and retention. The current per-account login limiter is not a complete anti-abuse system.
5. Verify using real HTTPS in the deployed test environment: login, logout and revoked session, coordinator/volunteer permissions, cross-tenant denial, CSRF/origin rejection, concurrent claims, partial deliveries and reconciliation. Validate AWS costs and remove only explicitly identified test resources afterward.

The public GitHub repository is source code, not an HTTPS deployment of the application.
