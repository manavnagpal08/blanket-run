/** Authorization policy groundwork. Not wired to routes; never trust browser input. */
export type VerifiedPrincipal = {
  subject: string;
  organizationId: string;
  role: "coordinator" | "volunteer";
};

export type ProtectedResource = {
  organizationId?: string;
  volunteerSubject?: string;
};

/** Fail closed for missing identity, unscoped records and unknown actions. */
export function mayAccess(
  principal: VerifiedPrincipal | null,
  action: "manage" | "view" | "transition-own-claim",
  resource: ProtectedResource,
): boolean {
  if (!principal?.subject || !principal.organizationId || !resource.organizationId ||
      principal.organizationId !== resource.organizationId) return false;
  if (principal.role === "coordinator") return true;
  return principal.role === "volunteer" &&
    (action === "view" || action === "transition-own-claim") &&
    !!resource.volunteerSubject && resource.volunteerSubject === principal.subject;
}
