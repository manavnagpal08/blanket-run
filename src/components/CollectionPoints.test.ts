import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  SAMPLE_CLAIMS,
  SAMPLE_COLLECTION_POINTS,
  SAMPLE_INVENTORY,
} from "@/lib/sample-data";
import { CollectionPoints } from "./CollectionPoints";

it("renders exact accounting totals, utilisation bars, Inventory Overview, Quick Actions, and dynamic Low Stock Alerts without fake distances", () => {
  const html = renderToStaticMarkup(
    createElement(CollectionPoints, {
      mode: "sample",
      points: SAMPLE_COLLECTION_POINTS,
      inventory: SAMPLE_INVENTORY,
      claims: SAMPLE_CLAIMS,
      auditEvents: [],
      canAdd: true,
      onAdd: vi.fn(),
    }),
  );

  expect(html).toContain("Collection Points");
  expect(html).toContain("Add Collection Point");
  expect(html).toContain("Total Points");
  expect(html).toContain("61 items");
  expect(html).toContain("53 items");
  expect(html).toContain("6 items");
  expect(html).toContain("2 items");
  expect(html).toContain("Stock utilisation");
  expect(html).toContain("Inventory Overview");
  expect(html).toContain("Quick Actions");
  expect(html).toContain("Update Stock");
  expect(html).toContain("Transfer Stock");
  expect(html).toContain("View History");
  expect(html).toContain("Low Stock Alerts");
  expect(html).toContain("Northside Community Hall (Sample)");
  expect(html).toContain("Oakwood Library Annex (Sample)");
  expect(html).toContain("5 available");
  expect(html).not.toContain("2.4 km from central zone");
  expect(html).not.toContain("3.1 km from central zone");
});
