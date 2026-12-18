import { describe, expect, it } from "vitest";
import { migrationTarget, tenantPartitionKey } from "./tenant-key";

describe("tenant migration key safety", () => {
  it("separates identical resource identifiers across organizations", () => {
    expect(tenantPartitionKey("north", "CLAIM#1")).not.toBe(tenantPartitionKey("south", "CLAIM#1"));
    expect(tenantPartitionKey("north", "CLAIM#1")).toBe("ORG#north#CLAIM#1");
  });
  it("rejects ambiguous keys and unapproved legacy assignments", () => {
    expect(() => tenantPartitionKey("north#south", "CLAIM#1")).toThrow();
    expect(() => tenantPartitionKey("north", "ORG#south#CLAIM#1")).toThrow();
    expect(() => migrationTarget("north", "CLAIM#1", false)).toThrow();
  });
});
