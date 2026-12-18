import { expect, it } from "vitest";
import { coverageCsv } from "./coverage-export";
import { SAMPLE_REQUESTS, SAMPLE_SHELTERS } from "./sample-data";

it("exports the requested and outstanding amounts with safe spreadsheet cells", () => {
  const shelters = SAMPLE_SHELTERS.map((shelter, i) => i === 0 ? { ...shelter, name: '=HYPERLINK("bad")' } : shelter);
  const csv = coverageCsv(SAMPLE_REQUESTS, shelters);
  expect(csv).toContain("Unreserved need");
  expect(csv).toContain("\"'=HYPERLINK(\"\"bad\"\")\"");
  expect(csv).toContain("\r\n");
});
