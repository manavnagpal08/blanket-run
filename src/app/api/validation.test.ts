import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { POST as postClaim } from "@/app/api/claims/route";
import { POST as postInventory } from "@/app/api/inventory/route";
import { POST as postChangeNeed } from "@/app/api/requests/[id]/change-need/route";
import { POST as postRequest } from "@/app/api/requests/route";
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  createSessionToken,
} from "@/lib/auth/session";
import { resolveExistingIdempotentClaim } from "@/lib/db/repository";
import {
  createRequestSchema,
  proposeRequestChangeSchema,
} from "@/lib/validation";

vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return { ...actual, enforceRateLimit: vi.fn().mockResolvedValue(null) };
});

async function makeCoordinatorHeaders() {
  const token = await createSessionToken({
    userId: "test-coord-sub",
    email: "coordinator@demo.local",
    role: "coordinator",
    orgId: "org-north",
  });
  const csrf = "test-csrf-token-123456";
  return {
    "Content-Type": "application/json",
    Cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`,
    "X-CSRF-Token": csrf,
  };
}

describe("Phase 2, 3, 4 & Changed-Need API validation + idempotency retry", () => {
  it("rejects an otherwise valid stock update without coordinator identity (401)", async () => {
    const req = new Request("http://localhost/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collectionPointId: "cp-1",
        itemType: "blankets",
        quantityDelta: 1,
      }),
    });
    expect((await postInventory(req)).status).toBe(401);
  });

  it("rejects unsupported time zones before saving a request", () => {
    const request = {
      shelterId: "shelter-1",
      priority: "normal",
      neededBy: "2026-12-20T12:00:00Z",
      timezone: "Asia/Kolkata",
      items: [{ itemType: "blankets", requested: 2 }],
    };
    expect(createRequestSchema.safeParse(request).success).toBe(true);
    expect(
      createRequestSchema.safeParse({ ...request, timezone: "Not/AZone" })
        .success
    ).toBe(false);
  });

  it("rejects ambiguous or impossible deadlines and duplicate request item types", () => {
    const valid = {
      shelterId: "shelter-1",
      priority: "normal",
      neededBy: "2026-12-20T12:00:00+05:30",
      timezone: "Asia/Kolkata",
      items: [{ itemType: "blankets", requested: 2 }],
    };
    expect(createRequestSchema.safeParse(valid).success).toBe(true);
    for (const neededBy of ["12", "2026-12-20", "2026-02-30T12:00:00Z", "2026-12-20T12:00:00"]) {
      expect(createRequestSchema.safeParse({ ...valid, neededBy }).success).toBe(false);
    }
    expect(createRequestSchema.safeParse({
      ...valid,
      items: [...valid.items, { itemType: "blankets", requested: 3 }],
    }).success).toBe(false);
  });

  it("permits 0 and rejects negative, fractional, and invalid itemType on change-need", async () => {
    expect(
      proposeRequestChangeSchema.safeParse({
        itemType: "blankets",
        proposedRequested: 0,
      }).success
    ).toBe(true);

    const headers = await makeCoordinatorHeaders();
    for (const badPayload of [
      { itemType: "blankets", proposedRequested: -1 },
      { itemType: "blankets", proposedRequested: 2.5 },
      { itemType: "coats", proposedRequested: 5 },
    ]) {
      const req = new Request(
        "http://localhost/api/requests/req-1/change-need",
        {
          method: "POST",
          headers,
          body: JSON.stringify(badPayload),
        }
      );
      const res = await postChangeNeed(req, {
        params: Promise.resolve({ id: "req-1" }),
      });
      expect(res.status).toBe(400);
    }
  });

  it("retries idempotency lookup with bounded backoff when a competing transaction is still committing", async () => {
    const payloadHash = createHash("sha256")
      .update(
        JSON.stringify({
          collectionPointId: "cp-1",
          shelterId: "sh-1",
          requestId: "req-1",
          lines: [{ itemType: "blankets", quantity: 5 }],
        })
      )
      .digest("hex");

    let calls = 0;
    const mockDoc = {
      send: vi.fn(async () => {
        calls += 1;
        if (calls <= 3) {
          return { Item: undefined };
        }
        if (calls === 4) {
          return { Item: { payloadHash, claimId: "claim-123" } };
        }
        return {
          Item: {
            id: "claim-123",
            collectionPointId: "cp-1",
            shelterId: "sh-1",
            requestId: "req-1",
            volunteerLabel: "Vol",
            status: "CLAIMED",
            lines: [{ itemType: "blankets", quantity: 5 }],
            idempotencyKey: "idem-key-123",
            statusHistory: [],
            createdAt: "2026-12-18T12:00:00Z",
            updatedAt: "2026-12-18T12:00:00Z",
          },
        };
      }),
    };

    const sleepCalls: number[] = [];
    const result = await resolveExistingIdempotentClaim(
      mockDoc,
      "blanket-run",
      "idem-key-123",
      payloadHash,
      [10, 20, 40, 80],
      async (ms) => {
        sleepCalls.push(ms);
      }
    );

    expect(result?.idempotentReplay).toBe(true);
    expect(result?.claim.id).toBe("claim-123");
    expect(sleepCalls).toEqual([10, 20, 40]);

    const alwaysMissing = { send: vi.fn(async () => ({ Item: undefined })) };
    const missingSleep: number[] = [];
    const none = await resolveExistingIdempotentClaim(
      alwaysMissing,
      "blanket-run",
      "idem-missing",
      payloadHash,
      [5, 10],
      async (ms) => {
        missingSleep.push(ms);
      }
    );
    expect(none).toBeNull();
    expect(missingSleep).toEqual([5, 10]);
  });

  it("rejects duplicate item types and invalid quantities on POST /api/claims with 400", async () => {
    const headers = await makeCoordinatorHeaders();
    const dupReq = new Request("http://localhost/api/claims", {
      method: "POST",
      headers,
      body: JSON.stringify({
        collectionPointId: "cp-1",
        shelterId: "sh-1",
        requestId: "req-1",
        idempotencyKey: "idem-12345678",
        lines: [
          { itemType: "blankets", quantity: 5 },
          { itemType: "blankets", quantity: 3 },
        ],
      }),
    });
    expect((await postClaim(dupReq)).status).toBe(400);

    const zeroReq = new Request("http://localhost/api/claims", {
      method: "POST",
      headers,
      body: JSON.stringify({
        collectionPointId: "cp-1",
        shelterId: "sh-1",
        requestId: "req-1",
        idempotencyKey: "idem-12345678",
        lines: [{ itemType: "blankets", quantity: 0 }],
      }),
    });
    expect((await postClaim(zeroReq)).status).toBe(400);
  });

  it("rejects invalid inventory quantities (zero, negative, fractional) with 400", async () => {
    const headers = await makeCoordinatorHeaders();
    for (const badQty of [0, -3, 2.5]) {
      const req = new Request("http://localhost/api/inventory", {
        method: "POST",
        headers,
        body: JSON.stringify({
          collectionPointId: "cp-any",
          itemType: "blankets",
          quantityDelta: badQty,
        }),
      });
      const res = await postInventory(req);
      expect(res.status).toBe(400);
    }
  });

  it("rejects invalid shelter request payloads with 400", async () => {
    const headers = await makeCoordinatorHeaders();
    const req = new Request("http://localhost/api/requests", {
      method: "POST",
      headers,
      body: JSON.stringify({
        shelterId: "sh-any",
        priority: "urgent",
        neededBy: "not-a-date",
        timezone: "America/New_York",
        items: [{ itemType: "blankets", requested: 0 }],
      }),
    });
    const res = await postRequest(req);
    expect(res.status).toBe(400);
  });
});
