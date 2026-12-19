"use client";

import type { Dispatch, SetStateAction } from "react";
import { calculateSplitCoveragePlan } from "@/lib/coverage";
import { needAdjustmentValue } from "@/lib/need-adjustment";
import type {
  ClaimLine,
  CollectionPoint,
  InventoryRecord,
  ItemType,
  RankedCoverageItem,
} from "@/lib/types";
import { CoverageVisualBar } from "./CoverageVisualBar";
import {
  AlertIcon,
  BlanketStackIcon,
  CheckCircleIcon,
  JacketIcon,
  PackageIcon,
  PlayIcon,
  ShareSplitIcon,
  ShelterHomeIcon,
} from "./Icons";

type Drafts = {
  selectedPointByReq: Record<string, string>;
  setSelectedPointByReq: Dispatch<SetStateAction<Record<string, string>>>;
  needAdjustItemByReq: Record<string, ItemType>;
  setNeedAdjustItemByReq: Dispatch<SetStateAction<Record<string, ItemType>>>;
  needAdjustQtyByReq: Record<string, string>;
  setNeedAdjustQtyByReq: Dispatch<SetStateAction<Record<string, string>>>;
  customClaimQty: Record<string, Partial<Record<ItemType, string>>>;
  setCustomClaimQty: Dispatch<
    SetStateAction<Record<string, Partial<Record<ItemType, string>>>>
  >;
};

interface Props extends Drafts {
  item: RankedCoverageItem;
  mode: "sample" | "live";
  viewerRole: "coordinator" | "volunteer" | null;
  viewerSubject: string | null;
  submitting: boolean;
  snapshotRecent: boolean;
  referenceNow: Date;
  activeCollectionPoints: CollectionPoint[];
  activeInventory: InventoryRecord[];
  focusRing: string;
  handleReconfirm: (requestId: string) => Promise<void>;
  handleClaimCoverage: (input: {
    collectionPointId: string;
    shelterId: string;
    requestId: string;
    lines: ClaimLine[];
  }) => Promise<void>;
  handleProposeNeedChange: (
    requestId: string,
    itemType: ItemType,
    quantity: string,
  ) => Promise<void>;
}

function formatRelativeDeadline(iso: string, now: Date): string {
  const diffMin = Math.round((Date.parse(iso) - now.getTime()) / 60_000);
  const absMin = Math.abs(diffMin);
  const h = Math.floor(absMin / 60);
  const m = absMin % 60;
  const span = h > 0 ? `${h}h ${m}m` : `${m}m`;
  return diffMin < 0 ? `Overdue by ${span}` : `Due in ${span}`;
}

function formatDueBy(iso: string, timeZone: string): string {
  try {
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    });
  } catch {
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }
}

