"use client";

import { useMemo, useState } from "react";
import { buildShiftPlan } from "@/lib/shift-plan";
import type {
  CollectionPoint,
  InventoryRecord,
  ItemType,
  RankedCoverageItem,
  Shelter,
  ShelterRequest,
} from "@/lib/types";
import { CoverageSummary } from "./CoverageSummary";
import {
  AlertIcon,
  ArrowRightIcon,
  BarChartIcon,
  BuildingIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClipboardListIcon,
  LayersIcon,
  MapPinIcon,
  PlusIcon,
} from "./Icons";

interface StockCount {
  available: number;
  reserved: number;
  delivered: number;
  writtenOff: number;
}

interface TonightsNeedsOverviewProps {
  mode: "sample" | "live";
  authUser: { email: string; role: "coordinator" | "volunteer"; orgId: string } | null;
  lastSyncedAt: Date | null;
  snapshotRecent: boolean;
  referenceTimeLabel: string;
  points: CollectionPoint[];
  inventory: InventoryRecord[];
  requests: ShelterRequest[];
  shelters: Shelter[];
  now: Date;
  rankedItems: RankedCoverageItem[];
  stockSummary: { blankets: StockCount; jackets: StockCount };
  demandSummary: { requested: number; reserved: number; fulfilled: number; outstanding: number };
  focusRing: string;
  onOpenCollectionPoints: () => void;
}

