import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { principal } from "./session";

describe("verified local session", () => {
  it("accepts signed roles and rejects tampered and expired identities", () => {
    const secret = "test-only-password-at-least-24-characters";
    process.env.LOCAL_DEMO_PASSWORD = secret;
    const make = (role: string, exp: number) => {
      const value = Buffer.from(JSON.stringify({ sub: "user-1", role, exp, sid: "session-1" })).toString("base64url");
      return value + "." + createHmac("sha256", secret).update(value).digest("base64url");
    };
    const request = (cookie: string) => new Request("http://localhost/api/dashboard", { headers: { cookie: `blanket_session=${cookie}` } });
    const good = make("volunteer", Math.floor(Date.now()/1000)+60);
    expect(principal(request(good))).toEqual({ sub: "user-1", role: "volunteer", sid: "session-1" });
    expect(principal(request(good+"x"))).toBeNull();
    expect(principal(request(make("volunteer", 1)))).toBeNull();
    expect(principal(request(make("admin", Math.floor(Date.now()/1000)+60)))).toBeNull();
  });
});
