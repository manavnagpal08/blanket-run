import { describe, expect, it } from "vitest";
import { selectMembership } from "./organization-membership";

describe("future organization membership validation", () => {
  const a = { subject: "user-a", organizationId: "org-a", role: "volunteer" as const, active: true };
  it("selects only an exact active membership", () => {
    expect(selectMembership("user-a", "org-a", [a])).toEqual(a);
    expect(selectMembership("user-a", "org-b", [a])).toBeNull();
    expect(selectMembership("user-b", "org-a", [a])).toBeNull();
    expect(selectMembership("user-a", "org-a", [{ ...a, active: false }])).toBeNull();
  });
  it("rejects ambiguous duplicate records", () => {
    expect(selectMembership("user-a", "org-a", [a, a])).toBeNull();
  });
});
