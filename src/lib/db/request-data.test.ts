import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("./client", () => ({ getDynamoDocClient: () => ({ send: mocks.send }) }));
import { loadClaimsForRequest, loadRequestItems } from "./request-data";

describe("request data pagination", () => {
  beforeEach(() => mocks.send.mockReset());
  it("queries item lines by partition and follows continuation keys", async () => {
    mocks.send.mockResolvedValueOnce({ Items: [{ itemType: "blankets" }], LastEvaluatedKey: { PK: "p", SK: "1" } }).mockResolvedValueOnce({ Items: [{ itemType: "jackets" }] });
    expect(await loadRequestItems("table", "r")).toEqual([{ itemType: "blankets" }, { itemType: "jackets" }]);
    expect(mocks.send.mock.calls[0][0].input.KeyConditionExpression).toContain("begins_with");
    expect(mocks.send.mock.calls[1][0].input.ExclusiveStartKey).toEqual({ PK: "p", SK: "1" });
  });
  it("does not miss claims after an empty filtered scan page", async () => {
    mocks.send.mockResolvedValueOnce({ Items: [], LastEvaluatedKey: { PK: "p", SK: "1" } }).mockResolvedValueOnce({ Items: [{ status: "PICKED_UP" }] });
    expect(await loadClaimsForRequest("table", "r")).toEqual([{ status: "PICKED_UP" }]);
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });
});
