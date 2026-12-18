/** Public HTTPS can never opt out of verified organization membership. */
export function membershipRequired(): boolean {
  return process.env.REQUIRE_ORGANIZATION_MEMBERSHIP === "true" || !!process.env.PUBLIC_HTTPS_ORIGIN;
}
