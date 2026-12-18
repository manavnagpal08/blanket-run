import { expect, it } from "vitest";
import { secureSessionCookie } from "./session-cookie";

it("marks sessions Secure for production or any explicitly configured HTTPS origin", () => {
  expect(secureSessionCookie("development", undefined)).toBe(false);
  expect(secureSessionCookie("production", undefined)).toBe(true);
  expect(secureSessionCookie("development", "https://example.com")).toBe(true);
});
