"use client";

import { useState } from "react";
import { filterCoverageItems } from "@/lib/coverage";
import type {
  ClaimLine,
  CollectionPoint,
  InventoryRecord,
  ItemType,
  RankedCoverageItem,
} from "@/lib/types";
import { getOutstandingQuantity } from "@/lib/validation";
import {
  BlanketStackIcon,
  ChevronRightIcon,
  JacketIcon,
  SearchIcon,
} from "./Icons";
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
  const [selectedRequestId, setSelectedRequestId] = useState<string>("");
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

  const selectedItem =
    visibleRankedItems.find((item) => item.request.id === selectedRequestId) ??
    visibleRankedItems[0] ??
    null;

  return (
    <section aria-label="Ranked shelter requests" className="mt-3.5">
      {mode === "live" && liveLoading && (
        <div className="rounded-2xl border border-[#dce6da] bg-white p-6 text-sm text-stone-600 shadow-xs">
          Loading your organisation’s information...
        </div>
      )}

      {mode === "live" && !liveLoading && rankedItems.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[#c7d8c8] bg-white p-6 text-sm text-stone-600">
          <p className="font-semibold text-stone-900">
            There are no active shelter requests yet.
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Choose <strong>Add supplies or a request</strong> to get started, or
            switch to <strong>Try the demo</strong> to practise.
          </p>
        </div>
      )}

      {!(mode === "live" && liveLoading) &&
        !(mode === "live" && rankedItems.length === 0) && (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[296px_minmax(0,1fr)] xl:grid-cols-[308px_minmax(0,1fr)]">
            {/* Left List: Active Shelter Requests */}
            <div className="rounded-2xl border border-[#dce6da] bg-white p-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <h2 className="text-[15px] font-bold tracking-tight text-stone-900">
                  Active Shelter Requests ({rankedItems.length})
                </h2>
              </div>

              {/* Filter & Search Controls */}
              <div className="mt-2.5 space-y-2">
                <div className="flex items-center gap-2">
                  <label className="w-full text-[11px] font-medium text-stone-600">
                    <span className="sr-only">Filter shelter requests</span>
                    <select
                      aria-label="Filter shelter requests"
                      value={requestFilter}
                      onChange={(event) =>
                        setRequestFilter(
                          event.target.value as "all" | "urgent" | "review",
                        )
                      }
                      className={`w-full rounded-xl border border-[#d8e1d7] bg-[#f8faf7] px-2.5 py-1.5 text-xs font-semibold text-stone-800 ${focusRing}`}
                    >
                      <option value="all">Priority: Urgent → Normal (All)</option>
                      <option value="urgent">Urgent only</option>
                      <option value="review">Stale or past due</option>
                    </select>
                  </label>
                </div>

                <label className="relative block">
                  <span className="sr-only">Search shelters or areas</span>
                  <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                  <input
                    type="search"
                    value={requestSearch}
                    onChange={(event) => setRequestSearch(event.target.value)}
                    placeholder="Search shelters or areas"
                    className={`w-full rounded-xl border border-[#dce4da] bg-white py-1.5 pl-8 pr-3 text-xs text-stone-900 placeholder:text-stone-400 ${focusRing}`}
                  />
                </label>
              </div>

              {/* Selectable Request Cards */}
              {rankedItems.length > 0 && visibleRankedItems.length === 0 ? (
                <div className="mt-3 rounded-xl border border-dashed border-[#d2ddd1] bg-[#fafcf9] p-4 text-xs text-stone-600">
                  <p>No requests match your search and filter.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setRequestFilter("all");
                      setRequestSearch("");
                    }}
                    className={`mt-2 font-semibold text-[#166534] underline ${focusRing}`}
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                <ul className="mt-3 space-y-2.5" role="list" aria-label="Shelter request list">
                  {visibleRankedItems.map((item) => {
                    const isSelected = selectedItem?.request.id === item.request.id;
                    const blanketLine = item.request.items.find(
                      (l) => l.itemType === "blankets",
                    );
                    const jacketLine = item.request.items.find(
                      (l) => l.itemType === "jackets",
                    );
                    const outBlankets = blanketLine
                      ? Math.max(0, getOutstandingQuantity(blanketLine))
                      : 0;
                    const outJackets = jacketLine
                      ? Math.max(0, getOutstandingQuantity(jacketLine))
                      : 0;

                    const badgeStyle =
                      item.request.priority === "urgent"
                        ? item.isStale
                          ? "bg-[#fef0c7] text-[#92400e]"
                          : "bg-[#fde4e4] text-[#991b1b]"
                        : "bg-[#dcf5e1] text-[#166534]";

                    return (
                      <li key={item.request.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedRequestId(item.request.id)}
                          aria-pressed={isSelected}
                          className={`group flex w-full items-center gap-2.5 rounded-xl border px-3 py-3 text-left transition-all ${
                            isSelected
                              ? "border-[#2a9c4e] bg-[#eef7ef] shadow-[0_1px_4px_rgba(22,128,60,0.12)] ring-1 ring-[#2a9c4e]/25"
                              : "border-[#e4eae2] bg-white hover:border-[#bdd4bf] hover:bg-[#f8fbf8]"
                          } ${focusRing}`}
                        >
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                              isSelected
                                ? "bg-[#198743] text-white"
                                : "bg-[#e7ebe5] text-stone-700"
                            }`}
                          >
                            {item.rank}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-bold leading-snug text-stone-900">
                                {item.shelter.name}
                              </p>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeStyle}`}
                              >
                                {item.request.priority === "urgent"
                                  ? "Urgent"
                                  : "Normal"}
                              </span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-medium tabular-nums text-stone-700">
                              <span className="inline-flex items-center gap-1">
                                <BlanketStackIcon className="h-3.5 w-3.5 text-[#15803d]" />
                                {outBlankets} Blankets
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <JacketIcon className="h-3.5 w-3.5 text-[#15803d]" />
                                {outJackets} Jackets
                              </span>
                            </div>
                          </div>

                          <ChevronRightIcon
                            className={`h-4 w-4 shrink-0 transition-transform ${
                              isSelected
                                ? "text-[#166534] translate-x-0.5"
                                : "text-stone-400 group-hover:text-stone-600"
                            }`}
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Right Detail Panel: Selected Shelter */}
            <div className="min-w-0">
              {selectedItem ? (
                <RankedRequestCard
                  key={selectedItem.request.id}
                  item={selectedItem}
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
              ) : (
                <div className="rounded-2xl border border-dashed border-[#d2ddd1] bg-white p-8 text-center text-xs text-stone-500">
                  Select an active shelter request on the left to view allocation details.
                </div>
              )}
            </div>
          </div>
        )}
    </section>
  );
}
