/** Fail-closed membership validation for the future tenant migration.
 * This helper is not yet wired to routes and does not establish isolation.
 */
export type OrganizationMembership = { subject: string; organizationId: string; role: "coordinator" | "volunteer"; active: boolean };

export function selectMembership(subject: string, organizationId: string, records: OrganizationMembership[]): OrganizationMembership | null {
  if (!subject || !organizationId) return null;
  const matching = records.filter((record) => record.subject === subject && record.organizationId === organizationId && record.active && (record.role === "coordinator" || record.role === "volunteer"));
  return matching.length === 1 ? matching[0] : null;
}
