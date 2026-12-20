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
import type { WorkspaceSection } from "@/lib/workspace-navigation";

export type NavTab = WorkspaceSection;

export function SidebarNav({
  activeTab,
  onSelectTab,
  mode,
  authUser,
  onLogout,
  counts,
}: {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  mode: "live" | "sample";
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
      label: "Tonight’s needs",
      badge: counts.coverage,
      icon: <ClockIcon className="h-4 w-4" />,
      show: true,
    },
    {
      id: "runs",
      label: "Deliveries",
      badge: counts.runs,
      icon: <TruckIcon className="h-4 w-4" />,
      show: true,
    },
    {
      id: "exceptions",
      label: "Needs attention",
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
      label: "Add stock and requests",
      icon: <ShieldIcon className="h-4 w-4" />,
      show: mode === "live" && authUser?.role === "coordinator",
    },
    {
      id: "team",
      label: "Account requests",
      icon: <LockIcon className="h-4 w-4" />,
      show: mode === "live" && authUser?.role === "coordinator",
    },
    {
      id: "audit",
      label: "Activity & system details",
      badge: counts.audit,
      icon: <DatabaseIcon className="h-4 w-4" />,
      show: true,
    },
  ];

  return (
    <aside
      aria-label="Primary sidebar navigation"
      className="no-print flex w-full shrink-0 flex-col justify-between rounded-2xl border border-stone-200/90 bg-white p-3 shadow-xs lg:sticky lg:top-20 lg:h-[calc(100vh-6.5rem)] lg:w-64 lg:p-4"
    >
      <div>
        <div className="hidden items-center gap-2.5 border-b border-stone-100 pb-3.5 lg:flex">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-900 text-white">
            <ShieldIcon className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-stone-900">
              Blanket Run
            </p>
            <p className="text-[11px] text-stone-500">Helping supplies reach shelters</p>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="grid grid-cols-2 gap-1 lg:mt-4 lg:block lg:space-y-1" aria-label="Workspace sections">
          <p className="col-span-2 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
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
                  aria-current={isActive ? "page" : undefined}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold ${
                    isActive
                      ? "bg-stone-900 text-white shadow-xs"
                      : item.alert
                        ? "bg-amber-50 text-amber-950 hover:bg-amber-100"
                        : "text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="shrink-0">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === "number" && (
                    <span
                      className={`shrink-0 tabular-nums rounded-full px-2 py-0.5 text-[10px] font-bold ${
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
      <div className="mt-5 hidden border-t border-stone-100 pt-3.5 text-[11px] lg:block">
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
                ? "Changes here are not saved"
                : "Sign in to see your organisation’s information"}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
