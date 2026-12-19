import { expect, it } from "vitest";
import { parseRequestQuantities } from "./request-form";

it("requires at least one valid whole-number quantity", () => {
  expect(parseRequestQuantities("4", "0")).toEqual([
    { itemType: "blankets", requested: 4 },
  ]);
  expect(parseRequestQuantities("0", "0")).toBeNull();
  expect(parseRequestQuantities("", "2")).toBeNull();
  expect(parseRequestQuantities("-1", "2")).toBeNull();
  expect(parseRequestQuantities("1.5", "2")).toBeNull();
  expect(parseRequestQuantities("100001", "0")).toBeNull();
});
