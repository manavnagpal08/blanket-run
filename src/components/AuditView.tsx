"use client";

import type {
  CollectionPoint,
  InventoryRecord,
  Shelter,
  ShelterRequest,
} from "@/lib/types";
import {
  resolveCloudWatchDisplay,
  resolveCognitoDisplay,
  resolveDynamoDisplay,
  resolveGsi1Display,
  resolveS3Display,
  type HealthDisplayTone,
} from "@/lib/aws/health-status";
import { InvariantAuditPanel } from "./InvariantAuditPanel";
import type { AwsHealthSnapshot } from "./AwsInspectorRail";

function lightToneText(tone: HealthDisplayTone): string {
  if (tone === "healthy") return "text-emerald-700";
  if (tone === "degraded") return "text-amber-700";
  if (tone === "unavailable") return "text-rose-700";
  if (tone === "unconfigured") return "text-amber-700";
  return "text-stone-700";
}

interface AuditEventView {
  at: string;
  actor: string;
  action: string;
  detail?: string;
}
interface ArchivedHandoff {
  key: string;
  lastModified: string;
  sizeBytes: number;
  presignedUrl: string;
  expiresInSeconds: number;
}
interface Props {
  mode: "sample" | "live";
  viewerRole: "coordinator" | "volunteer" | null;
  submitting: boolean;
  focusRing: string;
  health: AwsHealthSnapshot | null;
  healthError?: string | null;
  activeCollectionPoints: CollectionPoint[];
  activeInventory: InventoryRecord[];
  activeShelters: Shelter[];
  activeRequests: ShelterRequest[];
  s3ArchiveHistory: ArchivedHandoff[];
  auditEvents: AuditEventView[];
  handleEscalateStale: () => Promise<void>;
  fetchS3ArchiveHistory: () => Promise<void>;
}

