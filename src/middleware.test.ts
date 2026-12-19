import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/security/session-store", () => ({ sessionActive: vi.fn(async () => true) }));
import { NextRequest } from "next/server";
import { proxy as middleware } from "./proxy";
import { createHmac } from "node:crypto";
import { sessionActive } from "@/lib/security/session-store";

describe("local demo gate", () => {
  const password = "a-strong-demo-password-12345";
  const savedPoolId = process.env.COGNITO_USER_POOL_ID;
  beforeEach(() => { delete process.env.COGNITO_USER_POOL_ID; });
  afterEach(() => {
    delete process.env.LOCAL_DEMO_PASSWORD;
    if (savedPoolId) process.env.COGNITO_USER_POOL_ID = savedPoolId;
  });
  it("fails closed when unconfigured and rejects non-loopback hosts", async () => {
    delete process.env.LOCAL_DEMO_PASSWORD;
    delete process.env.COGNITO_USER_POOL_ID;
    expect((await middleware(new NextRequest("http://localhost:3000/api/dashboard"))).status).toBe(503);
    process.env.LOCAL_DEMO_PASSWORD = password;
    expect((await middleware(new NextRequest("http://evil.example/api/dashboard"))).status).toBe(403);
  });
  it("requires credentials and same-origin for mutations", async () => {
    process.env.LOCAL_DEMO_PASSWORD = password;
    expect((await middleware(new NextRequest("http://localhost:3000/api/dashboard"))).status).toBe(401);
    const authorization = `Basic ${btoa(`coordinator:${password}`)}`;
    const denied = new NextRequest("http://localhost:3000/api/claims", { method: "POST", headers: { authorization, origin: "http://evil.example" } });
    expect((await middleware(denied)).status).toBe(401);
    const allowed = new NextRequest("http://localhost:3000/api/claims", { method: "POST", headers: { authorization, origin: "http://localhost:3000" } });
    expect((await middleware(allowed)).status).toBe(401);
  });
  it("accepts a signed unexpired session and rejects tampered and expired sessions", async () => {
    process.env.LOCAL_DEMO_PASSWORD = password;
    const token = (exp: number) => {
      const payload = Buffer.from(JSON.stringify({ sub: "coordinator", role: "coordinator", exp, sid: "test-session" })).toString("base64url");
      return `${payload}.${createHmac("sha256", password).update(payload).digest("base64url")}`;
    };
    const check = async (value: string) => middleware(new NextRequest("http://localhost:3000/api/dashboard", { headers: { cookie: `blanket_session=${value}` } }));
    const valid = token(Math.floor(Date.now() / 1000) + 60);
    expect((await check(valid)).status).toBe(200);
    vi.mocked(sessionActive).mockResolvedValueOnce(false);
    expect((await check(valid)).status).toBe(401);
    expect((await check(valid + "tampered")).status).toBe(401);
    expect((await check(token(1))).status).toBe(401);
    const csrf = new NextRequest("http://localhost:3000/api/claims", { method: "POST", headers: { cookie: `blanket_session=${valid}`, origin: "http://evil.example" } });
    expect((await middleware(csrf)).status).toBe(403);
  });
});
