import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { rankTonightsCoverage } from "@/lib/coverage";
import {
  SAMPLE_COLLECTION_POINTS,
  SAMPLE_INVENTORY,
  SAMPLE_NOW_ISO,
  SAMPLE_REQUESTS,
  SAMPLE_SHELTERS,
} from "@/lib/sample-data";
import { RankedRequests } from "./RankedRequests";

it("shows the current quantity as the initial need adjustment and hides it from volunteers", () => {
  const now = new Date(SAMPLE_NOW_ISO);
  const rankedItems = rankTonightsCoverage({
    requests: SAMPLE_REQUESTS,
    shelters: SAMPLE_SHELTERS,
    collectionPoints: SAMPLE_COLLECTION_POINTS,
    inventory: SAMPLE_INVENTORY,
    now,
  });
  const base = {
    rankedItems,
    mode: "live" as const,
    liveLoading: false,
    viewerSubject: "user",
    submitting: false,
    snapshotRecent: true,
    referenceNow: now,
    activeCollectionPoints: SAMPLE_COLLECTION_POINTS,
    activeInventory: SAMPLE_INVENTORY,
    focusRing: "",
    handleReconfirm: vi.fn(),
    handleClaimCoverage: vi.fn(),
    handleProposeNeedChange: vi.fn(),
  };
  const coordinator = renderToStaticMarkup(
    createElement(RankedRequests, { ...base, viewerRole: "coordinator" }),
  );
  const field = coordinator.match(
    /<input[^>]*aria-label="New requested quantity[^\"]*"[^>]*>/,
  )?.[0];
  expect(field).toContain(
    `value="${rankedItems[0].request.items[0].requested}"`,
  );
  const volunteer = renderToStaticMarkup(
    createElement(RankedRequests, { ...base, viewerRole: "volunteer" }),
  );
  expect(volunteer).not.toContain("New requested quantity for");
});
