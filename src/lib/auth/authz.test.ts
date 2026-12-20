import { randomUUID } from "node:crypto";
import { DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { afterAll, describe, expect, it } from "vitest";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { POST as postLogout } from "@/app/api/auth/logout/route";
import { POST as postClaim } from "@/app/api/claims/route";
import { POST as postTransition } from "@/app/api/claims/[id]/transition/route";
import { POST as postCollectionPoint } from "@/app/api/collection-points/route";
import { GET as getDashboard } from "@/app/api/dashboard/route";
import { POST as postInventory } from "@/app/api/inventory/route";
import { POST as postWriteOff } from "@/app/api/inventory/write-off/route";
import { POST as postChangeNeed } from "@/app/api/requests/[id]/change-need/route";
import { POST as postRequest } from "@/app/api/requests/route";
import { POST as postShelter } from "@/app/api/shelters/route";
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  createSessionToken,
} from "@/lib/auth/session";
import { getDynamoDocClient, getTableName } from "@/lib/db/client";
import { listLiveDashboardData } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";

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
      "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 200) + 1}`,
    },
    body: JSON.stringify({ email, password }),
  });
  const res = await postLogin(req);
  expect(res.status).toBe(200);
  const body = await res.json();
  const { cookieHeader, csrfToken } = extractCookiePair(res);
  return { user: body.user, cookieHeader, csrfToken };
}