export function AuditView({
  mode,
  viewerRole,
  submitting,
  focusRing,
  health,
  healthError = null,
  activeCollectionPoints,
  activeInventory,
  activeShelters,
  activeRequests,
  s3ArchiveHistory,
  auditEvents,
  handleEscalateStale,
  fetchS3ArchiveHistory,
}: Props) {
  const dynamo = resolveDynamoDisplay(health);
  const gsi1 = resolveGsi1Display(health);
  const cognito = resolveCognitoDisplay(health);
  const s3 = resolveS3Display(health);
  const cloudwatch = resolveCloudWatchDisplay(health);

  return (
    <section aria-label="Audit and invariants" className="space-y-6">
      <div className="rounded-2xl border border-stone-200 bg-white p-5 text-xs shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-stone-900">
              Activity and system checks
            </h3>
            <p className="mt-0.5 text-stone-500">
              Review checks, export activity, and manage older requests.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mode === "live" && (
              <a
                href="/api/export/csv"
                download
                className={`btn-tactile rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-100 ${focusRing}`}
              >
                Export Operations CSV
              </a>
            )}
            {mode === "live" && viewerRole === "coordinator" && (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleEscalateStale()}
                  className={`btn-tactile rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 ${focusRing}`}
                >
                  Escalate Stale (&gt;18h) to Urgent
                </button>
                <button
                  type="button"
                  onClick={() => void fetchS3ArchiveHistory()}
                  className={`btn-tactile rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 ${focusRing}`}
                >
                  Refresh S3 Archive History
                </button>
              </>
            )}
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              DynamoDB + GSI1
            </p>
            <p className={`mt-1 font-mono text-xs font-bold ${lightToneText(dynamo.tone)}`}>
              {dynamo.label}
            </p>
            <p className="mt-0.5 text-[10px] text-stone-500">
              GSI1: {gsi1.label}
              {dynamo.detail ? ` · ${dynamo.detail}` : ""}
            </p>
          </div>
          <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              Cognito + CSRF
            </p>
            <p className={`mt-1 font-mono text-xs font-bold ${lightToneText(cognito.tone)}`}>
              {cognito.label}
            </p>
            {cognito.detail && (
              <p className="mt-0.5 text-[10px] text-stone-500">{cognito.detail}</p>
            )}
          </div>
          <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              Private S3 Archive
            </p>
            <p className={`mt-1 font-mono text-xs font-bold ${lightToneText(s3.tone)}`}>
              {s3.label}
            </p>
            {s3.detail && (
              <p className="mt-0.5 text-[10px] text-stone-500">{s3.detail}</p>
            )}
          </div>
          <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              CloudWatch Metrics
            </p>
            <p className={`mt-1 font-mono text-xs font-bold ${lightToneText(cloudwatch.tone)}`}>
              {cloudwatch.label}
            </p>
            {cloudwatch.detail && (
              <p className="mt-0.5 text-[10px] text-stone-500">{cloudwatch.detail}</p>
            )}
          </div>
        </div>
        {!health && (
          <p className="mt-3 text-[11px] text-stone-500">
            {healthError ??
              (mode === "sample"
                ? "Practice Mode does not run live AWS checks. Sign in with an authenticated coordinator session for live AWS verification."
                : "Authenticated coordinator session required for live AWS health verification.")}
          </p>
        )}
      </div>

      <InvariantAuditPanel
        collectionPoints={activeCollectionPoints}
        inventory={activeInventory}
        shelters={activeShelters}
        requests={activeRequests}
      />
      {mode === "live" &&
        viewerRole === "coordinator" &&
        s3ArchiveHistory.length > 0 && (
          <div className="rounded-2xl border border-stone-200 bg-white p-5 text-xs shadow-xs">
            <h3 className="text-sm font-bold text-stone-900">
              Private S3 Shift Handoff Archive History (
              {s3ArchiveHistory.length})
            </h3>
            <p className="mt-1 text-stone-500">
              AES-256 encrypted JSON snapshots scoped to your organization,
              accessible via short-lived 60s presigned URLs.
            </p>
            <div className="mt-3 divide-y divide-stone-100 rounded-xl border border-stone-200">
              {s3ArchiveHistory.map((item) => (
                <div
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[11px] font-semibold text-stone-800">
                      {item.key}
                    </p>
                    <p className="text-[11px] text-stone-500">
                      {new Date(item.lastModified).toLocaleString()} ·{" "}
                      {item.sizeBytes} bytes
                    </p>
                  </div>
                  <a
                    href={item.presignedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    Download (60s URL)
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}
      {mode === "live" && health?.cloudwatch?.metricsLast3h && (
        <div className="rounded-2xl border border-stone-200 bg-white p-5 text-xs shadow-xs">
          <h3 className="text-sm font-bold text-stone-900">
            Amazon CloudWatch Operations Telemetry (Last 3h ·{" "}
            {health.cloudwatch.namespace})
          </h3>
          <div className="tabular-nums mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {Object.entries(health.cloudwatch.metricsLast3h).map(
              ([metric, val]) => (
                <div
                  key={metric}
                  className="rounded-xl border border-stone-100 bg-stone-50 p-3"
                >
                  <p className="text-[10px] font-semibold text-stone-500">
                    {metric}
                  </p>
                  <p className="mt-1 text-lg font-bold text-stone-900">{val}</p>
                </div>
              ),
            )}
          </div>
        </div>
      )}
      {mode === "live" &&
        viewerRole === "coordinator" &&
        auditEvents.length > 0 && (
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-stone-900">
              Protected Audit History ({auditEvents.length})
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              Server-recorded actions derived from verified Cognito identities.
            </p>
            <div className="mt-3 divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white text-xs shadow-xs">
              {auditEvents.slice(0, 12).map((ev, idx) => (
                <div
                  key={`${ev.at}-${ev.action}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                >
                  <div>
                    <span className="font-semibold text-stone-900">
                      {ev.action}
                    </span>{" "}
                    <span className="text-stone-600">by {ev.actor}</span>
                    {ev.detail && (
                      <span className="text-stone-500"> · {ev.detail}</span>
                    )}
                  </div>
                  <span className="tabular-nums text-[11px] text-stone-400">
                    {new Date(ev.at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
    </section>
  );
}
