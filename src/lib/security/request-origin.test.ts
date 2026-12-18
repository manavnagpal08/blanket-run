import { afterEach, expect, it } from "vitest";
import { trustedRequestOrigin } from "./request-origin";

afterEach(() => { delete process.env.PUBLIC_HTTPS_ENABLED; delete process.env.REQUIRE_ORGANIZATION_MEMBERSHIP; delete process.env.ORG_TABLE_MAP; });

it("allows only explicit local hosts until real tenant isolation exists", () => {
  expect(trustedRequestOrigin("127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
  expect(trustedRequestOrigin("evil.example")).toBeNull();
  expect(trustedRequestOrigin("example.com", "https://example.com")).toBeNull();
  expect(trustedRequestOrigin("127.0.0.1:3000", "https://example.com")).toBeNull();
});

it("allows an exact public HTTPS origin only with an explicitly enabled, strict, distinct-table configuration", () => {
  process.env.PUBLIC_HTTPS_ENABLED = "true";
  process.env.REQUIRE_ORGANIZATION_MEMBERSHIP = "true";
  process.env.ORG_TABLE_MAP = JSON.stringify({ alpha: "tenant-alpha" });
  expect(trustedRequestOrigin("demo.example", "https://demo.example")).toBe("https://demo.example");
  expect(trustedRequestOrigin("evil.example", "https://demo.example")).toBeNull();
  expect(trustedRequestOrigin("demo.example", "http://demo.example")).toBeNull();
  process.env.ORG_TABLE_MAP = JSON.stringify({ alpha: "tenant-alpha", beta: "tenant-alpha" });
  expect(trustedRequestOrigin("demo.example", "https://demo.example")).toBeNull();
  process.env.ORG_TABLE_MAP = JSON.stringify({ alpha: process.env.DYNAMODB_TABLE_NAME || "blanket-run" });
  expect(trustedRequestOrigin("demo.example", "https://demo.example")).toBeNull();
});