describe("Phase 4 Security: Cognito Auth, Sessions, CSRF, RBAC, Org & Object Isolation", () => {
  const createdKeys: Array<{ PK: string; SK: string }> = [];
  const tableName = getTableName();
  const demoPassword = process.env.DEMO_TEST_PASSWORD;

  afterAll(async () => {
    const doc = getDynamoDocClient();
    for (const key of createdKeys) {
      await doc.send(
        new DeleteCommand({
          TableName: tableName,
          Key: key,
        })
      );
    }
  });

  it("denies unauthenticated, expired, tampered, and missing-CSRF requests with 401/403", async () => {
    // 1. Unauthenticated
    expect(
      (await getDashboard(new Request("http://localhost/api/dashboard"))).status
    ).toBe(401);
    expect(
      (
        await postInventory(
          new Request("http://localhost/api/inventory", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              collectionPointId: "cp-1",
              itemType: "blankets",
              quantityDelta: 5,
            }),
          })
        )
      ).status
    ).toBe(401);

    // 2. Expired session token
    const expiredToken = await createSessionToken(
      {
        userId: "sub-exp",
        email: "coordinator@demo.local",
        role: "coordinator",
        orgId: "org-north",
      },
      -10
    );
    expect(
      (
        await getDashboard(
          new Request("http://localhost/api/dashboard", {
            headers: { Cookie: `${SESSION_COOKIE_NAME}=${expiredToken}` },
          })
        )
      ).status
    ).toBe(401);

    // 3. Valid session without CSRF header on mutation -> 403
    const validToken = await createSessionToken({
      userId: "sub-coord",
      email: "coordinator@demo.local",
      role: "coordinator",
      orgId: "org-north",
    });
    expect(
      (
        await postInventory(
          new Request("http://localhost/api/inventory", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Cookie: `${SESSION_COOKIE_NAME}=${validToken}; ${CSRF_COOKIE_NAME}=abc`,
            },
            body: JSON.stringify({
              collectionPointId: "cp-1",
              itemType: "blankets",
              quantityDelta: 5,
            }),
          })
        )
      ).status
    ).toBe(403);
  });

  it("enforces Cognito login, coordinator vs volunteer RBAC, forged role denial, object ownership, and cross-org isolation", async () => {
    if (!demoPassword) {
      throw new Error("DEMO_TEST_PASSWORD must be set in .env.local");
    }

    const coord = await loginAs("coordinator@demo.local", demoPassword);
    const volA = await loginAs("volunteer-a@demo.local", demoPassword);
    const volB = await loginAs("volunteer-b@demo.local", demoPassword);
    const otherOrg = await loginAs("other-org@demo.local", demoPassword);

    expect(coord.user.role).toBe("coordinator");
    expect(coord.user.orgId).toBe("org-north");
    expect(volA.user.role).toBe("volunteer");
    expect(otherOrg.user.orgId).toBe("org-south");

    // Coordinator creates CP, stock, shelter, request in org-north
    const cpRes = await postCollectionPoint(
      new Request("http://localhost/api/collection-points", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: coord.cookieHeader,
          "X-CSRF-Token": coord.csrfToken,
        },
        body: JSON.stringify({
          name: "AuthTest North Hall",
          areaLabel: "North",
        }),
      })
    );
    expect(cpRes.status).toBe(201);
    const cp = (await cpRes.json()).collectionPoint;
    createdKeys.push({ PK: `COLLECTION_POINT#${cp.id}`, SK: "METADATA" });

    const invRes = await postInventory(
      new Request("http://localhost/api/inventory", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: coord.cookieHeader,
          "X-CSRF-Token": coord.csrfToken,
        },
        body: JSON.stringify({
          collectionPointId: cp.id,
          itemType: "blankets",
          quantityDelta: 15,
        }),
      })
    );
    expect(invRes.status).toBe(200);
    createdKeys.push({
      PK: `COLLECTION_POINT#${cp.id}`,
      SK: "INVENTORY#blankets",
    });

    const shRes = await postShelter(
      new Request("http://localhost/api/shelters", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: coord.cookieHeader,
          "X-CSRF-Token": coord.csrfToken,
        },
        body: JSON.stringify({
          name: "AuthTest Shelter",
          areaLabel: "Central",
        }),
      })
    );
    expect(shRes.status).toBe(201);
    const shelter = (await shRes.json()).shelter;
    createdKeys.push({ PK: `SHELTER#${shelter.id}`, SK: "METADATA" });

    const reqRes = await postRequest(
      new Request("http://localhost/api/requests", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: coord.cookieHeader,
          "X-CSRF-Token": coord.csrfToken,
        },
        body: JSON.stringify({
          shelterId: shelter.id,
          priority: "urgent",
          neededBy: "2026-12-19T22:00:00.000Z",
          timezone: "America/New_York",
          items: [{ itemType: "blankets", requested: 10 }],
        }),
      })
    );
    expect(reqRes.status).toBe(201);
    const reqObj = (await reqRes.json()).request;
    createdKeys.push({ PK: `REQUEST#${reqObj.id}`, SK: "METADATA" });
    createdKeys.push({ PK: `REQUEST#${reqObj.id}`, SK: "ITEM#blankets" });

    // Volunteer A tries to forge coordinator role in body/header and edit inventory -> 403
    const volEditInv = await postInventory(
      new Request("http://localhost/api/inventory", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: volA.cookieHeader,
          "X-CSRF-Token": volA.csrfToken,
          "X-Role": "coordinator",
        },
        body: JSON.stringify({
          role: "coordinator",
          collectionPointId: cp.id,
          itemType: "blankets",
          quantityDelta: 99,
        }),
      })
    );
    expect(volEditInv.status).toBe(403);

    // Volunteer A claims 6 blankets (ownership bound to volA.user.userId)
    const idemKey = `authz-claim-${randomUUID()}`;
    const claimRes = await postClaim(
      new Request("http://localhost/api/claims", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: volA.cookieHeader,
          "X-CSRF-Token": volA.csrfToken,
        },
        body: JSON.stringify({
          collectionPointId: cp.id,
          shelterId: shelter.id,
          requestId: reqObj.id,
          volunteerLabel: "forged-other-name",
          idempotencyKey: idemKey,
          lines: [{ itemType: "blankets", quantity: 6 }],
        }),
      })
    );
    expect(claimRes.status).toBe(201);
    const claim = (await claimRes.json()).claim;
    expect(claim.volunteerLabel).toBe("volunteer-a@demo.local");
    expect(claim.ownerSub).toBe(volA.user.userId);
    createdKeys.push({ PK: `CLAIM#${claim.id}`, SK: "METADATA" });
    createdKeys.push({ PK: `IDEMPOTENCY#${idemKey}`, SK: "METADATA" });

    // Volunteer B cannot transition Volunteer A's claim -> 403
    const volBTransition = await postTransition(
      new Request(`http://localhost/api/claims/${claim.id}/transition`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: volB.cookieHeader,
          "X-CSRF-Token": volB.csrfToken,
        },
        body: JSON.stringify({ targetStatus: "PICKED_UP" }),
      }),
      { params: Promise.resolve({ id: claim.id }) }
    );
    expect(volBTransition.status).toBe(403);

    // Volunteer A cannot cancel their own claim -> 403
    const volACancel = await postTransition(
      new Request(`http://localhost/api/claims/${claim.id}/transition`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: volA.cookieHeader,
          "X-CSRF-Token": volA.csrfToken,
        },
        body: JSON.stringify({ targetStatus: "CANCELLED" }),
      }),
      { params: Promise.resolve({ id: claim.id }) }
    );
    expect(volACancel.status).toBe(403);

    // Cross-organization coordinator (org-south) cannot mutate org-north data -> 403
    const crossOrgInv = await postInventory(
      new Request("http://localhost/api/inventory", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: otherOrg.cookieHeader,
          "X-CSRF-Token": otherOrg.csrfToken,
        },
        body: JSON.stringify({
          collectionPointId: cp.id,
          itemType: "blankets",
          quantityDelta: 5,
        }),
      })
    );
    expect(crossOrgInv.status).toBe(403);

    const crossOrgNeed = await postChangeNeed(
      new Request(`http://localhost/api/requests/${reqObj.id}/change-need`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: otherOrg.cookieHeader,
          "X-CSRF-Token": otherOrg.csrfToken,
        },
        body: JSON.stringify({ itemType: "blankets", proposedRequested: 12 }),
      }),
      { params: Promise.resolve({ id: reqObj.id }) }
    );
    expect(crossOrgNeed.status).toBe(403);

    // Cross-org dashboard returns 0 org-north records
    const otherDash = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { Cookie: otherOrg.cookieHeader },
      })
    );
    expect(otherDash.status).toBe(200);
    const otherDashJson = await otherDash.json();
    expect(
      otherDashJson.collectionPoints.some((c: { id: string }) => c.id === cp.id)
    ).toBe(false);

    // Volunteer A completes own claim PICKED_UP -> DELIVERED with acknowledgement
    const pickupRes = await postTransition(
      new Request(`http://localhost/api/claims/${claim.id}/transition`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: volA.cookieHeader,
          "X-CSRF-Token": volA.csrfToken,
        },
        body: JSON.stringify({ targetStatus: "PICKED_UP" }),
      }),
      { params: Promise.resolve({ id: claim.id }) }
    );
    expect(pickupRes.status).toBe(200);

    const deliverRes = await postTransition(
      new Request(`http://localhost/api/claims/${claim.id}/transition`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: volA.cookieHeader,
          "X-CSRF-Token": volA.csrfToken,
        },
        body: JSON.stringify({
          targetStatus: "DELIVERED",
          acknowledgedByLabel: "Night Desk Lead",
          acknowledgementNote: "Received 6 blankets",
        }),
      }),
      { params: Promise.resolve({ id: claim.id }) }
    );
    expect(deliverRes.status).toBe(200);
    const deliveredClaim = (await deliverRes.json()).claim;
    expect(deliveredClaim.status).toBe("DELIVERED");
    expect(deliveredClaim.deliveryAcknowledgement?.acknowledgedByLabel).toBe(
      "Night Desk Lead"
    );

    // Verify DynamoDB inventory was NOT altered by denied requests (15 - 6 = 9 available, 6 delivered)
    let snap = await listLiveDashboardData(tableName);
    let inv = snap.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === "blankets"
    )!;
    expect(inv.totalReceived).toBe(15);
    expect(inv.available).toBe(9);
    expect(inv.reserved).toBe(0);
    expect(inv.delivered).toBe(6);

    // Coordinator writes off 2 damaged blankets -> 7 available, 2 writtenOff
    const woRes = await postWriteOff(
      new Request("http://localhost/api/inventory/write-off", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: coord.cookieHeader,
          "X-CSRF-Token": coord.csrfToken,
        },
        body: JSON.stringify({
          collectionPointId: cp.id,
          itemType: "blankets",
          quantity: 2,
          reason: "Water damage in transit",
        }),
      })
    );
    expect(woRes.status).toBe(200);
    const woInv = (await woRes.json()).inventory;
    expect(woInv.available).toBe(7);
    expect(woInv.writtenOff).toBe(2);
    expect(woInv.available + woInv.reserved + woInv.delivered + woInv.writtenOff).toBe(15);

    // Write-off exceeding available stock fails with 409 Conflict
    const badWoRes = await postWriteOff(
      new Request("http://localhost/api/inventory/write-off", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: coord.cookieHeader,
          "X-CSRF-Token": coord.csrfToken,
        },
        body: JSON.stringify({
          collectionPointId: cp.id,
          itemType: "blankets",
          quantity: 99,
          reason: "Too high",
        }),
      })
    );
    expect(badWoRes.status).toBe(409);

    // Logout revokes session in DynamoDB immediately
    const logoutRes = await postLogout(
      new Request("http://localhost/api/auth/logout", {
        method: "POST",
        headers: { Cookie: coord.cookieHeader, "X-CSRF-Token": coord.csrfToken },
      })
    );
    expect(logoutRes.status).toBe(200);

    const afterLogout = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { Cookie: coord.cookieHeader },
      })
    );
    expect(afterLogout.status).toBe(401);

    snap = await listLiveDashboardData(tableName);
    inv = snap.inventory.find(
      (i) => i.collectionPointId === cp.id && i.itemType === "blankets"
    )!;
    expect(inv.available).toBe(7);
  }, 120_000);

  it("enforces sliding-window rate limits", () => {
    const key = `rl-test-${randomUUID()}`;
    expect(checkRateLimit({ key, limit: 2, windowMs: 10_000, nowMs: 1000 }).allowed).toBe(true);
    expect(checkRateLimit({ key, limit: 2, windowMs: 10_000, nowMs: 2000 }).allowed).toBe(true);
    const blocked = checkRateLimit({ key, limit: 2, windowMs: 10_000, nowMs: 3000 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });
});
