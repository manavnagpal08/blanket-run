import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getDynamoDocClient: () => ({ send: mocks.send }), getTableName: () => "test-table" }));
import { consumeLoginAttempt } from "./login-limiter";

describe("shared login attempt budget", () => {
  beforeEach(() => mocks.send.mockReset());
  it("uses a hashed, time-bucketed key and an atomic conditional limit", async () => {
    mocks.send.mockResolvedValue({});
    expect(await consumeLoginAttempt("Volunteer", 120_000)).toBe(true);
    const input = mocks.send.mock.calls[0][0].input;
    expect(input.Key.PK).toMatch(/^LOGIN_RATE#[a-f0-9]{64}#2$/);
    expect(input.ExpressionAttributeValues[":limit"]).toBe(5);
    expect(input.ConditionExpression).toContain("attempts < :limit");
  });
  it("returns false when the atomic limit is reached and fails closed on other errors", async () => {
    mocks.send.mockRejectedValueOnce(Object.assign(new Error(), { name: "ConditionalCheckFailedException" }));
    expect(await consumeLoginAttempt("volunteer", 120_000)).toBe(false);
    mocks.send.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(consumeLoginAttempt("volunteer", 120_000)).rejects.toThrow("database unavailable");
  });
});
