"use client";

export function CoverageVisualBar({
  requested,
  reserved,
  fulfilled,
  label = "Coverage progress",
}: {
  requested: number;
  reserved: number;
  fulfilled: number;
  label?: string;
}) {
  if (requested <= 0) return null;
  const delPct = Math.min(100, Math.round((fulfilled / requested) * 100));
  const resPct = Math.min(100 - delPct, Math.round((reserved / requested) * 100));
  const outPct = Math.max(0, 100 - delPct - resPct);

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between text-[11px] font-medium text-stone-600">
        <span>{label}</span>
        <span className="tabular-nums">
          <span className="text-emerald-700">{delPct}% delivered</span>
          {" · "}
          <span className="text-amber-700">{resPct}% reserved</span>
          {" · "}
          <span className="text-rose-700">{outPct}% open</span>
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={delPct + resPct}
        className="mt-1.5 flex h-2.5 w-full overflow-hidden rounded-full bg-stone-100 ring-1 ring-inset ring-stone-200/70"
      >
        {delPct > 0 && (
          <div
            className="bg-emerald-600 transition-all duration-300"
            style={{ width: `${delPct}%` }}
          />
        )}
        {resPct > 0 && (
          <div
            className="bg-amber-400 transition-all duration-300"
            style={{ width: `${resPct}%` }}
          />
        )}
      </div>
    </div>
  );
}
