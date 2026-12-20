import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sim = vi.hoisted(() => ({
  items: new Map<string, Record<string, unknown>>(),
  cwShouldFail: false,
}));

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function getKey(key: { PK: string; SK: string }) {
  return `${key.PK}|${key.SK}`;
}

function applyUpdate(item: Record<string, unknown>, expr: string, vals: Record<string, unknown>, names: Record<string, string>) {
  const resolveName = (raw: string) => names[raw] ?? raw;
  const setMatch = expr.match(/SET\s+(.*?)(?=\s+ADD\s+|$)/);
  if (setMatch) {
    for (const part of setMatch[1]!.split(",").map((s) => s.trim())) {
      const m = part.match(/^([#\w]+)\s*=\s*(.+)$/);
      if (!m) continue;
      const field = resolveName(m[1]!);
      const rhs = m[2]!.trim();
      const plus = rhs.match(/^([#\w]+)\s*\+\s*(:\w+)$/);
      const minus = rhs.match(/^([#\w]+)\s*-\s*(:\w+)$/);
      const listAppend = rhs.match(/^list_append\(if_not_exists\(([#\w]+),\s*(:\w+)\),\s*(:\w+)\)$/);
      const listAppendDirect = rhs.match(/^list_append\(([#\w]+),\s*(:\w+)\)$/);
      if (plus) {
        item[field] = Number(item[resolveName(plus[1]!)] ?? 0) + Number(vals[plus[2]!] ?? 0);
      } else if (minus) {
        item[field] = Number(item[resolveName(minus[1]!)] ?? 0) - Number(vals[minus[2]!] ?? 0);
      } else if (listAppend) {
        const base = Array.isArray(item[resolveName(listAppend[1]!)]) ? (item[resolveName(listAppend[1]!)] as unknown[]) : (clone(vals[listAppend[2]!]) as unknown[]);
        item[field] = [...base, ...(clone(vals[listAppend[3]!]) as unknown[])];
      } else if (listAppendDirect) {
        const base = Array.isArray(item[resolveName(listAppendDirect[1]!)]) ? (item[resolveName(listAppendDirect[1]!)] as unknown[]) : [];
        item[field] = [...base, ...(clone(vals[listAppendDirect[2]!]) as unknown[])];
      } else if (rhs in vals) {
        item[field] = clone(vals[rhs]);
      }
    }
  }
  const addMatch = expr.match(/ADD\s+([#\w]+)\s+(:\w+)/);
  if (addMatch) {
    const field = resolveName(addMatch[1]!);
    item[field] = Number(item[field] ?? 0) + Number(vals[addMatch[2]!] ?? 0);
  }
}

vi.mock("@/lib/db/client", () => ({
  getTableName: () => "auth-table",
  getAwsRegion: () => "us-east-1",
  getDynamoDocClient: () => ({
    send: async (cmd: { constructor?: { name?: string }; input?: Record<string, unknown> }) => {
      const name = cmd.constructor?.name;
      const input = cmd.input ?? {};
      if (name === "GetCommand") {
        const item = sim.items.get(getKey(input.Key as { PK: string; SK: string }));
        return { Item: item ? clone(item) : undefined };
      }
      if (name === "TransactWriteCommand") {
        const txItems = (input.TransactItems ?? []) as Array<Record<string, Record<string, unknown>>>;
        const snapshot = new Map<string, Record<string, unknown>>();
        for (const [k, v] of sim.items.entries()) snapshot.set(k, clone(v));
        for (const entry of txItems) {
          if (entry.Put) {
            const item = clone(entry.Put.Item as Record<string, unknown>);
            const mapKey = getKey({ PK: item.PK as string, SK: item.SK as string });
            if (String(entry.Put.ConditionExpression ?? "").includes("attribute_not_exists(PK)") && sim.items.has(mapKey)) {
              sim.items = snapshot;
              throw Object.assign(new Error("exists"), {
                name: "TransactionCanceledException",
                CancellationReasons: [{ Code: "ConditionalCheckFailed" }],
              });
            }
            sim.items.set(mapKey, item);
          } else if (entry.Update) {
            const key = entry.Update.Key as { PK: string; SK: string };
            const mapKey = getKey(key);
            const item = sim.items.get(mapKey);
            if (!item) {
              sim.items = snapshot;
              throw Object.assign(new Error("missing"), { name: "TransactionCanceledException" });
            }
            applyUpdate(
              item,
              String(entry.Update.UpdateExpression ?? ""),
              (entry.Update.ExpressionAttributeValues ?? {}) as Record<string, unknown>,
              (entry.Update.ExpressionAttributeNames ?? {}) as Record<string, string>
            );
          }
        }
        return {};
      }
      return {};
    },
  }),
}));

vi.mock("@aws-sdk/client-cloudwatch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-cloudwatch")>();
  return {
    ...actual,
    CloudWatchClient: class {
      send = async () => {
        if (sim.cwShouldFail) {
          throw Object.assign(new Error("secret-arn-error"), { name: "ThrottlingException" });
        }
        return {};
      };
    },
  };
});

import { handleApiError } from "@/lib/api-helpers";
import {
  RECOMMENDED_CLOUDWATCH_ALARMS,
  emitOperationalMetric,
} from "@/lib/aws/telemetry";
import { recordPartialReceipt } from "@/lib/db/partial-receipts";
import { reconcileClaim } from "@/lib/db/reconcile";
import {
  extractTransactionCancellationCodes,
  logEvent,
  resolveCorrelationId,
} from "./logger";

describe("observability and operational recovery", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    sim.items.clear();
    sim.cwShouldFail = false;
    process.env.REQUIRE_ORGANIZATION_MEMBERSHIP = "true";
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
  });

  it("propagates safe correlation IDs and replaces invalid or newline-injected headers", () => {
    const valid = new Request("http://localhost/api/claims", {
      headers: { "x-correlation-id": "corr_abc-12345" },
    });
    expect(resolveCorrelationId(valid)).toBe("corr_abc-12345");

    const bad = new Request("http://localhost/api/claims", {
      headers: { "x-request-id": "bad header value!!" },
    });
    const generated = resolveCorrelationId(bad);
    expect(generated).toMatch(/^[a-f0-9-]{36}$/);

    const injected = {
      headers: { get: (name: string) => (name === "x-correlation-id" ? "bad\ninjected" : null) },
    } as unknown as Request;
    const safeFromInjected = resolveCorrelationId(injected);
    expect(safeFromInjected).not.toContain("\n");
    expect(safeFromInjected).toMatch(/^[a-f0-9-]{36}$/);
  });

  it("emits structured JSON logs with PII and secrets redacted", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logEvent("info", "claim.reserved", {
      correlationId: "corr-12345678",
      orgId: "org-north",
      password: "super-secret-password",
      accessToken: "eyJhbGciOi...",
      email: "vol@example.org",
      volunteerLabel: "Alice",
      discrepancy: "Damaged box near alley",
      idempotencyKey: "idem-secret-123",
      unitCount: 4,
    });

    expect(spy).toHaveBeenCalledTimes(1);
    const raw = spy.mock.calls[0]![0] as string;
    expect(raw).not.toContain("super-secret-password");
    expect(raw).not.toContain("eyJhbGciOi");
    expect(raw).not.toContain("vol@example.org");
    expect(raw).not.toContain("Alice");
    expect(raw).not.toContain("Damaged box");
    expect(raw).not.toContain("idem-secret-123");

    const parsed = JSON.parse(raw);
    expect(parsed.level).toBe("info");
    expect(parsed.service).toBe("blanket-run");
    expect(parsed.event).toBe("claim.reserved");
    expect(parsed.correlationId).toBe("corr-12345678");
    expect(parsed.orgId).toBe("org-north");
    expect(parsed.unitCount).toBe(4);
    expect(parsed.password).toBe("[REDACTED]");
    expect(parsed.accessToken).toBe("[REDACTED]");
    expect(parsed.email).toBe("[REDACTED]");
  });

  it("never breaks primary workflows when logging or CloudWatch metric emission fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("logger exploded");
    });
    expect(() => logEvent("error", "transaction.failed", { orgId: "org-north" })).not.toThrow();

    // Even with VITEST cleared and CloudWatch throttling, emitOperationalMetric resolves cleanly
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    delete process.env.VITEST;
    process.env.ENABLE_CLOUDWATCH_METRICS = "true";
    sim.cwShouldFail = true;

    await expect(
      emitOperationalMetric({
        metricName: "TransactionFailed",
        value: 1,
        orgId: "org-north",
        correlationId: "corr-99999999",
      })
    ).resolves.toBeUndefined();

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const raw = warnSpy.mock.calls[0]![0] as string;
    expect(raw).not.toContain("secret-arn-error");
    expect(JSON.parse(raw)).toMatchObject({
      event: "cloudwatch.metric_emit_skipped",
      metricName: "TransactionFailed",
      errorName: "ThrottlingException",
      correlationId: "corr-99999999",
    });
  });

  it("logs safe structured API errors without leaking raw internal messages and returns X-Correlation-Id", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = handleApiError(new Error("aws secret token leak xyz"), {
      correlationId: "corr-api-err-1",
      orgId: "org-north",
      route: "POST /api/claims",
    });
    expect(res.status).toBe(500);
    expect(res.headers.get("X-Correlation-Id")).toBe("corr-api-err-1");
    const logged = errSpy.mock.calls[0]![0] as string;
    expect(logged).not.toContain("aws secret token leak xyz");
    expect(JSON.parse(logged)).toMatchObject({
      event: "api.error",
      status: 500,
      orgId: "org-north",
      correlationId: "corr-api-err-1",
      route: "POST /api/claims",
    });

    expect(
      extractTransactionCancellationCodes({
        CancellationReasons: [{ Code: "None" }, { Code: "ConditionalCheckFailed" }, { Code: "TransactionConflict" }],
      })
    ).toEqual(["ConditionalCheckFailed", "TransactionConflict"]);
    expect(RECOMMENDED_CLOUDWATCH_ALARMS.length).toBeGreaterThanOrEqual(3);
  });

  it("recovers cleanly and preserves invariants across interrupted partial receipt and reconciliation", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const table = "tenant-north";

    sim.items.set("COLLECTION_POINT#cp-1|METADATA", { PK: "COLLECTION_POINT#cp-1", SK: "METADATA", orgId: "org-north" });
    sim.items.set("COLLECTION_POINT#cp-1|INVENTORY#blankets", {
      PK: "COLLECTION_POINT#cp-1",
      SK: "INVENTORY#blankets",
      orgId: "org-north",
      totalReceived: 10,
      available: 0,
      reserved: 10,
      delivered: 0,
      writtenOff: 0,
    });
    sim.items.set("REQUEST#req-1|METADATA", { PK: "REQUEST#req-1", SK: "METADATA", orgId: "org-north" });
    sim.items.set("REQUEST#req-1|ITEM#blankets", {
      PK: "REQUEST#req-1",
      SK: "ITEM#blankets",
      orgId: "org-north",
      requested: 10,
      reserved: 10,
      fulfilled: 0,
      outstanding: 0,
    });
    sim.items.set("CLAIM#c-1|METADATA", {
      PK: "CLAIM#c-1",
      SK: "METADATA",
      orgId: "org-north",
      collectionPointId: "cp-1",
      requestId: "req-1",
      status: "PICKED_UP",
      lines: [{ itemType: "blankets", quantity: 10 }],
      statusHistory: [{ status: "CLAIMED" }, { status: "PICKED_UP" }],
    });

    // Step 1: Partial delivery of 3 blankets commits
    const first = await recordPartialReceipt(
      { claimId: "c-1", operationId: "rcpt-op-1001", actor: "coord-1", orgId: "org-north", lines: [{ itemType: "blankets", quantity: 3 }] },
      table
    );
    expect(first).toEqual({ replay: false, complete: false, remaining: { blankets: 7 } });

    // Step 2: Client retries same receipt operation after simulated network interruption
    const replay = await recordPartialReceipt(
      { claimId: "c-1", operationId: "rcpt-op-1001", actor: "coord-1", orgId: "org-north", lines: [{ itemType: "blankets", quantity: 3 }] },
      table
    );
    expect(replay).toEqual({ replay: true, complete: false, remaining: { blankets: 7 } });

    // Step 3: Remaining 7 blankets reconciled (5 returned to stock, 2 lost)
    const rec = await reconcileClaim(
      { claimId: "c-1", operationId: "rec-op-2002", actor: "coord-1", orgId: "org-north", lines: [{ itemType: "blankets", returned: 5, lost: 2 }] },
      table
    );
    expect(rec).toEqual({ replay: false });

    // Step 4: Client retries reconciliation after simulated timeout -> exact replay, no double restore
    const recReplay = await reconcileClaim(
      { claimId: "c-1", operationId: "rec-op-2002", actor: "coord-1", orgId: "org-north", lines: [{ itemType: "blankets", returned: 5, lost: 2 }] },
      table
    );
    expect(recReplay).toEqual({ replay: true });

    // Step 5: Verify strict conservation invariants
    const inv = sim.items.get("COLLECTION_POINT#cp-1|INVENTORY#blankets")!;
    expect(inv.available).toBe(5);
    expect(inv.reserved).toBe(0);
    expect(inv.delivered).toBe(3);
    expect(inv.writtenOff).toBe(2);
    expect(Number(inv.available) + Number(inv.reserved) + Number(inv.delivered) + Number(inv.writtenOff)).toBe(inv.totalReceived);

    const reqLine = sim.items.get("REQUEST#req-1|ITEM#blankets")!;
    expect(reqLine.reserved).toBe(0);
    expect(reqLine.fulfilled).toBe(3);
    expect(reqLine.outstanding).toBe(7);
    expect(Number(reqLine.reserved) + Number(reqLine.fulfilled) + Number(reqLine.outstanding)).toBe(reqLine.requested);

    const claim = sim.items.get("CLAIM#c-1|METADATA")!;
    expect(claim.status).toBe("RECONCILED");
  });
});
