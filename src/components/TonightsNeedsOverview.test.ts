import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { rankTonightsCoverage, summarizeDemand } from "@/lib/coverage";
import {
  SAMPLE_COLLECTION_POINTS,
  SAMPLE_INVENTORY,
  SAMPLE_NOW_ISO,
  SAMPLE_REQUESTS,
  SAMPLE_SHELTERS,
} from "@/lib/sample-data";
import { TonightsNeedsOverview } from "./TonightsNeedsOverview";

it("renders real sample totals across banner, summary cards, shared-stock plan, and right rail without hardcoded distances", () => {
  const now = new Date(SAMPLE_NOW_ISO);
  const rankedItems = rankTonightsCoverage({
    requests: SAMPLE_REQUESTS,
    shelters: SAMPLE_SHELTERS,
    collectionPoints: SAMPLE_COLLECTION_POINTS,
    inventory: SAMPLE_INVENTORY,
    now,
  });
  const demandSummary = summarizeDemand(SAMPLE_REQUESTS);
  const stockSummary = SAMPLE_INVENTORY.reduce(
    (acc, inv) => {
      acc[inv.itemType].available += inv.available;
      acc[inv.itemType].reserved += inv.reserved;
      acc[inv.itemType].delivered += inv.delivered;
      acc[inv.itemType].writtenOff += inv.writtenOff ?? 0;
      return acc;
    },
    {
      blankets: { available: 0, reserved: 0, delivered: 0, writtenOff: 0 },
      jackets: { available: 0, reserved: 0, delivered: 0, writtenOff: 0 },
    },
  );

  const html = renderToStaticMarkup(
    createElement(TonightsNeedsOverview, {
      mode: "sample",
      authUser: null,
      lastSyncedAt: null,
      snapshotRecent: false,
      referenceTimeLabel: "Dec 19, 4:30 AM GMT+5:30",
      points: SAMPLE_COLLECTION_POINTS,
      inventory: SAMPLE_INVENTORY,
      requests: SAMPLE_REQUESTS,
      shelters: SAMPLE_SHELTERS,
      now,
      rankedItems,
      stockSummary,
      demandSummary,
      focusRing: "",
      onOpenCollectionPoints: vi.fn(),
    }),
  );

  expect(html).toContain("Tonight’s needs");
  expect(html).toContain("Allocation ready");
  expect(html).toContain("42 blankets · 11 jackets");
  expect(html).toContain("56 items");
  expect(html).toContain("6 items");
  expect(html).toContain("2 items");
  expect(html).toContain("Tonight’s shared-stock plan");
  expect(html).toContain("Allocation at a Glance");
  expect(html).toContain("Collection Points");
  expect(html).not.toContain("Nearest Collection Points");
  expect(html).toContain("30 blankets · 5 jackets available");
  expect(html).toContain("12 blankets · 6 jackets available");
  expect(html).toContain("Try an incoming donation");
  expect(html).toContain("Add Donation");
  expect(html).not.toContain("2.4 km");
  expect(html).not.toContain("3.1 km");
});
