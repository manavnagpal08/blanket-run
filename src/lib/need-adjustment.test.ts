import { expect, it } from "vitest";
import { needAdjustmentValue } from "./need-adjustment";
import { SAMPLE_REQUESTS } from "./sample-data";

it("defaults to the selected item's current need and preserves an edited draft", () => {
  const request = SAMPLE_REQUESTS.find((item) => item.items.length > 1)!;
  const line = request.items[1];
  expect(needAdjustmentValue(undefined, request, line.itemType)).toBe(
    String(line.requested),
  );
  expect(needAdjustmentValue("0", request, line.itemType)).toBe("0");
  expect(needAdjustmentValue("", request, line.itemType)).toBe("");
});
