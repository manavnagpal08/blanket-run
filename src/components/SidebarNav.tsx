"use client";

import {
  AlertIcon,
  ClockIcon,
  DatabaseIcon,
  LockIcon,
  PackageIcon,
  ShieldIcon,
  TruckIcon,
} from "./Icons";

export type NavTab =
  | "coverage"
  | "runs"
  | "exceptions"
  | "points"
  | "manage"
  | "audit";

export function SidebarNav({
  activeTab,
  onSelectTab,
  mode,
  onSelectMode,
  authUser,
  onLogout,
  counts,
}: {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  mode: "live" | "sample";
  onSelectMode: (mode: "live" | "sample") => void;
  authUser: { email: string; role: "coordinator" | "volunteer"; orgId: string } | null;
  onLogout: () => void;
  counts: {
    coverage: number;
    runs: number;
    exceptions: number;
    points: number;
    audit: number;
  };
}) {
  const navItems: Array<{
    id: NavTab;
    label: string;
    badge?: number;
    alert?: boolean;
    icon: React.ReactNode;
    show: boolean;
  }> = [
    {
      id: "coverage",
      label: "Tonight's Coverage",
      badge: counts.coverage,
      icon: <ClockIcon className="h-4 w-4" />,
      show: true,
    },
    {
      id: "runs",
      label: "Runs & Deliveries",
      badge: counts.runs,
      icon: <TruckIcon className="h-4 w-4" />,
      show: true,
    },
    {
      id: "exceptions",
      label: "Exception Queue",
      badge: counts.exceptions,
      alert: counts.exceptions > 0,
      icon: <AlertIcon className="h-4 w-4" />,
      show: mode === "sample" || authUser?.role === "coordinator",
    },
    {
      id: "points",
      label: "Collection Points",
      badge: counts.points,
      icon: <PackageIcon className="h-4 w-4" />,
      show: true,
    },
    {
      id: "manage",
      label: "Stock & Needs Setup",
      icon: <ShieldIcon className="h-4 w-4" />,
      show: mode === "live" && authUser?.role === "coordinator",
    },
    {
      id: "audit",
      label: "Audit & Invariants",
      badge: counts.audit,
      icon: <DatabaseIcon className="h-4 w-4" />,
      show: true,
    },
  ];

  return (
    <aside
      aria-label="Primary sidebar navigation"
      className="no-print flex w-full shrink-0 flex-col justify-between rounded-2xl border border-stone-200/90 bg-white p-4 shadow-xs lg:sticky lg:top-20 lg:h-[calc(100vh-6.5rem)] lg:w-60"
    >
      <div>
        <div className="flex items-center gap-2.5 border-b border-stone-100 pb-3.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-900 text-white">
            <ShieldIcon className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-stone-900">
              Blanket Run
            </p>
            <p className="text-[11px] text-stone-500">Night-Shift Ops</p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="mt-3.5">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
            Environment
          </p>
          <div
            role="group"
            aria-label="Environment mode"
            className="grid grid-cols-2 gap-1 rounded-xl border border-stone-200 bg-stone-50 p-1"
          >
            <button
              type="button"
              onClick={() => onSelectMode("sample")}
              className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                mode === "sample"
                  ? "bg-amber-600 text-white shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Sandbox
            </button>
            <button
              type="button"
              onClick={() => onSelectMode("live")}
              className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                mode === "live"
                  ? "bg-stone-900 text-white shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Live AWS
            </button>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="mt-4 space-y-1" aria-label="Workspace sections">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
            Workspace
          </p>
          {navItems
            .filter((item) => item.show)
            .map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`btn-tactile flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                    isActive
                      ? "bg-stone-900 text-white"
                      : item.alert
                        ? "bg-amber-50 text-amber-950 hover:bg-amber-100"
                        : "text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {typeof item.badge === "number" && (
                    <span
                      className={`tabular-nums rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        isActive
                          ? "bg-white/20 text-white"
                          : item.alert
                            ? "bg-amber-200 text-amber-950"
                            : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>
      </div>

      {/* Identity & Session Footer */}
      <div className="mt-5 border-t border-stone-100 pt-3.5 text-[11px]">
        {mode === "live" && authUser ? (
          <div className="space-y-2">
            <div className="rounded-xl bg-emerald-50/80 p-2.5 text-emerald-950">
              <p className="truncate font-semibold">{authUser.email}</p>
              <p className="mt-0.5 flex items-center gap-1 text-[10px] text-emerald-800">
                <LockIcon className="h-3 w-3" />
                {authUser.role} · {authUser.orgId}
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
            >
              Sign Out
            </button>
          </div>
        ) : (
          <div className="rounded-xl bg-stone-50 p-2.5 text-stone-600">
            <p className="font-semibold text-stone-800">
              {mode === "sample" ? "Fictional Sandbox" : "Not Signed In"}
            </p>
            <p className="mt-0.5 text-[10px]">
              {mode === "sample"
                ? "In-memory demo data"
                : "Sign in with Cognito for DynamoDB"}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
