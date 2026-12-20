"use client";

import {
  resolveCloudWatchDisplay,
  resolveCognitoDisplay,
  resolveDynamoDisplay,
  resolveGsi1Display,
  resolveInvariantsDisplay,
  resolveOverallHealthBadge,
  resolveS3Display,
  type AwsHealthSnapshotShape,
  type HealthDisplayTone,
} from "@/lib/aws/health-status";
import { DatabaseIcon, LockIcon, ShieldIcon } from "./Icons";

export interface OperationTraceEntry {
  id: string;
  at: string;
  method: "GET" | "POST" | "SIM";
  path: string;
  status: number;
  summary: string;
  durationMs: number;
}

export type AwsHealthSnapshot = AwsHealthSnapshotShape;

function darkToneText(tone: HealthDisplayTone): string {
  if (tone === "healthy") return "text-emerald-300";
  if (tone === "degraded") return "text-amber-300";
  if (tone === "unavailable") return "text-rose-300";
  if (tone === "unconfigured") return "text-amber-300";
  return "text-stone-300";
}

function darkBadgeClass(tone: HealthDisplayTone): string {
  if (tone === "healthy") return "bg-emerald-500/20 text-emerald-300";
  if (tone === "degraded") return "bg-amber-500/20 text-amber-300";
  if (tone === "unavailable") return "bg-rose-500/20 text-rose-300";
  if (tone === "unconfigured") return "bg-amber-500/20 text-amber-300";
  return "bg-stone-700/60 text-stone-300";
}

