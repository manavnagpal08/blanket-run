"use client";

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

export interface AwsHealthSnapshot {
  ok: boolean;
  region: string;
  dynamodb: {
    tableName: string;
    status: string;
    billingMode: string;
    gsi1Status: string;
    error: string | null;
  };
  cognito: {
    configured: boolean;
    userPoolId: string | null;
  };
  s3Archive?: {
    configured: boolean;
    bucket: string | null;
    privateAccessBlocked: boolean | null;
  };
  cloudwatch?: {
    namespace: string;
    metricsLast3h: Record<string, number> | null;
  };
  invariants: {
    checked: boolean;
    inventoryRecords: number;
    requestLines: number;
    violations: string[];
  };
  checkedAt: string;
}

export function AwsInspectorRail({
  mode,
  authUser,
  health,
  healthLoading,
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
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
              health?.dynamodb.status === "ACTIVE"
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-amber-500/20 text-amber-300"
            }`}
          >
            {health?.dynamodb.status ?? "CHECKING"}
          </span>
        </div>

        <dl className="mt-3 space-y-2 border-t border-stone-800 pt-3 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">DynamoDB Table</dt>
            <dd className="font-mono text-stone-200">
              {health?.dynamodb.tableName ?? "blanket-run"} ({health?.dynamodb.billingMode ?? "PAY_PER_REQUEST"})
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">GSI1 Index</dt>
            <dd className="font-mono text-emerald-300">
              {health?.dynamodb.gsi1Status ?? "Not checked"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Identity</dt>
            <dd className="flex items-center gap-1 font-mono text-stone-200">
              <LockIcon className="h-3 w-3 text-emerald-400" />
              {health?.cognito.userPoolId ?? "Cognito"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Private S3</dt>
            <dd className="font-mono text-emerald-300">
              {health?.s3Archive?.configured ? "Configured; public access not verified" : "Not configured"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Telemetry</dt>
            <dd className="font-mono text-stone-200">
              {health?.cloudwatch?.namespace ?? "CloudWatch"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Invariants</dt>
            <dd className="flex items-center gap-1 text-emerald-300">
              <ShieldIcon className="h-3 w-3" />
              {health?.invariants.checked
                ? health.invariants.violations.length === 0
                  ? `0 violations (${health.invariants.inventoryRecords} inv, ${health.invariants.requestLines} req)`
                  : `${health.invariants.violations.length} violations`
                : "Sign in for org audit"}
            </dd>
          </div>
        </dl>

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
