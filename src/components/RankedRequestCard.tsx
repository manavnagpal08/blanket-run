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

  return (
    <article
      key={item.request.id}
      className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-xs"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums inline-flex h-6 w-6 items-center justify-center rounded-full bg-stone-900 text-xs font-bold text-white">
              #{item.rank}
            </span>
            <h3 className="text-base font-bold tracking-tight text-stone-900 sm:text-lg">
              {item.shelter.name}
            </h3>
            {item.request.priority === "urgent" ? (
              <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                Urgent
              </span>
            ) : (
              <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-700">
                Normal
              </span>
            )}
            {item.isStale && (
              <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                Needs reconfirmation (&gt;24h)
              </span>
            )}
            {item.isPastDue && (
              <span className="rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                Past needed-by time
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {item.shelter.areaLabel} ·{" "}
            <span
              className={`font-semibold ${
                item.isPastDue ? "text-rose-700" : "text-stone-700"
              }`}
            >
              {formatRelativeDeadline(item.request.neededBy, referenceNow)}
            </span>
          </p>
        </div>

        {(mode === "sample" || viewerRole === "coordinator") && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleReconfirm(item.request.id)}
            className={`btn-tactile rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50 ${focusRing}`}
          >
            {mode === "sample" ? "Reconfirm Need (Sample)" : "Reconfirm Need"}
          </button>
        )}
      </div>

      {/* Transparent Ordering Reason */}
      <p className="mt-3 rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs text-stone-700">
        <strong className="font-semibold text-stone-900">
          Why this order:
        </strong>{" "}
        {item.orderReason}
      </p>

      {/* Separate Totals Row */}
      <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
          <span className="text-stone-500">Requested</span>
          <p className="tabular-nums mt-0.5 text-sm font-semibold text-stone-900">
            {item.totals.requested} units
          </p>
        </div>
        <div className="rounded-xl border border-amber-100 bg-amber-50/50 p-3">
          <span className="text-amber-800">Reserved</span>
          <p className="tabular-nums mt-0.5 text-sm font-semibold text-amber-700">
            {item.totals.reserved} units
          </p>
        </div>
        <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
          <span className="text-emerald-800">Delivered</span>
          <p className="tabular-nums mt-0.5 text-sm font-semibold text-emerald-700">
            {item.totals.fulfilled} units
          </p>
        </div>
        <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3">
          <span className="text-rose-700">Outstanding</span>
          <p className="tabular-nums mt-0.5 text-sm font-semibold text-rose-900">
            {item.totals.outstanding} units
          </p>
        </div>
      </div>

      {/* Fulfillment Progress Bar */}
      <CoverageVisualBar
        requested={item.totals.requested}
        reserved={item.totals.reserved}
        fulfilled={item.totals.fulfilled}
      />

      {/* Collection Point Selector & Coverage Math */}
      <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-600">
              Stock-Coverage Suggestion
            </p>
            <p className="text-xs text-stone-500">
              Most units covered first (ties broken by name). Not a route or
              safety recommendation.
            </p>
          </div>

          {item.allPointCoverages.length > 0 && (
            <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
              <span>Collection point:</span>
              <select
                aria-label={`Collection point for ${item.shelter.name}`}
                value={selectedPointId}
                onChange={(e) =>
                  setSelectedPointByReq((prev) => ({
                    ...prev,
                    [item.request.id]: e.target.value,
                  }))
                }
                className={`rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-900 ${focusRing}`}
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
                <tr className="border-b border-stone-200 text-stone-500">
                  <th className="py-1.5 pr-3 font-medium">Item</th>
                  <th className="py-1.5 pr-3 font-medium">Outstanding</th>
                  <th className="py-1.5 pr-3 font-medium">Available</th>
                  <th className="py-1.5 pr-3 font-medium">Suggested Cover</th>
                  <th className="py-1.5 font-medium">Shortage</th>
                </tr>
              </thead>
              <tbody className="tabular-nums divide-y divide-stone-200/70">
                {activeCoverage.items.map((line) => (
                  <tr key={line.itemType}>
                    <td className="py-2 pr-3 font-semibold capitalize text-stone-900">
                      {line.itemType}
                    </td>
                    <td className="py-2 pr-3 text-stone-700">
                      {line.outstanding}
                    </td>
                    <td className="py-2 pr-3 text-stone-700">
                      {line.availableAtPoint}
                    </td>
                    <td className="py-2 pr-3 font-semibold text-emerald-800">
                      {line.suggestedCover}
                    </td>
                    <td className="py-2 font-semibold text-rose-700">
                      {line.shortageAtPoint}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {activeCoverage.totalShortageUnits > 0 &&
              (() => {
                const splitPlan = calculateSplitCoveragePlan(
                  item.request,
                  activeCollectionPoints,
                  activeInventory,
                );
                if (splitPlan.legs.length <= 1) return null;
                return (
                  <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
                    <p className="font-semibold">
                      Multi-Point Split Coverage Suggestion (
                      {splitPlan.totalCoveredUnits} units across{" "}
                      {splitPlan.legs.length} points)
                    </p>
                    <ul className="mt-1 space-y-0.5 text-[11px] text-emerald-900">
                      {splitPlan.legs.map((leg, idx) => (
                        <li key={leg.collectionPoint.id}>
                          Leg {idx + 1}:{" "}
                          <strong>{leg.collectionPoint.name}</strong> —{" "}
                          {leg.items
                            .map((l) => `${l.quantity} ${l.itemType}`)
                            .join(", ")}
                        </li>
                      ))}
                    </ul>
                    {splitPlan.totalRemainingUncovered > 0 && (
                      <p className="mt-1 text-[11px] text-rose-800">
                        Remaining uncovered across all points:{" "}
                        {splitPlan.totalRemainingUncovered} units
                      </p>
                    )}
                  </div>
                );
              })()}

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
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-stone-600">
                        Claim qty:
                      </span>
                      {activeCoverage.items
                        .filter((l) => l.suggestedCover > 0)
                        .map((l) => (
                          <label
                            key={l.itemType}
                            className="flex items-center gap-1 text-stone-700"
                          >
                            <span className="capitalize">{l.itemType}</span>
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
                              className={`tabular-nums w-16 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs ${focusRing}`}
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
                      className={`btn-tactile rounded-xl bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50 ${focusRing}`}
                    >
                      {mode === "sample"
                        ? `Simulate Reserve (${customTotal} units)`
                        : `Reserve Pickup (${customTotal} units)`}
                    </button>
                  </div>
                );
              })()}
          </div>
        ) : (
          <p className="mt-3 text-xs text-stone-500">
            No collection points available yet.
          </p>
        )}
      </div>

      {/* Persisted Coordinator Review Warnings & Adjust Need Form */}
      <div className="mt-4 space-y-3">
        {Object.values(item.request.pendingNeedChanges ?? {}).map(
          (pending) =>
            pending && (
              <div
                key={pending.itemType}
                role="alert"
                className="rounded-xl border border-amber-400 bg-amber-50 p-3.5 text-xs text-amber-950"
              >
                <p className="font-bold">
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
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs"
          >
            <span className="font-medium text-stone-700">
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
                className={`rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs ${focusRing}`}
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
                className={`tabular-nums w-20 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs ${focusRing}`}
              />
              <button
                type="submit"
                disabled={submitting}
                className={`btn-tactile rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-900 hover:bg-stone-100 disabled:opacity-50 ${focusRing}`}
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
