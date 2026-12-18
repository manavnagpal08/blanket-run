import { describe, expect, it } from "vitest";
import { matchesHttpsOrigin, parseHttpsOrigin } from "./origin-policy";

describe("HTTPS deployment origin policy groundwork", () => {
  it("rejects invalid or non-HTTPS configuration", () => {
    for (const value of [undefined, "http://example.com", "https://localhost", "https://user:pass@example.com", "https://example.com/path", "https://example.com?x=1", "not a url"]) expect(parseHttpsOrigin(value)).toBeNull();
  });
  it("matches only the configured origin, including its port", () => {
    expect(matchesHttpsOrigin("https://example.com:8443", "https://example.com:8443")).toBe(true);
    expect(matchesHttpsOrigin("https://example.com:8443", "https://example.com")).toBe(false);
    expect(matchesHttpsOrigin("https://example.com", "https://example.com.evil.test")).toBe(false);
    expect(matchesHttpsOrigin(undefined, "https://example.com")).toBe(false);
  });
});
