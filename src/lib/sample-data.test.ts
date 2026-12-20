import { expect, it } from "vitest";
import { SAMPLE_CLAIMS, SAMPLE_INVENTORY, SAMPLE_REQUESTS } from "./sample-data";

it("keeps fictional delivery history consistent with request and stock totals", () => {
  const request = SAMPLE_REQUESTS.find((item) => item.id === "req-sample-riverbend-1")!;
  const stock = SAMPLE_INVENTORY.find((item) => item.collectionPointId === "cp-sample-oakwood" && item.itemType === "blankets")!;
  const line = request.items.find((item) => item.itemType === "blankets")!;
  const claims = SAMPLE_CLAIMS.filter((claim) => claim.requestId === request.id);
  const quantity = (status: "PICKED_UP" | "DELIVERED") => claims
    .filter((claim) => claim.status === status)
    .flatMap((claim) => claim.lines)
    .filter((item) => item.itemType === "blankets")
    .reduce((sum, item) => sum + item.quantity, 0);
  expect(quantity("PICKED_UP")).toBe(line.reserved);
  expect(quantity("DELIVERED")).toBe(line.fulfilled);
  expect(stock.reserved).toBe(line.reserved);
  expect(stock.delivered).toBe(line.fulfilled);
  expect(claims.find((claim) => claim.status === "DELIVERED")?.receipt?.type).toBe("SELF_REPORTED_FULL");
});
