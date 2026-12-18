import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

describe("local demo gate", () => {
  const password = "a-strong-demo-password-12345";
  afterEach(() => { delete process.env.LOCAL_DEMO_PASSWORD; });
  it("fails closed when unconfigured and rejects non-loopback hosts", async () => {
    delete process.env.LOCAL_DEMO_PASSWORD;
    expect((await middleware(new NextRequest("http://localhost:3000/api/dashboard"))).status).toBe(503);
    process.env.LOCAL_DEMO_PASSWORD = password;
    expect((await middleware(new NextRequest("http://evil.example/api/dashboard"))).status).toBe(403);
  });
  it("requires credentials and same-origin for mutations", async () => {
    process.env.LOCAL_DEMO_PASSWORD = password;
    expect((await middleware(new NextRequest("http://localhost:3000/api/dashboard"))).status).toBe(401);
    const authorization = `Basic ${btoa(`coordinator:${password}`)}`;
    const denied = new NextRequest("http://localhost:3000/api/claims", { method: "POST", headers: { authorization, origin: "http://evil.example" } });
    expect((await middleware(denied)).status).toBe(403);
    const allowed = new NextRequest("http://localhost:3000/api/claims", { method: "POST", headers: { authorization, origin: "http://localhost:3000" } });
    expect((await middleware(allowed)).status).toBe(200);
  });
});
