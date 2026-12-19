# Deployment review — 18 December 2026

The fictional-data HTTPS demo uses Amplify deployment `tgh1rqlug4`, a dedicated server-side signing secret, a verified Cognito membership registry, and distinct DynamoDB tables for the north and south demo organizations. The old unscoped authentication-table business records were not migrated. The seeded north scenario is fictional.

Verified on the live deployment: coordinator and volunteer login; north/south dashboard separation and rejection of cross-organization writes; coordinator-only and cross-origin denial; a volunteer claim and pickup; coordinator partial receipt and reconciliation; CSV export; S3 archive and presigned download; logout and subsequent session rejection. Two temporary tables were also used for a separate live isolation test and removed. Source tests passed 66 tests, with the opt-in live isolation test run separately.

Remaining work before production use:

- Replace process-local IP rate limiting and untrusted forwarded-IP assumptions with a distributed or edge abuse control. The login also has a shared per-account limit, but that alone does not bound all traffic or costs.
- Configure and exercise backups, restoration, incident response, key rotation, monitoring and independent security review. Test revocation and authorization under race conditions and perform broader load and accessibility testing.
- Dashboard and some workflow reads use scans; introduce scalable access patterns and verify performance at realistic data volumes. The demo tables have very low throughput limits and can throttle normal traffic.
- S3 public-access blocks and default encryption were checked, and the hosting role is restricted to the two demo organization prefixes. The bucket has no lifecycle policy; decide retention with the data owner before deleting archived data. Custom CloudWatch metrics are disabled unless explicitly enabled because they can incur charges.
- A $3 monthly account AWS Budget has actual 50% and 80% and forecasted 100% email thresholds. It is a monitor, not an enforced ₹500 spending ceiling: separate AWS services and billing delays can lead to higher costs. Review actual usage regularly.

The code contains a legacy local session path as well as the new Cognito path. The deployed configuration selects the Cognito path. Remove the legacy path only after verifying local migration and rollback needs.
