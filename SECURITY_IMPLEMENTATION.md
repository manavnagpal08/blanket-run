# Security implementation requirements

The application supports Cognito coordinator and volunteer sessions for a single-organization local demonstration. Do not expose it publicly or use real personal data. AWS credentials on the server are separate from end-user identity.

A local Cognito sign-in is available at `http://127.0.0.1:3000/login` after restarting. Usernames are `coordinator` and `volunteer-demo`; their passwords are in the ignored `.env.local` variables `COGNITO_DEMO_PASSWORD` and `COGNITO_VOLUNTEER_PASSWORD`. Keep credentials out of Git and recordings. The single-organization demo binds volunteer claims to signed identities, but has no organization isolation. A DynamoDB-backed fixed-window limit allows five login attempts per account per minute; it does not replace network-wide abuse controls. Logout deletes the stored session. New session and limiter records include `expiresAt` for DynamoDB TTL (asynchronous cleanup); older session records without it require separate cleanup. Production-mode secure cookies require HTTPS; use the dev server for the local HTTP demo.

The normal `npm run dev` and `npm start` scripts bind to `127.0.0.1`. Set `LOCAL_DEMO_PASSWORD` to a strong signing secret of at least 24 characters in ignored `.env.local`, then restart any older server. Cognito-configured installations require Cognito sign-in; the Basic fallback is disabled. Same-origin checks protect mutations. Do not expose the port, reverse-proxy it, or use public tunnels. The middleware Host check is not an independent network security boundary.

Before any public or multi-organization deployment:

1. Review and harden the existing Cognito JWT verification, HttpOnly sessions, same-origin checks and logout for the actual deployment environment, including HTTPS and session invalidation when roles change.
2. Provision roles administratively. Do not trust user-supplied role, organization, or actor. If Cognito custom attributes carry organization identifiers, deny app-client write access to those attributes; verify effective permissions.
3. Introduce organization identifiers and ownership for every collection point, shelter, request, claim and audit record. Define a safe migration of existing demo records. Reject unscoped records in multi-user mode; do not implicitly assign real data to an organization.
4. Authorize every route and every referenced resource on the server. The dashboard must not scan and expose all organizations. Bind claim ownership to verified identity and validate parent-child organization consistency inside transactional mutations. Ensure stale role/session changes are handled.
5. Add origin restrictions, abuse controls appropriate to deployment, least-privilege IAM, safe errors, security headers, audit records, and data-retention policy. Avoid logging credentials and unnecessary personal information.
6. Test unauthenticated, expired, forged role/organization, cross-organization, cross-volunteer, CSRF and simultaneous mutation attempts. Confirm rejected mutations leave DynamoDB unchanged. Test signup and attribute-write restrictions with real app client settings.

Cognito verifies coordinator and volunteer identity in the local single-organization demo. The separate organization-policy module is groundwork and is not wired to the routes. Multi-organization security requires implementation, tests, and a deployment review.
