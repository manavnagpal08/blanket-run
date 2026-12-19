import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  SAMPLE_CLAIMS,
  SAMPLE_COLLECTION_POINTS,
  SAMPLE_INVENTORY,
  SAMPLE_NOW_ISO,
  SAMPLE_REQUESTS,
  SAMPLE_SHELTERS,
} from "@/lib/sample-data";
import { DeliveriesWorkspace } from "./DeliveriesWorkspace";

it("renders real claim data, tabs, Active Delivery timeline, Quick Actions, and Pending Pickups without mock names", () => {
  const html = renderToStaticMarkup(
    createElement(DeliveriesWorkspace, {
      mode: "sample",
      claims: SAMPLE_CLAIMS,
      points: SAMPLE_COLLECTION_POINTS,
      shelters: SAMPLE_SHELTERS,
      requests: SAMPLE_REQUESTS,
      inventory: SAMPLE_INVENTORY,
      referenceNow: new Date(SAMPLE_NOW_ISO),
      viewerRole: "coordinator",
      submitting: false,
      focusRing: "",
      ackLabelByClaim: {},
      setAckLabelByClaim: vi.fn(),
      handleTransitionClaim: vi.fn(),
      handleClaimCoverage: vi.fn(),
    }),
  );

  expect(html).toContain("Deliveries");
  expect(html).toContain("Record Delivery");
  expect(html).toContain("Active deliveries");
  expect(html).toContain("Scheduled");
  expect(html).toContain("Completed");
  expect(html).toContain("Cancelled");
  expect(html).toContain("All Deliveries");
  expect(html).toContain("Active Delivery");
  expect(html).toContain("Pickup Confirmed");
  expect(html).toContain("En Route");
  expect(html).toContain("Quick Actions");
  expect(html).toContain("Claim Pickup");
  expect(html).toContain("Reassign");
  expect(html).toContain("Pending Pickups");
  expect(html).toContain("Riverbend Overnight Shelter (Sample)");
  expect(html).toContain("Volunteer A (Sample)");
  expect(html).not.toContain("#DR-1042");
  expect(html).not.toContain("Manav N.");
});
