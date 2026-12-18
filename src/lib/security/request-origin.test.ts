import { expect, it } from "vitest";
import { trustedRequestOrigin } from "./request-origin";

it("allows only explicit local hosts until real tenant isolation exists", () => {
  expect(trustedRequestOrigin("127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
  expect(trustedRequestOrigin("evil.example")).toBeNull();
  expect(trustedRequestOrigin("example.com", "https://example.com")).toBeNull();
  expect(trustedRequestOrigin("127.0.0.1:3000", "https://example.com")).toBeNull();
});
