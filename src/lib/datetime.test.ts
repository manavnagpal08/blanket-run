import { expect, it } from "vitest";
import { toLocalDateTimeInput } from "./datetime";

it("preserves the intended instant when displayed in a local date-time input", () => {
  const instant = new Date("2026-12-18T12:30:00Z");
  expect(new Date(toLocalDateTimeInput(instant)).getTime()).toBe(instant.getTime());
});
