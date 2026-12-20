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
  expect(html).toContain("Configured · Health not checked");
  expect(html).not.toContain("BlockPublicAccess ON");

  const practiceHtml = renderToStaticMarkup(
    createElement(AuditView, {
      mode: "sample",
      viewerRole: null,
      submitting: false,
      focusRing: "",
      health: null,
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
  expect(practiceHtml).toContain("Status unknown");
  expect(practiceHtml).not.toContain("Not configured");
  expect(practiceHtml).toContain("Practice Mode does not run live AWS checks");

  const verifiedHtml = renderToStaticMarkup(
    createElement(AuditView, {
      mode: "live",
      viewerRole: "coordinator",
      submitting: false,
      focusRing: "",
      health: {
        ok: true,
        status: "healthy",
        region: "us-east-1",
        dynamodb: {
          tableName: "tenant-table",
          status: "ACTIVE",
          healthStatus: "healthy",
          billingMode: "PAY_PER_REQUEST",
          gsi1Status: "ACTIVE",
          error: null,
        },
        cognito: { configured: true, reachable: true, status: "healthy", userPoolId: null, error: null },
        s3Archive: {
          configured: true,
          reachable: true,
          status: "healthy",
          bucket: null,
          privateAccessBlocked: null,
          error: null,
        },
        cloudwatch: {
          configured: false,
          status: "not-configured",
          namespace: "BlanketRun/Operations",
          metricsLast3h: null,
          error: null,
        },
        invariants: {
          checked: true,
          inventoryRecords: 0,
          requestLines: 0,
          violations: [],
          error: null,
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
  expect(verifiedHtml).toContain("Configured · Healthy");
  expect(verifiedHtml).toContain("Reachable · Public access not verified");
  expect(verifiedHtml).toContain("Not configured");
  expect(verifiedHtml).not.toContain("BlockPublicAccess ON");
});
