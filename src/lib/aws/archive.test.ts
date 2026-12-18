import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterAll, describe, expect, it } from "vitest";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { POST as postArchive } from "@/app/api/handoff/archive/route";
import { POST as postSeedDemo } from "@/app/api/seed-demo/route";
import { CSRF_COOKIE_NAME } from "@/lib/auth/session";

function extractCookiePair(res: Response): {
  cookieHeader: string;
  csrfToken: string;
} {
  const rawCookies = res.headers.getSetCookie();
  const pairs: string[] = [];
  let csrfToken = "";
  for (const c of rawCookies) {
    const [nv] = c.split(";");
    if (!nv) continue;
    pairs.push(nv.trim());
    if (nv.trim().startsWith(`${CSRF_COOKIE_NAME}=`)) {
      csrfToken = decodeURIComponent(
        nv.trim().slice(`${CSRF_COOKIE_NAME}=`.length)
      );
    }
  }
  return { cookieHeader: pairs.join("; "), csrfToken };
}

async function loginAs(email: string, password: string) {
  const req = new Request("http://localhost/api/auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": `10.0.1.${Math.floor(Math.random() * 200) + 1}`,
    },
    body: JSON.stringify({ email, password }),
  });
  const res = await postLogin(req);
  expect(res.status).toBe(200);
  const { cookieHeader, csrfToken } = extractCookiePair(res);
  return { cookieHeader, csrfToken };
}

describe("S3 Shift Handoff Archive & Seed Demo Authorization", () => {
  const demoPassword = process.env.DEMO_TEST_PASSWORD;
  const createdObjects: Array<{ bucket: string; key: string }> = [];

  afterAll(async () => {
    if (createdObjects.length === 0) return;
    const s3 = new S3Client({
      region: process.env.AWS_REGION || "us-east-1",
    });
    for (const obj of createdObjects) {
      await s3.send(
        new DeleteObjectCommand({
          Bucket: obj.bucket,
          Key: obj.key,
        })
      );
    }
  });

  it("rejects unauthenticated requests to archive and seed-demo with 401", async () => {
    const resArchive = await postArchive(
      new Request("http://localhost/api/handoff/archive", { method: "POST" })
    );
    expect(resArchive.status).toBe(401);

    const resSeed = await postSeedDemo(
      new Request("http://localhost/api/seed-demo", { method: "POST" })
    );
    expect(resSeed.status).toBe(401);
  });

  it.skipIf(!demoPassword)(
    "rejects volunteer role with 403 and allows coordinator S3 presigned archive",
    async () => {
      const vol = await loginAs("volunteer-a@demo.local", demoPassword!);

      const resVolArchive = await postArchive(
        new Request("http://localhost/api/handoff/archive", {
          method: "POST",
          headers: {
            Cookie: vol.cookieHeader,
            "X-CSRF-Token": vol.csrfToken,
          },
        })
      );
      expect(resVolArchive.status).toBe(403);

      const resVolSeed = await postSeedDemo(
        new Request("http://localhost/api/seed-demo", {
          method: "POST",
          headers: {
            Cookie: vol.cookieHeader,
            "X-CSRF-Token": vol.csrfToken,
          },
        })
      );
      expect(resVolSeed.status).toBe(403);

      const coord = await loginAs("coordinator@demo.local", demoPassword!);
      const resCoordArchive = await postArchive(
        new Request("http://localhost/api/handoff/archive", {
          method: "POST",
          headers: {
            Cookie: coord.cookieHeader,
            "X-CSRF-Token": coord.csrfToken,
          },
        })
      );
      expect(resCoordArchive.status).toBe(201);
      const data = await resCoordArchive.json();
      expect(data.bucket).toBe(process.env.S3_ARCHIVE_BUCKET);
      expect(typeof data.key).toBe("string");
      expect(data.key).toContain("handoffs/");
      expect(data.presignedUrl).toMatch(/^https:\/\//);
      expect(data.expiresInSeconds).toBe(60);

      createdObjects.push({ bucket: data.bucket, key: data.key });
    },
    30000
  );
});
