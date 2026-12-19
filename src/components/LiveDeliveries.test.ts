import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { SAMPLE_CLAIMS, SAMPLE_COLLECTION_POINTS, SAMPLE_REQUESTS, SAMPLE_SHELTERS } from "@/lib/sample-data";
import { LiveDeliveries } from "./LiveDeliveries";

it("only shows receipt and reconciliation forms to coordinators", () => {
  const base = { liveClaims: SAMPLE_CLAIMS, livePoints: SAMPLE_COLLECTION_POINTS, liveShelters: SAMPLE_SHELTERS, liveRequests: SAMPLE_REQUESTS, submitting: false, focusRing: "", ackLabelByClaim: {}, setAckLabelByClaim: vi.fn(), handleTransitionClaim: vi.fn(), handlePartialReceipt: vi.fn(), handleReconciliation: vi.fn() };
  const coordinator = renderToStaticMarkup(createElement(LiveDeliveries, { ...base, viewerRole: "coordinator" }));
  const volunteer = renderToStaticMarkup(createElement(LiveDeliveries, { ...base, viewerRole: "volunteer" }));
  expect(coordinator).toContain("Record items received");
  expect(coordinator).toContain("Account for items not received");
  expect(volunteer).not.toContain("Record items received");
  expect(volunteer).not.toContain("Account for items not received");
});
