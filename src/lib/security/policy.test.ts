import { describe, expect, it } from "vitest";
import { mayAccess, type VerifiedPrincipal } from "./policy";

describe("authorization policy groundwork", () => {
  const coordinator: VerifiedPrincipal = { subject: "c1", organizationId: "org-a", role: "coordinator" };
  const volunteer: VerifiedPrincipal = { subject: "v1", organizationId: "org-a", role: "volunteer" };
  it("rejects missing or mismatched organization and identity", () => {
    expect(mayAccess(null, "view", { organizationId: "org-a" })).toBe(false);
    expect(mayAccess(coordinator, "manage", {})).toBe(false);
    expect(mayAccess(coordinator, "manage", { organizationId: "org-b" })).toBe(false);
  });
  it("restricts volunteers to their own scoped claim", () => {
    expect(mayAccess(volunteer, "manage", { organizationId: "org-a", volunteerSubject: "v1" })).toBe(false);
    expect(mayAccess(volunteer, "transition-own-claim", { organizationId: "org-a", volunteerSubject: "v2" })).toBe(false);
    expect(mayAccess(volunteer, "transition-own-claim", { organizationId: "org-a", volunteerSubject: "v1" })).toBe(true);
    expect(mayAccess(coordinator, "manage", { organizationId: "org-a" })).toBe(true);
  });
});
