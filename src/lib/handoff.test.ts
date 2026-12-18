import { expect, it } from "vitest";
import { buildHandoff } from "./handoff";

it("creates an aggregate, timestamped shift handoff", () => {
  const text = buildHandoff({ syncedAt: new Date("2026-12-18T10:00:00Z"), blankets: 5, jackets: 2, outstanding: 8, reserved: 3, fulfilled: 4, writtenOff: 1, unresolved: 1 });
  expect(text).toContain("2026-12-18T10:00:00.000Z");
  expect(text).toContain("Available: 5 blankets, 2 jackets");
  expect(text).toContain("Unresolved need changes: 1");
  expect(text).toContain("Self-reported delivered: 4");
  expect(text).toContain("Written off: 1");
});
