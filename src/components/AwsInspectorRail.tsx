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

export function AwsInspectorRail({
  mode,
  authUser,
  traces,
  onSimulateConflict,
  onResetSample,
  onSwitchToLive,
}: {
  mode: "live" | "sample";
  authUser: { email: string; role: string; orgId: string } | null;
  traces: OperationTraceEntry[];
  onSimulateConflict: () => void;
  onResetSample: () => void;
  onSwitchToLive: () => void;
}) {
  return (
    <aside aria-label="AWS Architecture and Live Trace" className="no-print space-y-4">
      {/* AWS Stack Status Card */}
      <div className="rounded-2xl border border-stone-800/90 bg-stone-900 p-4 text-xs text-stone-100 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-white">
            <DatabaseIcon className="h-4 w-4 text-emerald-400" />
            <span>AWS Architecture</span>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
              mode === "live" && authUser
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-amber-500/20 text-amber-300"
            }`}
          >
            {mode === "live" && authUser ? "Live AWS" : "Sample Sandbox"}
          </span>
        </div>

        <dl className="mt-3 space-y-2 border-t border-stone-800 pt-3 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Database</dt>
            <dd className="font-mono text-stone-200">DynamoDB · blanket-run</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Concurrency</dt>
            <dd className="font-mono text-emerald-300">TransactWriteItems</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Identity</dt>
            <dd className="flex items-center gap-1 font-mono text-stone-200">
              <LockIcon className="h-3 w-3 text-emerald-400" />
              Amazon Cognito
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-400">Session / CSRF</dt>
            <dd className="flex items-center gap-1 text-emerald-300">
              <ShieldIcon className="h-3 w-3" />
              HttpOnly + X-CSRF
            </dd>
          </div>
        </dl>

        {mode === "sample" && (
          <div className="mt-3 grid grid-cols-1 gap-2 border-t border-stone-800 pt-3">
            <button
              type="button"
              onClick={onSwitchToLive}
              className="btn-tactile w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Sign In for Live AWS DynamoDB
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onSimulateConflict}
                className="btn-tactile rounded-xl border border-stone-700 bg-stone-800 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-stone-700"
              >
                Test 409 Conflict
              </button>
              <button
                type="button"
                onClick={onResetSample}
                className="btn-tactile rounded-xl border border-stone-700 bg-stone-800 px-2.5 py-1.5 text-[11px] font-semibold text-stone-300 hover:bg-stone-700"
              >
                Reset Sample
              </button>
            </div>
          </div>
        )}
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
          Real-time view of requests, conditional locks, and conflicts.
        </p>

        {traces.length === 0 ? (
          <p className="mt-3 rounded-xl bg-stone-50 p-3 text-[11px] text-stone-500">
            Interact with requests, claims, or stock to inspect live operations.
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