export function RankedRequestCard({
  item,
  mode,
  viewerRole,
  viewerSubject,
  submitting,
  snapshotRecent,
  referenceNow,
  activeCollectionPoints,
  activeInventory,
  focusRing,
  handleReconfirm,
  handleClaimCoverage,
  handleProposeNeedChange,
  selectedPointByReq,
  setSelectedPointByReq,
  needAdjustItemByReq,
  setNeedAdjustItemByReq,
  needAdjustQtyByReq,
  setNeedAdjustQtyByReq,
  customClaimQty,
  setCustomClaimQty,
}: Props) {
  const selectedPointId =
    selectedPointByReq[item.request.id] ??
    item.recommendedPoint?.collectionPoint.id ??
    "";
  const activeCoverage =
    item.allPointCoverages.find(
      (c) => c.collectionPoint.id === selectedPointId,
    ) ?? item.recommendedPoint;

  const selectedNeedItem =
    needAdjustItemByReq[item.request.id] ??
    item.request.items[0]?.itemType ??
    "blankets";
  const proposedNeedValue = needAdjustmentValue(
    needAdjustQtyByReq[item.request.id],
    item.request,
    selectedNeedItem,
  );

  const outstandingBlankets = Math.max(
    0,
    item.request.items.find((l) => l.itemType === "blankets")
      ? item.request.items.find((l) => l.itemType === "blankets")!.requested -
          item.request.items.find((l) => l.itemType === "blankets")!.reserved -
          item.request.items.find((l) => l.itemType === "blankets")!.fulfilled
      : 0,
  );
  const outstandingJackets = Math.max(
    0,
    item.request.items.find((l) => l.itemType === "jackets")
      ? item.request.items.find((l) => l.itemType === "jackets")!.requested -
          item.request.items.find((l) => l.itemType === "jackets")!.reserved -
          item.request.items.find((l) => l.itemType === "jackets")!.fulfilled
      : 0,
  );

  const coveredCount = activeCoverage?.totalCoveredUnits ?? 0;
  const outstandingTotal = item.totals.outstanding;
  const isFullyCovered = outstandingTotal > 0 && coveredCount >= outstandingTotal;
  const isPartiallyCovered = coveredCount > 0 && coveredCount < outstandingTotal;

  const splitPlan =
    activeCoverage && activeCoverage.totalShortageUnits > 0
      ? calculateSplitCoveragePlan(
          item.request,
          activeCollectionPoints,
          activeInventory,
        )
      : null;

  return (
    <article
      key={item.request.id}
      className="rounded-2xl border border-[#dce6da] bg-white p-4 shadow-[0_1px_2px_rgba(20,40,25,0.03)] sm:p-5"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0d5b34] text-white shadow-xs">
            <ShelterHomeIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-bold leading-snug tracking-tight text-stone-900 sm:text-lg">
              {item.shelter.name}
            </h3>
            <p className="mt-0.5 text-xs text-stone-600">
              {item.shelter.areaLabel} · Due by{" "}
              {formatDueBy(item.request.neededBy, item.request.timezone)}{" "}
              <span
                className={`font-semibold ${
                  item.isPastDue ? "text-[#b91c1c]" : "text-stone-700"
                }`}
              >
                ({formatRelativeDeadline(item.request.neededBy, referenceNow)})
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <span className="tabular-nums rounded-full bg-[#fef4c7] px-2.5 py-0.5 text-[11px] font-bold text-[#854d0e] ring-1 ring-[#f0dc8a]">
            #{item.rank} Priority
          </span>
          {item.isPastDue && (
            <span className="rounded-full bg-[#fde4e4] px-2.5 py-0.5 text-[11px] font-semibold text-[#991b1b] ring-1 ring-[#f8c4c4]">
              Past needed-by time
            </span>
          )}
          {item.isStale && (
            <span className="rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[11px] font-semibold text-[#92400e] ring-1 ring-[#f3d47d]">
              Needs reconfirmation (&gt;24h)
            </span>
          )}
          {(mode === "sample" || viewerRole === "coordinator") && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleReconfirm(item.request.id)}
              className={`btn-tactile rounded-full border border-[#e7d080] bg-[#fef7e0] px-2.5 py-0.5 text-[11px] font-semibold text-[#705309] hover:bg-[#fbedc0] disabled:opacity-50 ${focusRing}`}
            >
              {mode === "sample" ? "Reconfirm Need (Sample)" : "Reconfirm Need"}
            </button>
          )}
        </div>
      </div>

      {/* Request & Allocation Status Strip */}
      <div className="mt-3.5 grid grid-cols-1 gap-3 rounded-xl border border-[#dfebdf] bg-[#eff6ef] px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,220px)] sm:items-center sm:divide-x sm:divide-[#cfdfd1]">
        <div>
          <p className="text-[11px] font-semibold text-stone-600">Request</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm font-bold tabular-nums text-stone-900">
            <span className="inline-flex items-center gap-1.5">
              <BlanketStackIcon className="h-4 w-4 text-[#15803d]" />
              {outstandingBlankets} Blankets
            </span>
            <span className="inline-flex items-center gap-1.5">
              <JacketIcon className="h-4 w-4 text-[#15803d]" />
              {outstandingJackets} Jackets
            </span>
          </div>
          <p className="mt-1 text-[11px] tabular-nums text-stone-600">
            Requested {item.totals.requested} · Reserved {item.totals.reserved} · Delivered{" "}
            {item.totals.fulfilled} · Outstanding {item.totals.outstanding}
          </p>
        </div>

        <div className="sm:pl-4">
          <p className="text-[11px] font-semibold text-stone-600">Allocation Status</p>
          <div className="mt-1 flex items-center gap-1.5 text-sm font-bold tabular-nums">
            {isFullyCovered ? (
              <>
                <CheckCircleIcon className="h-4 w-4 shrink-0 text-[#15803d]" />
                <span className="text-[#14532d]">
                  Covered ({coveredCount} / {outstandingTotal})
                </span>
              </>
            ) : isPartiallyCovered ? (
              <>
                <AlertIcon className="h-4 w-4 shrink-0 text-[#b45309]" />
                <span className="text-[#92400e]">
                  Partial ({coveredCount} / {outstandingTotal})
                </span>
              </>
            ) : (
              <>
                <AlertIcon className="h-4 w-4 shrink-0 text-[#b91c1c]" />
                <span className="text-[#991b1b]">
                  Shortfall ({coveredCount} / {outstandingTotal})
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Slim Fulfillment Progress Bar & Ordering Explanation */}
      <div className="mt-2.5 flex flex-col gap-1.5">
        <CoverageVisualBar
          requested={item.totals.requested}
          reserved={item.totals.reserved}
          fulfilled={item.totals.fulfilled}
        />
        <p className="text-[11px] text-stone-600">
          <strong className="font-semibold text-stone-800">Why this order:</strong>{" "}
          {item.orderReason}
        </p>
      </div>

      {/* Stock-Coverage Suggestion Panel */}
      <div className="mt-3.5 rounded-xl border border-[#f0e2ab] bg-[#fef9e8] p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#fae9b4] text-[#b45309]">
              <PackageIcon className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-bold text-stone-900 sm:text-sm">
                Stock-Coverage Suggestion
              </p>
              <p className="text-[11px] text-stone-600">
                Most units covered first (ties broken by name). Not a route or safety recommendation.
              </p>
            </div>
          </div>

          {item.allPointCoverages.length > 0 && (
            <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
              <span className="shrink-0">Collection point:</span>
              <select
                aria-label={`Collection point for ${item.shelter.name}`}
                value={selectedPointId}
                onChange={(e) =>
                  setSelectedPointByReq((prev) => ({
                    ...prev,
                    [item.request.id]: e.target.value,
                  }))
                }
                className={`max-w-[260px] rounded-xl border border-[#e3d9b5] bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-900 shadow-2xs ${focusRing}`}
              >
                {item.allPointCoverages.map((cov) => (
                  <option
                    key={cov.collectionPoint.id}
                    value={cov.collectionPoint.id}
                  >
                    {cov.collectionPoint.name} ({cov.totalCoveredUnits} covered)
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {activeCoverage ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#eadca8] text-[11px] text-stone-600">
                  <th className="py-1.5 pr-3 font-medium">Item</th>
                  <th className="py-1.5 pr-3 font-medium">Outstanding</th>
                  <th className="py-1.5 pr-3 font-medium">Available</th>
                  <th className="py-1.5 pr-3 font-medium">Suggested Cover</th>
                  <th className="py-1.5 font-medium">Shortage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efe5c0] tabular-nums">
                {activeCoverage.items.map((line) => (
                  <tr key={line.itemType}>
                    <td className="py-2 pr-3 font-semibold capitalize text-stone-900">
                      <span className="inline-flex items-center gap-1.5">
                        {line.itemType === "blankets" ? (
                          <BlanketStackIcon className="h-3.5 w-3.5 text-[#15803d]" />
                        ) : (
                          <JacketIcon className="h-3.5 w-3.5 text-[#15803d]" />
                        )}
                        {line.itemType}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-semibold text-stone-800">
                      {line.outstanding}
                    </td>
                    <td className="py-2 pr-3 font-semibold text-stone-800">
                      {line.availableAtPoint}
                    </td>
                    <td className="py-2 pr-3 font-bold text-[#15803d]">
                      {line.suggestedCover}
                    </td>
                    <td
                      className={`py-2 font-bold ${
                        line.shortageAtPoint > 0 ? "text-[#dc2626]" : "text-[#15803d]"
                      }`}
                    >
                      {line.shortageAtPoint}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Multi-Point Split Coverage Suggestion */}
            {splitPlan && splitPlan.legs.length > 1 && (
              <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-[#c8e4cb] border-l-[4px] border-l-[#16a34a] bg-[#eaf6eb] px-3.5 py-2.5 text-xs text-[#14432a]">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#d9f0dc] text-[#15803d]">
                  <ShareSplitIcon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-[#14532d]">
                    Multi-Point Split Coverage Suggestion ({splitPlan.totalCoveredUnits} units across{" "}
                    {splitPlan.legs.length} points)
                  </p>
                  <ul className="mt-1 space-y-0.5 text-[11px] text-[#1f5133]">
                    {splitPlan.legs.map((leg, idx) => (
                      <li key={leg.collectionPoint.id}>
                        Leg {idx + 1}:{" "}
                        <strong className="font-semibold text-[#11693d]">
                          {leg.collectionPoint.name}
                        </strong>{" "}
                        —{" "}
                        {leg.items
                          .map((l) => `${l.quantity} ${l.itemType}`)
                          .join(", ")}
                      </li>
                    ))}
                  </ul>
                  {splitPlan.totalRemainingUncovered > 0 && (
                    <p className="mt-1 text-[11px] font-medium text-[#b91c1c]">
                      Remaining uncovered across all points:{" "}
                      {splitPlan.totalRemainingUncovered} units
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Claim Qty & Simulate Reserve Row */}
            {activeCoverage.totalCoveredUnits > 0 &&
              (() => {
                const reqCustom = customClaimQty[item.request.id] ?? {};
                const customLines = activeCoverage.items
                  .filter((l) => l.suggestedCover > 0)
                  .map((l) => {
                    const raw = reqCustom[l.itemType];
                    const qty =
                      raw !== undefined
                        ? Math.min(
                            l.suggestedCover,
                            Math.max(0, Math.floor(Number(raw) || 0)),
                          )
                        : l.suggestedCover;
                    return {
                      itemType: l.itemType,
                      quantity: qty,
                      max: l.suggestedCover,
                    };
                  })
                  .filter((l) => l.quantity > 0);
                const customTotal = customLines.reduce(
                  (s, l) => s + l.quantity,
                  0,
                );
                const reserveDisabled =
                  mode === "live"
                    ? submitting ||
                      !snapshotRecent ||
                      !viewerSubject ||
                      customTotal === 0
                    : customTotal === 0;

                return (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#eadca8] pt-3">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <span className="font-semibold text-stone-700">
                        Claim qty:
                      </span>
                      {activeCoverage.items
                        .filter((l) => l.suggestedCover > 0)
                        .map((l) => (
                          <label
                            key={l.itemType}
                            className="flex items-center gap-1.5 text-stone-700"
                          >
                            <span className="capitalize">{l.itemType}:</span>
                            <input
                              type="number"
                              min={0}
                              max={l.suggestedCover}
                              step={1}
                              aria-label={`Claim ${l.itemType} quantity`}
                              value={
                                reqCustom[l.itemType] ??
                                String(l.suggestedCover)
                              }
                              onChange={(e) =>
                                setCustomClaimQty((prev) => ({
                                  ...prev,
                                  [item.request.id]: {
                                    ...(prev[item.request.id] ?? {}),
                                    [l.itemType]: e.target.value,
                                  },
                                }))
                              }
                              className={`tabular-nums w-16 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-900 ${focusRing}`}
                            />
                          </label>
                        ))}
                    </div>

                    <button
                      type="button"
                      disabled={reserveDisabled}
                      onClick={() =>
                        void handleClaimCoverage({
                          collectionPointId: activeCoverage.collectionPoint.id,
                          shelterId: item.shelter.id,
                          requestId: item.request.id,
                          lines: customLines.map(({ itemType, quantity }) => ({
                            itemType,
                            quantity,
                          })),
                        })
                      }
                      className={`btn-tactile inline-flex items-center gap-1.5 rounded-full bg-[#0d5b34] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#094728] disabled:opacity-50 ${focusRing}`}
                    >
                      <PlayIcon className="h-3 w-3" />
                      <span>
                        {mode === "sample"
                          ? `Simulate Reserve (${customTotal} units)`
                          : `Reserve Pickup (${customTotal} units)`}
                      </span>
                    </button>
                  </div>
                );
              })()}
          </div>
        ) : (
          <p className="mt-3 text-xs text-stone-600">
            No collection points available yet.
          </p>
        )}
      </div>

      {/* Persisted Coordinator Review Warnings & Adjust Need Form */}
      <div className="mt-3.5 space-y-3">
        {Object.values(item.request.pendingNeedChanges ?? {}).map(
          (pending) =>
            pending && (
              <div
                key={pending.itemType}
                role="alert"
                className="rounded-xl border border-[#e5bd5c] bg-[#fef7e0] p-3.5 text-xs text-[#705309]"
              >
                <p className="font-bold text-stone-900">
                  Coordinator review needed ({pending.itemType})
                </p>
                <p className="mt-1 leading-relaxed">{pending.reason}</p>
              </div>
            ),
        )}

        {(mode === "sample" || viewerRole === "coordinator") && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleProposeNeedChange(
                item.request.id,
                selectedNeedItem,
                proposedNeedValue,
              );
            }}
            className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#e8ede7] pt-3 text-xs"
          >
            <span className="font-semibold text-stone-800">
              Adjust requested need:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={`Item to adjust for ${item.shelter.name}`}
                value={
                  needAdjustItemByReq[item.request.id] ??
                  item.request.items[0]?.itemType ??
                  "blankets"
                }
                onChange={(e) => {
                  setNeedAdjustItemByReq((prev) => ({
                    ...prev,
                    [item.request.id]: e.target.value as ItemType,
                  }));
                  setNeedAdjustQtyByReq((prev) => {
                    const next = { ...prev };
                    delete next[item.request.id];
                    return next;
                  });
                }}
                className={`rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-800 ${focusRing}`}
              >
                {item.request.items.map((l) => (
                  <option key={l.itemType} value={l.itemType}>
                    {l.itemType} (now {l.requested})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                step={1}
                required
                aria-label={`New requested quantity for ${item.shelter.name}`}
                value={proposedNeedValue}
                onChange={(e) =>
                  setNeedAdjustQtyByReq((prev) => ({
                    ...prev,
                    [item.request.id]: e.target.value,
                  }))
                }
                className={`tabular-nums w-20 rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-900 ${focusRing}`}
              />
              <button
                type="submit"
                disabled={submitting}
                className={`btn-tactile rounded-full border border-[#ead07a] bg-[#fae8a5] px-4 py-1.5 text-xs font-semibold text-[#5b4708] hover:bg-[#f5dc7f] disabled:opacity-50 ${focusRing}`}
              >
                Propose Need
              </button>
            </div>
          </form>
        )}
      </div>
    </article>
  );
}
