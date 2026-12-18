import { afterEach, expect, it } from "vitest";
import { tenantTable } from "./tenant-table";
const original = { ...process.env };
afterEach(() => { process.env = { ...original }; });
it("requires explicit unique business tables for verified organizations", () => {
  process.env.REQUIRE_ORGANIZATION_MEMBERSHIP = "true";
  process.env.DYNAMODB_TABLE_NAME = "auth-table";
  process.env.ORG_TABLE_MAP = JSON.stringify({ north: "north-table", south: "south-table" });
  expect(tenantTable("north")).toBe("north-table");
  expect(tenantTable("south")).toBe("south-table");
  expect(() => tenantTable()).toThrow();
  expect(() => tenantTable("unknown")).toThrow();
  process.env.ORG_TABLE_MAP = JSON.stringify({ north: "same-table", south: "same-table" });
  expect(() => tenantTable("north")).toThrow();
  process.env.ORG_TABLE_MAP = JSON.stringify({ north: "auth-table" });
  expect(() => tenantTable("north")).toThrow();
});
