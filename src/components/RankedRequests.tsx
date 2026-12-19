"use client";

import { useState } from "react";
import {
  calculateSplitCoveragePlan,
  filterCoverageItems,
} from "@/lib/coverage";
import type {
  ClaimLine,
  CollectionPoint,
  InventoryRecord,
  ItemType,
  RankedCoverageItem,
} from "@/lib/types";
import { RankedRequestCard } from "./RankedRequestCard";

interface Props {
  rankedItems: RankedCoverageItem[];
  mode: "sample" | "live";
  liveLoading: boolean;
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

export function RankedRequests({
  rankedItems,
  mode,
  liveLoading,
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
}: Props) {
  const [requestFilter, setRequestFilter] = useState<
    "all" | "urgent" | "review"
  >("all");
  const [requestSearch, setRequestSearch] = useState("");
  const [selectedPointByReq, setSelectedPointByReq] = useState<
    Record<string, string>
  >({});
  const [needAdjustItemByReq, setNeedAdjustItemByReq] = useState<
    Record<string, ItemType>
  >({});
  const [needAdjustQtyByReq, setNeedAdjustQtyByReq] = useState<
    Record<string, string>
  >({});
  const [customClaimQty, setCustomClaimQty] = useState<
    Record<string, Partial<Record<ItemType, string>>>
  >({});
  const visibleRankedItems = filterCoverageItems(
    rankedItems,
    requestFilter,
    requestSearch,
  );
  return (
    <section aria-label="Ranked shelter requests" className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight text-stone-900">
          Active Shelter Requests ({rankedItems.length})
        </h2>
        <p className="text-xs text-stone-500">
          Order: Urgent → Earliest needed-by → Oldest created
        </p>
        <label className="text-xs font-medium text-stone-700">
          <span className="sr-only">Search shelters or areas</span>
          <input
            type="search"
            value={requestSearch}
            onChange={(event) => setRequestSearch(event.target.value)}
            placeholder="Search shelters or areas"
            className={`w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm sm:w-56 ${focusRing}`}
          />
        </label>
        <label className="text-xs font-medium text-stone-700">
          Show{" "}
          <select
            aria-label="Filter shelter requests"
            value={requestFilter}
            onChange={(event) =>
              setRequestFilter(
                event.target.value as "all" | "urgent" | "review",
              )
            }
            className="rounded-lg border border-stone-300 bg-white px-2 py-1.5"
          >
            <option value="all">All requests</option>
            <option value="urgent">Urgent</option>
            <option value="review">Stale or past due</option>
          </select>
        </label>
      </div>

      {mode === "live" && liveLoading && (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-600 shadow-xs">
          Loading your organisation’s information...
        </div>
      )}

      {mode === "live" && !liveLoading && rankedItems.length === 0 && (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-stone-600">
          <p className="font-medium text-stone-900">
            There are no active shelter requests yet.
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Choose <strong>Add supplies or a request</strong> to get started, or
            switch to <strong>Try the demo</strong> to practise.
          </p>
        </div>
      )}

      {rankedItems.length > 0 && visibleRankedItems.length === 0 && (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-5 text-sm text-stone-600">
          <p>No requests match your search and filter.</p>
          <button
            type="button"
            onClick={() => {
              setRequestFilter("all");
              setRequestSearch("");
            }}
            className={`mt-2 font-semibold text-emerald-800 underline ${focusRing}`}
          >
            Clear filters
          </button>
        </div>
      )}
      {visibleRankedItems.map((item) => (
        <RankedRequestCard
          key={item.request.id}
          item={item}
          mode={mode}
          viewerRole={viewerRole}
          viewerSubject={viewerSubject}
          submitting={submitting}
          snapshotRecent={snapshotRecent}
          referenceNow={referenceNow}
          activeCollectionPoints={activeCollectionPoints}
          activeInventory={activeInventory}
          focusRing={focusRing}
          handleReconfirm={handleReconfirm}
          handleClaimCoverage={handleClaimCoverage}
          handleProposeNeedChange={handleProposeNeedChange}
          selectedPointByReq={selectedPointByReq}
          setSelectedPointByReq={setSelectedPointByReq}
          needAdjustItemByReq={needAdjustItemByReq}
          setNeedAdjustItemByReq={setNeedAdjustItemByReq}
          needAdjustQtyByReq={needAdjustQtyByReq}
          setNeedAdjustQtyByReq={setNeedAdjustQtyByReq}
          customClaimQty={customClaimQty}
          setCustomClaimQty={setCustomClaimQty}
        />
      ))}
    </section>
  );
}
