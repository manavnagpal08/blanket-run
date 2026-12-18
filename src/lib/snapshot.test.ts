import { expect, it } from "vitest";
import { isSnapshotRecent } from "./snapshot";

it("requires a valid snapshot less than five minutes old", () => {
  expect(isSnapshotRecent(null, 600_000)).toBe(false);
  expect(isSnapshotRecent(new Date(300_001), 600_000)).toBe(true);
  expect(isSnapshotRecent(new Date(300_000), 600_000)).toBe(false);
  expect(isSnapshotRecent(new Date(700_000), 600_000)).toBe(false);
});
