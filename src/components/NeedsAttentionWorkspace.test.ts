import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { buildExceptionQueue } from "@/lib/exception-queue";
import {
  SAMPLE_CLAIMS,
  SAMPLE_INVENTORY,
  SAMPLE_NOW_ISO,
  SAMPLE_REQUESTS,
  SAMPLE_SHELTERS,
} from "@/lib/sample-data";
import { NeedsAttentionWorkspace } from "./NeedsAttentionWorkspace";

it("renders real stale/unconfirmed requests, changed-need conflicts, Request Details, and Recommended Action without mock IDs", () => {
  const modifiedRequests = SAMPLE_REQUESTS.map((req) =>
    req.id === "req-sample-riverbend-1"
      ? {
          ...req,
          pendingNeedChanges: {
            blankets: {
              itemType: "blankets" as const,
              proposedRequested: 3,
              committedQuantity: 6,
              hasPickedUpClaim: true,
              reason: "Coordinator review needed: proposed 3, but 6 committed.",
              requestedAt: SAMPLE_NOW_ISO,
              requestedBy: "Coordinator Demo",
            },
          },
        }
      : req,
  );

  const exceptionQueueItems = buildExceptionQueue(
    modifiedRequests,
    SAMPLE_SHELTERS,
    SAMPLE_CLAIMS,
  );

  const html = renderToStaticMarkup(
    createElement(NeedsAttentionWorkspace, {
      mode: "sample",
      requests: modifiedRequests,
      shelters: SAMPLE_SHELTERS,
      inventory: SAMPLE_INVENTORY,
      exceptionQueueItems,
      resolvedEvents: [],
      referenceNow: new Date(SAMPLE_NOW_ISO),
      submitting: false,
      focusRing: "",
      formatDateTime: (iso) => iso,
      handleReconfirm: vi.fn(),
      handleTransitionClaim: vi.fn(),
      handleProposeNeedChange: vi.fn(),
      handleWithdrawNeedChange: vi.fn(),
      onOpenAllocationPlan: vi.fn(),
    }),
  );

  expect(html).toContain("Needs attention");
  expect(html).toContain("Changed requests");
  expect(html).toContain("Unconfirmed");
  expect(html).toContain("Conflicts");
  expect(html).toContain("Resolved today");
  expect(html).toContain("Request Details");
  expect(html).toContain("Recommended Action");
  expect(html).toContain("Apply Update");
  expect(html).toContain("View Allocation Plan");
  expect(html).toContain("Cedar Street Warming Center (Sample)");
  expect(html).toContain("Riverbend Overnight Shelter (Sample)");
  expect(html).toContain("Stock conflict");
  expect(html).toContain("Pending confirmation");
  expect(html).not.toContain("#RQ-2087");
  expect(html).not.toContain("#RQ-2086");
});
