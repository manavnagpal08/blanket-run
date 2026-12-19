import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AuditView } from "./AuditView";

it("does not claim a configured archive's access settings have been verified", () => {
  const html = renderToStaticMarkup(
    createElement(AuditView, {
      mode: "live",
      viewerRole: "coordinator",
      submitting: false,
      focusRing: "",
      health: {
        ok: true,
        region: "test",
        dynamodb: {
          tableName: "test",
          status: "ACTIVE",
          billingMode: "PAY_PER_REQUEST",
          gsi1Status: "NONE",
          error: null,
        },
        cognito: { configured: true, userPoolId: null },
        s3Archive: {
          configured: true,
          bucket: "example",
          privateAccessBlocked: null,
        },
        invariants: {
          checked: true,
          inventoryRecords: 0,
          requestLines: 0,
          violations: [],
        },
        checkedAt: "2026-01-01",
      },
      activeCollectionPoints: [],
      activeInventory: [],
      activeShelters: [],
      activeRequests: [],
      s3ArchiveHistory: [],
      auditEvents: [],
      handleEscalateStale: vi.fn(),
      fetchS3ArchiveHistory: vi.fn(),
    }),
  );
  expect(html).toContain("Configured; access not checked");
  expect(html).not.toContain("BlockPublicAccess ON");
});
