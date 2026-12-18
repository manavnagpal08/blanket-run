/** Key format for a future tenant migration; existing repository calls are not yet scoped. */
export function tenantPartitionKey(organizationId: string, legacyPartitionKey: string): string {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(organizationId)) throw new Error("Invalid organization identifier");
  if (!legacyPartitionKey || legacyPartitionKey.length > 900 || legacyPartitionKey.startsWith("ORG#")) throw new Error("Invalid business key");
  return `ORG#${organizationId}#${legacyPartitionKey}`;
}

/** Legacy records are never silently assigned to an organization. */
export function migrationTarget(organizationId: string, legacyPartitionKey: string, explicitlyApproved: boolean): string {
  if (!explicitlyApproved) throw new Error("Explicit record classification required");
  return tenantPartitionKey(organizationId, legacyPartitionKey);
}