export function AwsInspectorRail({
  mode,
  authUser,
  health,
  healthLoading,
  healthError = null,
  traces,
  submitting,
  onRefreshHealth,
  onRunCompetingRace,
  onRunIdempotencyReplay,
  onTriggerSampleException,
  onResetSample,
  onSwitchToLive,
  onSeedLiveDemo,
  onArchiveToS3,
}: {
  mode: "live" | "sample";
  authUser: { email: string; role: string; orgId: string } | null;
  health: AwsHealthSnapshot | null;
  healthLoading: boolean;
  healthError?: string | null;
  traces: OperationTraceEntry[];
  submitting: boolean;
  onRefreshHealth: () => void;
  onRunCompetingRace: () => void;
  onRunIdempotencyReplay: () => void;
  onTriggerSampleException: () => void;
  onResetSample: () => void;
  onSwitchToLive: () => void;
  onSeedLiveDemo: () => void;
  onArchiveToS3: () => void;
}) {
  const badge = resolveOverallHealthBadge(health, healthLoading, healthError);
  const dynamo = resolveDynamoDisplay(health);
  const gsi1 = resolveGsi1Display(health);
  const cognito = resolveCognitoDisplay(health);
  const s3 = resolveS3Display(health);
  const cloudwatch = resolveCloudWatchDisplay(health);
  const invariants = resolveInvariantsDisplay(health);

  return (
    <aside aria-label="AWS Architecture and Live Trace" className="no-print space-y-4">
      {/* AWS Stack & Live Health Card */}
      <div className="rounded-2xl border border-stone-800/90 bg-stone-900 p-4 text-xs text-stone-100 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-white">
            <DatabaseIcon className="h-4 w-4 text-emerald-400" />
            <span>AWS Architecture &amp; Health</span>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${darkBadgeClass(badge.tone)}`}
          >
            {badge.label}
          </span>
        </div>

        <dl className="mt-3 space-y-2 border-t border-stone-800 pt-3 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">DynamoDB Table</dt>
            <dd className={`text-right font-mono ${darkToneText(dynamo.tone)}`}>
              <div>{dynamo.label}</div>
              {dynamo.detail && (
                <div className="text-[10px] text-stone-400">{dynamo.detail}</div>
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">GSI1 Index</dt>
            <dd className={`text-right font-mono ${darkToneText(gsi1.tone)}`}>
              <div>{gsi1.label}</div>
              {gsi1.detail && (
                <div className="text-[10px] text-stone-400">{gsi1.detail}</div>
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Identity</dt>
            <dd className={`text-right font-mono ${darkToneText(cognito.tone)}`}>
              <div className="flex items-center justify-end gap-1">
                <LockIcon className={`h-3 w-3 ${darkToneText(cognito.tone)}`} />
                <span>{cognito.label}</span>
              </div>
              {cognito.detail && (
                <div className="text-[10px] text-stone-400">{cognito.detail}</div>
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Private S3</dt>
            <dd className={`text-right font-mono ${darkToneText(s3.tone)}`}>
              <div>{s3.label}</div>
              {s3.detail && (
                <div className="text-[10px] text-stone-400">{s3.detail}</div>
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Telemetry</dt>
            <dd className={`text-right font-mono ${darkToneText(cloudwatch.tone)}`}>
              <div>{cloudwatch.label}</div>
              {cloudwatch.detail && (
                <div className="text-[10px] text-stone-400">{cloudwatch.detail}</div>
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Invariants</dt>
            <dd className={`text-right ${darkToneText(invariants.tone)}`}>
              <div className="flex items-center justify-end gap-1">
                <ShieldIcon className="h-3 w-3" />
                <span>{invariants.label}</span>
              </div>
              {invariants.detail && (
                <div className="text-[10px] text-stone-400">{invariants.detail}</div>
              )}
            </dd>
          </div>
        </dl>
        {!health && !healthLoading && (
          <p className="mt-2.5 text-[10px] text-stone-400">
            {healthError ??
              (mode === "sample"
                ? "Practice Mode does not run live AWS checks. Sign in with an authenticated coordinator session to verify live AWS status."
                : authUser?.role === "coordinator"
                  ? "Run live verification to check AWS connectivity and organisation invariants."
                  : "Authenticated coordinator session required for live AWS health verification.")}
          </p>
        )}

        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-stone-800 pt-3">
          <button
            type="button"
            disabled={healthLoading}
            onClick={onRefreshHealth}
            className="btn-tactile rounded-xl border border-stone-700 bg-stone-800 px-3 py-1.5 text-[11px] font-semibold text-stone-200 hover:bg-stone-700 disabled:opacity-50"
          >
            {healthLoading ? "Checking AWS..." : "Verify AWS Health & Invariants"}
          </button>

          {mode === "sample" && (
            <button
              type="button"
              onClick={onSwitchToLive}
              className="btn-tactile w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Sign In for Live AWS DynamoDB
            </button>
          )}
          {mode === "live" && authUser?.role === "coordinator" && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={onSeedLiveDemo}
                className="btn-tactile w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Seed Live AWS Demo Scenario
              </button>
              <p className="text-xs text-stone-600">
                Adds fictional records to your organization each time; it does not reset existing data. A failed run may leave some records behind.
              </p>
              <button
                type="button"
                disabled={submitting}
                onClick={onArchiveToS3}
                className="btn-tactile w-full rounded-xl border border-stone-700 bg-stone-800 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-stone-700 disabled:opacity-50"
              >
                Archive Shift Handoff to S3 (Presigned)
              </button>
            </>
          )}
          {mode === "live" && (
            <a
              href="/api/export/csv"
              download
              className="btn-tactile block w-full rounded-xl border border-stone-700 bg-stone-800/70 px-3 py-1.5 text-center text-[11px] font-semibold text-stone-200 hover:bg-stone-700"
            >
              Export Operations CSV
            </a>
          )}
        </div>
      </div>

      {/* Concurrency & Exception Lab */}
      <div className="rounded-2xl border border-stone-200/90 bg-white p-4 text-xs shadow-xs">
        <h3 className="font-bold text-stone-900">
          Concurrency &amp; Exception Lab
        </h3>
        <p className="mt-0.5 text-[11px] text-stone-500">
          {mode === "live" && authUser
            ? "Fires real simultaneous requests against AWS DynamoDB TransactWriteItems."
            : "Demonstrates competing-claim locks, idempotency, and mid-route need drops."}
        </p>

        <div className="mt-3 grid grid-cols-1 gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onRunCompetingRace}
            className="btn-tactile rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-left text-[11px] font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
          >
            1. Run 2x Competing Claim Race (201 vs 409)
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onRunIdempotencyReplay}
            className="btn-tactile rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-left text-[11px] font-semibold text-emerald-950 hover:bg-emerald-100 disabled:opacity-50"
          >
            2. Run Same-Key Idempotency Replay (201 + 200)
          </button>
          {mode === "sample" && (
            <>
              <button
                type="button"
                onClick={onTriggerSampleException}
                className="btn-tactile rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-left text-[11px] font-semibold text-rose-950 hover:bg-rose-100"
              >
                3. Trigger Mid-Route Need Drop (PICKED_UP)
              </button>
              <button
                type="button"
                onClick={onResetSample}
                className="btn-tactile rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
              >
                Reset Sample Sandbox
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live Transaction & API Trace */}
      <div className="rounded-2xl border border-stone-200/90 bg-white p-4 text-xs shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-stone-900">Transaction &amp; API Trace</h3>
          <span className="tabular-nums text-[11px] text-stone-400">
            {traces.length} events
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-stone-500">
          Real-time log of requests, conditional locks, and conflicts.
        </p>

        {traces.length === 0 ? (
          <p className="mt-3 rounded-xl bg-stone-50 p-3 text-[11px] text-stone-500">
            Click any lab button above or reserve stock to inspect live traces.
          </p>
        ) : (
          <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
            {traces.slice(0, 12).map((t) => (
              <li
                key={t.id}
                className="rounded-xl border border-stone-100 bg-stone-50/80 p-2.5 text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-stone-800">
                    {t.method} {t.path}
                  </span>
                  <span
                    className={`tabular-nums rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      t.status >= 200 && t.status < 300
                        ? "bg-emerald-100 text-emerald-800"
                        : t.status === 409
                          ? "bg-amber-100 text-amber-900"
                          : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {t.status} · {t.durationMs}ms
                  </span>
                </div>
                <p className="mt-1 text-stone-600">{t.summary}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
