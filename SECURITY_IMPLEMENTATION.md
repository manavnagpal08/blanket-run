# Security implementation requirements

The application has a single-operator local demonstration gate, not multi-user identity or authorization. Do not expose it publicly or use real personal data. AWS identity credentials on the server do not authenticate end users.

A local coordinator Cognito sign-in is also available at `http://127.0.0.1:3000/login` after restarting. The username is `coordinator`; the Cognito password is in the ignored `.env.local` variable `COGNITO_DEMO_PASSWORD`. Keep credentials out of Git and recordings. This does not implement volunteers or organization isolation. The in-memory lockout is single-process only. Logout clears the browser cookie but cannot revoke a copied cookie before its 30-minute expiration. Production-mode secure cookies require HTTPS; use the dev server for the local HTTP demo.

The normal `npm run dev` and `npm start` scripts bind to `127.0.0.1`. Set `LOCAL_DEMO_PASSWORD` to a strong secret of at least 24 characters in the ignored `.env.local` file, then restart the server. Open `http://127.0.0.1:3000` and authenticate as `coordinator` using that secret. A server already running before this change must be stopped and restarted; its previous binding may be broader. The gate requires same-origin requests for mutations and rejects missing credentials. Basic authentication is protected only by the local network boundary here: it is not safe for public deployment, does not support individual identities, roles, logout, session revocation or organization isolation. Do not expose the port, reverse-proxy it, or use public tunnels. Middleware's Host check is not an independent network security boundary.

Before multi-user deployment:

1. Implement verified managed identity with signature, issuer, expiration, token-use and audience/client validation. Store tokens server-side or in suitably protected HttpOnly sessions. Implement CSRF protection for cookie-authenticated mutations and secure logout.
2. Provision roles administratively. Do not trust user-supplied role, organization, or actor. If Cognito custom attributes carry organization identifiers, deny app-client write access to those attributes; verify effective permissions.
3. Introduce organization identifiers and ownership for every collection point, shelter, request, claim and audit record. Define a safe migration of existing demo records. Reject unscoped records in multi-user mode; do not implicitly assign real data to an organization.
4. Authorize every route and every referenced resource on the server. The dashboard must not scan and expose all organizations. Bind claim ownership to verified identity and validate parent-child organization consistency inside transactional mutations. Ensure stale role/session changes are handled.
5. Add origin restrictions, abuse controls appropriate to deployment, least-privilege IAM, safe errors, security headers, audit records, and data-retention policy. Avoid logging credentials and unnecessary personal information.
6. Test unauthenticated, expired, forged role/organization, cross-organization, cross-volunteer, CSRF and simultaneous mutation attempts. Confirm rejected mutations leave DynamoDB unchanged. Test signup and attribute-write restrictions with real app client settings.

The local gate is not managed identity or multi-user security. The policy module is groundwork and is not wired to the routes. Multi-user security requires implementation, tests, and a deployment review.
