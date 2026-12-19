import { expect, it } from "vitest";
import { buildShiftPlan } from "./shift-plan";
import { SAMPLE_COLLECTION_POINTS, SAMPLE_INVENTORY, SAMPLE_REQUESTS, SAMPLE_SHELTERS, SAMPLE_NOW_ISO } from "./sample-data";

it("allocates shared stock once in priority order and keeps scenarios hypothetical", () => {
  const point = SAMPLE_COLLECTION_POINTS[0];
  const stock = { ...SAMPLE_INVENTORY[0], collectionPointId: point.id, itemType: "blankets" as const, available: 5 };
  const line = { itemType: "blankets" as const, requested: 4, reserved: 0, fulfilled: 0 };
  const normal = { ...SAMPLE_REQUESTS[0], id: "normal", priority: "normal" as const, items: [line] };
  const urgent = { ...SAMPLE_REQUESTS[1], id: "urgent", priority: "urgent" as const, items: [line] };
  const input = { points: [point], inventory: [stock], requests: [normal, urgent], shelters: SAMPLE_SHELTERS, now: new Date(SAMPLE_NOW_ISO) };
  const plan = buildShiftPlan(input);
  expect(plan.requests.map((request) => request.requestId)).toEqual(["urgent", "normal"]);
  expect(plan.requests.map((request) => request.assignments[0]?.quantity)).toEqual([4, 1]);
  expect(plan.totals).toEqual({ outstanding: 8, planned: 5, shortage: 3 });
  const scenario = buildShiftPlan({ ...input, scenario: { pointId: point.id, itemType: "blankets", quantity: 10 } });
  expect(scenario.totals).toEqual({ outstanding: 8, planned: 8, shortage: 0 });
  expect(stock.available).toBe(5);
  expect(buildShiftPlan(input).totals).toEqual(plan.totals);
});

it("does not plan reserved or fulfilled demand and rejects invalid scenarios", () => {
  const point = SAMPLE_COLLECTION_POINTS[0];
  const request = { ...SAMPLE_REQUESTS[0], items: [{ itemType: "blankets" as const, requested: 8, reserved: 3, fulfilled: 2 }] };
  const input = { points: [point], inventory: [], requests: [request], shelters: SAMPLE_SHELTERS, now: new Date(SAMPLE_NOW_ISO) };
  expect(buildShiftPlan(input).totals).toEqual({ outstanding: 3, planned: 0, shortage: 3 });
  expect(() => buildShiftPlan({ ...input, scenario: { pointId: point.id, itemType: "blankets", quantity: -1 } })).toThrow();
});
