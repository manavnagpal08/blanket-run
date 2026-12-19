import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterAll, describe, expect, it } from "vitest";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getCsvExport } from "@/app/api/export/csv/route";
import {
  GET as getArchive,
  POST as postArchive,
} from "@/app/api/handoff/archive/route";
import { POST as postEscalateStale } from "@/app/api/requests/escalate-stale/route";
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
      Origin: "http://localhost",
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

    const resGetArchive = await getArchive(
      new Request("http://localhost/api/handoff/archive", { method: "GET" })
    );
    expect(resGetArchive.status).toBe(401);

    const resCsv = await getCsvExport(
      new Request("http://localhost/api/export/csv", { method: "GET" })
    );
    expect(resCsv.status).toBe(401);

    const resEscalate = await postEscalateStale(
      new Request("http://localhost/api/requests/escalate-stale", {
        method: "POST",
      })
    );
    expect(resEscalate.status).toBe(401);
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

      const resVolGetArchive = await getArchive(
        new Request("http://localhost/api/handoff/archive", {
          method: "GET",
          headers: { Cookie: vol.cookieHeader },
        })
      );
      expect(resVolGetArchive.status).toBe(403);

      const resVolEscalate = await postEscalateStale(
        new Request("http://localhost/api/requests/escalate-stale", {
          method: "POST",
          headers: {
            Cookie: vol.cookieHeader,
            "X-CSRF-Token": vol.csrfToken,
          },
        })
      );
      expect(resVolEscalate.status).toBe(403);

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

      const resListArchive = await getArchive(
        new Request("http://localhost/api/handoff/archive", {
          method: "GET",
          headers: { Cookie: coord.cookieHeader },
        })
      );
      expect(resListArchive.status).toBe(200);
      const listData = await resListArchive.json();
      expect(
        listData.items.some(
          (item: { key: string; presignedUrl: string }) =>
            item.key === data.key && item.presignedUrl.startsWith("https://")
        )
      ).toBe(true);

      const resCsv = await getCsvExport(
        new Request("http://localhost/api/export/csv", {
          method: "GET",
          headers: { Cookie: coord.cookieHeader },
        })
      );
      expect(resCsv.status).toBe(200);
      expect(resCsv.headers.get("content-type")).toContain("text/csv");
      const csvText = await resCsv.text();
      expect(csvText).toContain("RecordType");

      const resEscalate = await postEscalateStale(
        new Request("http://localhost/api/requests/escalate-stale", {
          method: "POST",
          headers: {
            Cookie: coord.cookieHeader,
            "X-CSRF-Token": coord.csrfToken,
          },
        })
      );
      expect(resEscalate.status).toBe(200);
      const escData = await resEscalate.json();
      expect(typeof escData.escalatedCount).toBe("number");
    },
    45000
  );
});
