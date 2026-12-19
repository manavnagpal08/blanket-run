"use client";

import type {
  CollectionPoint,
  InventoryRecord,
  Shelter,
  ShelterRequest,
} from "@/lib/types";
import { InvariantAuditPanel } from "./InvariantAuditPanel";
import type { AwsHealthSnapshot } from "./AwsInspectorRail";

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
  activeCollectionPoints,
  activeInventory,
  activeShelters,
  activeRequests,
  s3ArchiveHistory,
  auditEvents,
  handleEscalateStale,
  fetchS3ArchiveHistory,
}: Props) {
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
            <p className="mt-1 font-mono text-xs font-bold text-emerald-700">
              {health?.dynamodb.status ?? "CHECKING"} (
              {health?.dynamodb.gsi1Status ?? "Not checked"})
            </p>
          </div>
          <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              Cognito + CSRF
            </p>
            <p className="mt-1 font-mono text-xs font-bold text-emerald-700">
              {health?.cognito.configured ? "Configured" : "Not checked"}
            </p>
          </div>
          <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              Private S3 Archive
            </p>
            <p className="mt-1 font-mono text-xs font-bold text-emerald-700">
              {health?.s3Archive?.configured
                ? "Configured; access not checked"
                : "Not configured"}
            </p>
          </div>
          <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              CloudWatch Metrics
            </p>
            <p className="mt-1 font-mono text-xs font-bold text-stone-900">
              {health?.cloudwatch?.namespace ?? "BlanketRun/Operations"}
            </p>
          </div>
        </div>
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