export function TonightsNeedsOverview({
  mode,
  authUser,
  lastSyncedAt,
  snapshotRecent,
  referenceTimeLabel,
  points,
  inventory,
  requests,
  shelters,
  now,
  rankedItems,
  stockSummary,
  demandSummary,
  focusRing,
  onOpenCollectionPoints,
}: TonightsNeedsOverviewProps) {
  const [pointId, setPointId] = useState("");
  const [itemType, setItemType] = useState<ItemType>("blankets");
  const [quantity, setQuantity] = useState("0");
  const [donationOpen, setDonationOpen] = useState(false);
  const [planExpanded, setPlanExpanded] = useState(false);

  const selectedPoint = points.some((p) => p.id === pointId) ? pointId : points[0]?.id ?? "";
  const validQuantity = /^\d{1,6}$/.test(quantity) && Number(quantity) <= 100000;
  const activeScenarioQty = validQuantity ? Number(quantity) : 0;

  const plan = useMemo(() => {
    const base = { points, inventory, requests, shelters, now };
    try {
      const current = buildShiftPlan(base);
      const projected =
        selectedPoint && validQuantity && activeScenarioQty > 0
          ? buildShiftPlan({
              ...base,
              scenario: { pointId: selectedPoint, itemType, quantity: activeScenarioQty },
            })
          : current;
      return { current, projected };
    } catch {
      return null;
    }
  }, [points, inventory, requests, shelters, now, selectedPoint, validQuantity, activeScenarioQty, itemType]);

  const pointStockRows = useMemo(() => {
    const map = new Map<string, { blankets: number; jackets: number }>();
    for (const point of points) {
      map.set(point.id, { blankets: 0, jackets: 0 });
    }
    for (const inv of inventory) {
      const entry = map.get(inv.collectionPointId);
      if (!entry) continue;
      entry[inv.itemType] += inv.available;
    }
    return points.map((point) => ({
      point,
      blankets: map.get(point.id)?.blankets ?? 0,
      jackets: map.get(point.id)?.jackets ?? 0,
    }));
  }, [points, inventory]);

  const projectedTotals = plan?.projected.totals ?? {
    outstanding: demandSummary.outstanding,
    planned: 0,
    shortage: demandSummary.outstanding,
  };
  const extraCovered = plan ? plan.projected.totals.planned - plan.current.totals.planned : 0;

  // Dynamic readiness copy grounded in real backend/sample state
  let readinessTitle = "Allocation ready";
  let readinessDetail =
    projectedTotals.outstanding === 0
      ? "No active shelter requests currently have outstanding items."
      : projectedTotals.shortage === 0
        ? `Full stock available to cover all ${projectedTotals.outstanding} outstanding items by priority and availability.`
        : `Optimised distribution based on priority and availability (${projectedTotals.planned} of ${projectedTotals.outstanding} covered).`;

  if (mode === "live" && !authUser) {
    readinessTitle = "Sign in to view live plan";
    readinessDetail = "Sign in to your organisation below, or switch to Practice mode to explore with example data.";
  } else if (mode === "live" && !snapshotRecent) {
    readinessTitle = "Snapshot may be out of date";
    readinessDetail = "Refresh the dashboard before relying on this allocation plan or reserving pickup stock.";
  } else if (!plan) {
    readinessTitle = "Plan unavailable";
    readinessDetail = "The plan could not be calculated from the current inventory. Check the inventory records.";
  }

  function handleViewPlan() {
    setPlanExpanded(true);
    const el = document.getElementById("shared-stock-plan-card");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  return (
    <div className="space-y-3.5">
      {/* Compact Page Heading Row */}
      <header className="flex flex-wrap items-end justify-between gap-3 px-0.5 pt-1">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#166534]">
            Blanket Run
          </p>
          <h1 className="display-heading mt-0.5 text-[28px] font-bold tracking-tight text-stone-900 sm:text-[32px]">
            Tonight’s needs
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            See which shelters need help and plan what can be delivered.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {mode === "sample" ? (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#edd996] bg-[#fef7e0] px-3 py-1 font-medium text-[#705309]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#d99b0a]" aria-hidden="true" />
              <span>Reference time: {referenceTimeLabel}</span>
              <span className="text-[#a47c18]">· Fictional sample</span>
            </span>
          ) : (
            <span
              role="status"
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium ${
                authUser && snapshotRecent
                  ? "border-[#cde2d0] bg-[#f1f8f2] text-[#14532d]"
                  : "border-[#edd996] bg-[#fef7e0] text-[#705309]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  authUser && snapshotRecent ? "bg-[#15803d]" : "bg-[#d99b0a]"
                }`}
                aria-hidden="true"
              />
              {authUser
                ? `${authUser.email} (${authUser.role} · ${authUser.orgId})${
                    lastSyncedAt
                      ? ` · Synced ${lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                      : ""
                  }`
                : "Not signed in"}
            </span>
          )}
        </div>
      </header>

      {/* Top Two-Column Grid: Main Left + Glance/Points Right Rail */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_272px]">
        {/* Left Column */}
        <div className="min-w-0 space-y-3.5">
          {/* 1. Allocation Readiness Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#f0e0a6] border-l-[4px] border-l-[#e6b422] bg-[#fef6dc] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)] sm:px-5">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef6ec] text-[#157347] ring-1 ring-[#d1e7d5]">
                <LayersIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-stone-900 sm:text-[15px]">
                  {readinessTitle}
                </p>
                <p className="text-xs text-stone-600">{readinessDetail}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleViewPlan}
              className={`btn-tactile inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#0d5b34] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#094728] ${focusRing}`}
            >
              <span>View Allocation Plan</span>
              <ArrowRightIcon className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 2. Four Summary Cards */}
          <CoverageSummary
            blankets={stockSummary.blankets}
            jackets={stockSummary.jackets}
            outstanding={demandSummary.outstanding}
            reserved={demandSummary.reserved}
            delivered={demandSummary.fulfilled}
            requestCount={rankedItems.length}
          />

          {/* 3. Tonight's Shared-Stock Plan */}
          <section
            id="shared-stock-plan-card"
            aria-labelledby="shift-plan-title"
            className="rounded-2xl border border-[#dde6dc] bg-white p-4 shadow-[0_1px_2px_rgba(20,40,25,0.03)] sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="border-l-[3px] border-l-[#15803d] pl-3">
                <h2
                  id="shift-plan-title"
                  className="text-base font-bold tracking-tight text-stone-900 sm:text-[18px]"
                >
                  Tonight’s shared-stock plan
                </h2>
                <p className="mt-0.5 text-xs text-stone-600">
                  See how available supplies could be distributed across all requests, in priority order. Each unit is counted once.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {activeScenarioQty > 0 && validQuantity && (
                  <span className="rounded-full bg-[#fef6dc] px-2.5 py-1 text-[11px] font-semibold text-[#854d0e] ring-1 ring-[#edd996]">
                    Includes +{activeScenarioQty} {itemType}
                  </span>
                )}
                <span className="rounded-full bg-[#eaf5ec] px-3 py-1 text-[11px] font-semibold text-[#166534] ring-1 ring-[#cce4d0]">
                  Planning only
                </span>
              </div>
            </div>

            {mode === "live" && !snapshotRecent && (
              <p
                role="status"
                className="mt-3 rounded-xl border border-[#edd996] bg-[#fef7e0] px-3 py-2 text-xs text-[#705309]"
              >
                Live data may be out of date. Refresh the dashboard before relying on this plan.
              </p>
            )}

            {!plan ? (
              <p role="alert" className="mt-3 text-xs font-medium text-rose-800">
                The plan could not be calculated from the current inventory. Check the inventory records.
              </p>
            ) : (
              <>
                <div className="mt-3.5 grid grid-cols-1 divide-y divide-[#dce7db] overflow-hidden rounded-xl border border-[#e0eadf] bg-[#f2f7ef] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                  <div className="flex items-center gap-3 px-4 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e4f1e2] text-[#15803d]">
                      <ClipboardListIcon className="h-4.5 w-4.5" />
                    </span>
                    <div>
                      <p className="text-[11px] font-medium text-stone-600">Outstanding</p>
                      <p className="text-xl font-bold leading-tight tabular-nums text-stone-900">
                        {plan.projected.totals.outstanding}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 px-4 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e4f1e2] text-[#15803d]">
                      <LayersIcon className="h-4.5 w-4.5" />
                    </span>
                    <div>
                      <p className="text-[11px] font-medium text-stone-600">Could cover</p>
                      <p className="text-xl font-bold leading-tight tabular-nums text-stone-900">
                        {plan.projected.totals.planned}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 bg-[#f9f6e9] px-4 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#faecc3] text-[#c2820a]">
                      <AlertIcon className="h-4.5 w-4.5" />
                    </span>
                    <div>
                      <p className="text-[11px] font-medium text-stone-600">Still needed</p>
                      <p
                        className={`text-xl font-bold leading-tight tabular-nums ${
                          plan.projected.totals.shortage > 0 ? "text-[#dc2626]" : "text-[#166534]"
                        }`}
                      >
                        {plan.projected.totals.shortage}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Expandable Distribution Breakdown */}
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setPlanExpanded((prev) => !prev)}
                    aria-expanded={planExpanded}
                    className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-semibold text-[#166534] hover:bg-[#eef6ee] ${focusRing}`}
                  >
                    {planExpanded ? (
                      <ChevronDownIcon className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRightIcon className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {planExpanded
                        ? "Hide priority distribution"
                        : `View priority distribution (${plan.projected.requests.length} requests)`}
                    </span>
                  </button>
                  <p className="hidden text-[11px] text-stone-500 sm:block">
                    Snapshot suggestion only — reserve stock to claim items.
                  </p>
                </div>

                {planExpanded && (
                  <div className="mt-2.5 space-y-2 border-t border-[#e7ece5] pt-3">
                    {plan.projected.requests.length === 0 ? (
                      <p className="text-xs text-stone-600">No outstanding requests to plan.</p>
                    ) : (
                      plan.projected.requests.map((request, index) => (
                        <div
                          key={request.requestId}
                          className="rounded-xl border border-[#e3eae1] bg-[#fcfdfb] px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-stone-900">
                              {index + 1}. {request.shelterName}
                            </p>
                            <span className="text-[11px] font-medium text-stone-600">
                              {request.priority === "urgent" ? "Urgent" : "Normal"}
                              {request.needsConfirmation ? " · Needs reconfirmation" : ""}
                              {request.needsReview ? " · Changed need under review" : ""}
                            </span>
                          </div>
                          <p className="mt-1 text-stone-700">
                            {request.assignments.length
                              ? request.assignments
                                  .map((a) => `${a.quantity} ${a.itemType} from ${a.pointName}`)
                                  .join(" · ")
                              : "No available stock allocated"}
                          </p>
                          {(request.shortage.blankets > 0 || request.shortage.jackets > 0) && (
                            <p className="mt-1 text-[11px] font-medium text-[#b45309]">
                              Still needed: {request.shortage.blankets} blankets · {request.shortage.jackets} jackets
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        {/* Right Rail: Allocation at a Glance + Nearest Collection Points */}
        <aside className="space-y-3.5" aria-label="Allocation overview">
          {/* 5a. Allocation at a Glance */}
          <section className="overflow-hidden rounded-2xl border border-[#e6eadf] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center gap-2 border-b border-[#efe2b0] bg-[#fef7df] px-4 py-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#ecf5ea] text-[#15803d]">
                <BarChartIcon className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-sm font-bold text-stone-900">Allocation at a Glance</h2>
            </div>
            <dl className="divide-y divide-[#eef1ec] px-4 py-1 text-xs">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-stone-600">Total requests</dt>
                <dd className="font-bold tabular-nums text-stone-900">{rankedItems.length}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-stone-600">Items outstanding</dt>
                <dd className="font-bold tabular-nums text-stone-900">
                  {projectedTotals.outstanding}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-stone-600">Can cover</dt>
                <dd className="font-bold tabular-nums text-stone-900">
                  {projectedTotals.planned}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-stone-600">Shortfall</dt>
                <dd
                  className={`font-bold tabular-nums ${
                    projectedTotals.shortage > 0 ? "text-[#dc2626]" : "text-[#166534]"
                  }`}
                >
                  {projectedTotals.shortage}
                </dd>
              </div>
            </dl>
          </section>

          {/* 5b. Nearest Collection Points */}
          <section className="overflow-hidden rounded-2xl border border-[#dfeadf] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center justify-between gap-2 border-b border-[#d4e7d6] bg-[#eef7ef] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#dcf0de] text-[#15803d]">
                  <MapPinIcon className="h-3.5 w-3.5" />
                </span>
                <h2 className="text-sm font-bold text-stone-900">Nearest Collection Points</h2>
              </div>
            </div>
            <div className="divide-y divide-[#eef2ec]">
              {pointStockRows.length === 0 ? (
                <p className="px-4 py-4 text-xs text-stone-500">
                  No collection points available yet.
                </p>
              ) : (
                pointStockRows.map(({ point, blankets, jackets }) => (
                  <button
                    key={point.id}
                    type="button"
                    onClick={onOpenCollectionPoints}
                    className={`flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition-colors hover:bg-[#f5faf5] ${focusRing}`}
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e6f3e8] text-[#166534]">
                      <BuildingIcon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-stone-900">
                        {point.name}
                      </p>
                      <p className="mt-0.5 text-[11px] tabular-nums text-stone-600">
                        {blankets} blankets · {jackets} jackets available
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-stone-500">
                        {point.areaLabel}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* 4. Incoming Donation Workflow Bar */}
      <section
        aria-label="Incoming donation scenario"
        className="rounded-2xl border border-[#dce6da] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
          <button
            type="button"
            onClick={() => setDonationOpen((prev) => !prev)}
            aria-expanded={donationOpen}
            className={`inline-flex items-center gap-2 rounded-lg py-1 pr-2 text-xs font-bold text-stone-900 hover:text-[#166534] sm:text-sm ${focusRing}`}
          >
            {donationOpen ? (
              <ChevronDownIcon className="h-4 w-4 text-stone-500" />
            ) : (
              <ChevronRightIcon className="h-4 w-4 text-stone-500" />
            )}
            <span>Try an incoming donation</span>
            {!donationOpen && activeScenarioQty > 0 && validQuantity && (
              <span className="rounded-full bg-[#fef6dc] px-2 py-0.5 text-[11px] font-semibold text-[#854d0e]">
                +{activeScenarioQty} {itemType}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setDonationOpen((prev) => !prev)}
            className={`btn-tactile inline-flex items-center gap-1 rounded-full border border-[#2f855a]/60 bg-[#f2f9f3] px-3.5 py-1.5 text-xs font-semibold text-[#14532d] hover:bg-[#e5f3e7] ${focusRing}`}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>{donationOpen ? "Hide Donation" : "Add Donation"}</span>
          </button>
        </div>

        {donationOpen && (
          <div className="border-t border-[#e5ede4] bg-[#fafcf9] px-4 py-4 sm:px-5">
            <p className="text-xs text-stone-600">
              Explore a hypothetical delivery. It does not add stock or reserve anything.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-medium text-stone-700">
                Collection point
                <select
                  value={selectedPoint}
                  onChange={(e) => setPointId(e.target.value)}
                  disabled={!points.length}
                  className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                >
                  <option value="" disabled>
                    Choose a point
                  </option>
                  {points.map((point) => (
                    <option key={point.id} value={point.id}>
                      {point.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-medium text-stone-700">
                Item
                <select
                  value={itemType}
                  onChange={(e) => setItemType(e.target.value as ItemType)}
                  className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                >
                  <option value="blankets">Blankets</option>
                  <option value="jackets">Jackets</option>
                </select>
              </label>

              <label className="text-xs font-medium text-stone-700">
                Extra units
                <input
                  type="number"
                  min="0"
                  max="100000"
                  step="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  aria-invalid={!validQuantity}
                  className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs tabular-nums text-stone-900 ${focusRing}`}
                />
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              {!validQuantity ? (
                <p role="alert" className="text-xs font-medium text-rose-800">
                  Enter a whole number from 0 to 100,000.
                </p>
              ) : (
                <p className="text-xs text-[#166534]">
                  Potential additional coverage: <strong className="tabular-nums">{extraCovered}</strong> units
                </p>
              )}

              {activeScenarioQty > 0 && (
                <button
                  type="button"
                  onClick={() => setQuantity("0")}
                  className={`rounded-full border border-stone-300 bg-white px-3 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50 ${focusRing}`}
                >
                  Reset scenario
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
