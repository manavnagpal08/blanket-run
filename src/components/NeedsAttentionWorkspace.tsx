"use client";

import { useMemo, useState } from "react";
import { isRequestStale } from "@/lib/coverage";
import { deliveryStatusLabel } from "@/lib/delivery-labels";
import type { ExceptionQueueItem } from "@/lib/exception-queue";
import type {
  ClaimStatus,
  InventoryRecord,
  ItemType,
  Shelter,
  ShelterRequest,
} from "@/lib/types";
import { getOutstandingQuantity } from "@/lib/validation";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  FileTextIcon,
  HourglassIcon,
  RefreshCwIcon,
  SparklesIcon,
} from "./Icons";

export interface ResolutionAuditEvent {
  at: string;
  actor: string;
  action: string;
  detail?: string;
}

type AttentionTab = "all" | "changed" | "unconfirmed" | "conflicts" | "resolved";

type AttentionRow =
  | {
      kind: "changed" | "conflict";
      id: string;
      request: ShelterRequest;
      shelterName: string;
      exception: ExceptionQueueItem;
      requestedSummary: Array<{ itemType: ItemType; qty: number }>;
      updatedSummary: Array<{ itemType: ItemType; qty: number }>;
      deltaUnits: number;
      direction: "reduced" | "increased" | "same";
    }
  | {
      kind: "unconfirmed";
      id: string;
      request: ShelterRequest;
      shelterName: string;
      hoursSinceConfirmed: number;
      requestedSummary: Array<{ itemType: ItemType; qty: number }>;
    };

interface Props {
  mode: "sample" | "live";
  requests: ShelterRequest[];
  shelters: Shelter[];
  inventory: InventoryRecord[];
  exceptionQueueItems: ExceptionQueueItem[];
  resolvedEvents: ResolutionAuditEvent[];
  referenceNow: Date;
  submitting: boolean;
  focusRing: string;
  formatDateTime: (iso: string, timeZone: string) => string;
  handleReconfirm: (requestId: string) => Promise<void>;
  handleTransitionClaim: (
    id: string,
    status: Exclude<ClaimStatus, "CLAIMED">,
  ) => Promise<void>;
  handleProposeNeedChange: (
    requestId: string,
    itemType: ItemType,
    quantity: string,
  ) => Promise<void>;
  handleWithdrawNeedChange: (
    requestId: string,
    itemType: ItemType,
  ) => Promise<void>;
  onOpenAllocationPlan: () => void;
}

function shortRequestCode(id: string): string {
  const cleaned = id.replace(/^req-(sample-)?/i, "");
  if (cleaned.length <= 10) return `#${cleaned.toUpperCase()}`;
  return `#${cleaned.slice(-6).toUpperCase()}`;
}

function formatQtyLines(items: Array<{ itemType: ItemType; qty: number }>) {
  return items.map((entry) => (
    <span key={entry.itemType} className="block capitalize">
      {entry.qty} {entry.itemType}
    </span>
  ));
}

function isSameCalendarDay(iso: string, ref: Date): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
}

function resolvedActionLabel(action: string): string {
  if (action === "REQUEST_RECONFIRMED") return "Reconfirmed";
  if (action === "REQUEST_QUANTITY_UPDATED") return "Quantity updated";
  if (action === "NEED_CHANGE_WITHDRAWN") return "Proposal withdrawn";
  return action.replace(/_/g, " ");
}

export function NeedsAttentionWorkspace({
  mode,
  requests,
  shelters,
  inventory,
  exceptionQueueItems,
  resolvedEvents,
  referenceNow,
  submitting,
  focusRing,
  formatDateTime,
  handleReconfirm,
  handleTransitionClaim,
  handleProposeNeedChange,
  handleWithdrawNeedChange,
  onOpenAllocationPlan,
}: Props) {
  const [activeTab, setActiveTab] = useState<AttentionTab>("all");
  const [selectedRowId, setSelectedRowId] = useState<string>("");

  const shelterMap = useMemo(
    () => new Map(shelters.map((s) => [s.id, s])),
    [shelters],
  );

  const availableByItem = useMemo(() => {
    const totals: Record<ItemType, number> = { blankets: 0, jackets: 0 };
    for (const inv of inventory) {
      totals[inv.itemType] += inv.available;
    }
    return totals;
  }, [inventory]);

  // Real changed & conflict rows from pendingNeedChanges
  const { changedRows, conflictRows } = useMemo(() => {
    const changed: AttentionRow[] = [];
    const conflicts: AttentionRow[] = [];
    for (const ex of exceptionQueueItems) {
      const requestedSummary = ex.request.items.map((l) => ({
        itemType: l.itemType,
        qty: l.requested,
      }));
      const updatedSummary = ex.request.items.map((l) => ({
        itemType: l.itemType,
        qty:
          l.itemType === ex.pending.itemType
            ? ex.pending.proposedRequested
            : l.requested,
      }));
      const deltaUnits = ex.pending.proposedRequested - ex.currentRequested;
      const direction: "reduced" | "increased" | "same" =
        deltaUnits < 0 ? "reduced" : deltaUnits > 0 ? "increased" : "same";
      const row: AttentionRow = {
        kind: ex.pending.hasPickedUpClaim ? "conflict" : "changed",
        id: `ex:${ex.request.id}:${ex.pending.itemType}`,
        request: ex.request,
        shelterName:
          ex.shelter?.name ??
          shelterMap.get(ex.request.shelterId)?.name ??
          ex.request.shelterId,
        exception: ex,
        requestedSummary,
        updatedSummary,
        deltaUnits,
        direction,
      };
      if (row.kind === "conflict") {
        conflicts.push(row);
      } else {
        changed.push(row);
      }
    }
    return { changedRows: changed, conflictRows: conflicts };
  }, [exceptionQueueItems, shelterMap]);

  // Real unconfirmed/stale requests (>24h unconfirmed with outstanding demand)
  const unconfirmedRows = useMemo<AttentionRow[]>(() => {
    return requests
      .filter((req) => req.items.some((l) => getOutstandingQuantity(l) > 0))
      .map((req) => {
        const stale = isRequestStale(req.lastConfirmedAt, referenceNow);
        if (!stale.isStale) return null;
        return {
          kind: "unconfirmed" as const,
          id: `stale:${req.id}`,
          request: req,
          shelterName: shelterMap.get(req.shelterId)?.name ?? req.shelterId,
          hoursSinceConfirmed: stale.hoursSinceConfirmed,
          requestedSummary: req.items.map((l) => ({
            itemType: l.itemType,
            qty: l.requested,
          })),
        };
      })
      .filter((row): row is Extract<AttentionRow, { kind: "unconfirmed" }> => Boolean(row));
  }, [requests, referenceNow, shelterMap]);

  const allOpenRows = useMemo(
    () => [...changedRows, ...conflictRows, ...unconfirmedRows],
    [changedRows, conflictRows, unconfirmedRows],
  );

  const visibleRows = useMemo(() => {
    if (activeTab === "changed") return changedRows;
    if (activeTab === "conflicts") return conflictRows;
    if (activeTab === "unconfirmed") return unconfirmedRows;
    return allOpenRows;
  }, [activeTab, changedRows, conflictRows, unconfirmedRows, allOpenRows]);

  const resolvedTodayCount = useMemo(
    () =>
      resolvedEvents.filter((event) => isSameCalendarDay(event.at, referenceNow))
        .length,
    [resolvedEvents, referenceNow],
  );

  const selectedRow = useMemo(() => {
    if (activeTab === "resolved") return null;
    return (
      visibleRows.find((r) => r.id === selectedRowId) ??
      visibleRows[0] ??
      allOpenRows[0] ??
      null
    );
  }, [activeTab, visibleRows, selectedRowId, allOpenRows]);

  const tabs: Array<{ id: AttentionTab; label: string; count: number }> = [
    { id: "all", label: "All", count: allOpenRows.length },
    { id: "changed", label: "Changed requests", count: changedRows.length },
    { id: "unconfirmed", label: "Unconfirmed", count: unconfirmedRows.length },
    { id: "conflicts", label: "Conflicts", count: conflictRows.length },
    { id: "resolved", label: "Resolved", count: resolvedEvents.length },
  ];

  // Intelligent recommendation computed from real state
  const recommendation = useMemo(() => {
    if (!selectedRow) {
      return {
        message: "All requests are currently confirmed with no pending changes or conflicts.",
        canApply: false,
        applyLabel: "Apply Update",
        onApply: null as (() => Promise<void>) | null,
      };
    }

    if (selectedRow.kind === "unconfirmed") {
      return {
        message: `Confirm that ${selectedRow.shelterName} still needs ${selectedRow.requestedSummary.map((l) => `${l.qty} ${l.itemType}`).join(" and ")} (last confirmed ${Math.floor(selectedRow.hoursSinceConfirmed)}h ago).`,
        canApply: true,
        applyLabel: "Apply Update",
        onApply: () => handleReconfirm(selectedRow.request.id),
      };
    }

    const ex = selectedRow.exception;
    const committed = ex.reserved + ex.fulfilled;
    const absDelta = Math.abs(selectedRow.deltaUnits);

    if (ex.pending.proposedRequested >= committed) {
      const avail = availableByItem[ex.pending.itemType] ?? 0;
      const msg =
        selectedRow.direction === "reduced"
          ? `Update allocation to ${ex.pending.proposedRequested} ${ex.pending.itemType} and release ${absDelta} ${ex.pending.itemType} from unreserved demand.`
          : `Increase ${ex.pending.itemType} request by ${absDelta} (${avail} currently available at collection points).`;
      return {
        message: msg,
        canApply: true,
        applyLabel: "Apply Update",
        onApply: () =>
          handleProposeNeedChange(
            ex.request.id,
            ex.pending.itemType,
            String(ex.pending.proposedRequested),
          ),
      };
    }

    if (ex.pending.hasPickedUpClaim) {
      return {
        message: `Cannot apply automatically: ${committed} ${ex.pending.itemType} already committed (including PICKED_UP stock). Coordinate manually with the assigned volunteer or withdraw the proposal.`,
        canApply: false,
        applyLabel: "Apply Update",
        onApply: null,
      };
    }

    const blockingQty = committed - ex.pending.proposedRequested;
    return {
      message: `Release at least ${blockingQty} ${ex.pending.itemType} from active scheduled pickup(s) below, then apply the updated requirement (${ex.currentRequested} → ${ex.pending.proposedRequested}).`,
      canApply: true,
      applyLabel: "Apply Update",
      onApply: () =>
        handleProposeNeedChange(
          ex.request.id,
          ex.pending.itemType,
          String(ex.pending.proposedRequested),
        ),
    };
  }, [
    selectedRow,
    availableByItem,
    handleReconfirm,
    handleProposeNeedChange,
  ]);

  return (
    <section
      aria-label="Requests that need attention"
      className="space-y-4"
    >
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_316px]">
        {/* Left Main Area */}
        <div className="min-w-0 space-y-4">
          {/* Header Row */}
          <header className="px-0.5 pt-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#166534]">
              Blanket Run
            </p>
            <h1 className="display-heading mt-0.5 text-[28px] font-bold tracking-tight text-stone-900 sm:text-[32px]">
              Needs attention
            </h1>
            <p className="mt-1 text-sm text-stone-600">
              Review changed or unconfirmed requests before taking action.
            </p>
          </header>

          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="flex items-center gap-3 rounded-2xl border border-[#cfe4d1] bg-[#edf7ee] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#daf0dd] text-[#15803d] ring-1 ring-[#c3e4c7]">
                <RefreshCwIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-stone-700">Changed requests</p>
                <p className="mt-0.5 text-2xl font-bold leading-none tabular-nums text-stone-900">
                  {changedRows.length}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-[#efe0a6] bg-[#fef7df] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#faeab6] text-[#b45309] ring-1 ring-[#ebd48c]">
                <HourglassIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-stone-700">Unconfirmed</p>
                <p className="mt-0.5 text-2xl font-bold leading-none tabular-nums text-stone-900">
                  {unconfirmedRows.length}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-[#e9dddd] bg-[#faf6f6] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fae2e2] text-[#b91c1c] ring-1 ring-[#f2cccc]">
                <AlertCircleIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-stone-700">Conflicts</p>
                <p className="mt-0.5 text-2xl font-bold leading-none tabular-nums text-stone-900">
                  {conflictRows.length}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-[#d6e7d8] bg-[#f1f8f2] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e0f1e2] text-[#166534] ring-1 ring-[#c9e3cc]">
                <CheckCircleIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-stone-700">Resolved today</p>
                <p className="mt-0.5 text-2xl font-bold leading-none tabular-nums text-stone-900">
                  {resolvedTodayCount}
                </p>
              </div>
            </div>
          </div>

          {/* Filter Tabs Bar */}
          <div
            role="tablist"
            aria-label="Filter attention items"
            className="flex items-center gap-1 overflow-x-auto rounded-2xl border border-[#e2eae0] bg-white px-2 pt-1 shadow-[0_1px_2px_rgba(20,40,25,0.02)]"
          >
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`shrink-0 border-b-[3px] px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? "border-[#16803c] text-stone-900"
                      : "border-transparent text-stone-600 hover:text-stone-900"
                  } ${focusRing}`}
                >
                  {tab.label}{" "}
                  <span className="tabular-nums text-stone-500">({tab.count})</span>
                </button>
              );
            })}
          </div>

          {/* Table Card */}
          <div className="overflow-hidden rounded-2xl border border-[#dfe8de] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            {activeTab === "resolved" ? (
              resolvedEvents.length === 0 ? (
                <div className="p-8 text-center text-xs text-stone-600">
                  <p className="font-semibold text-stone-900">No resolved items recorded yet.</p>
                  <p className="mt-1 text-stone-500">
                    Reconfirmations, applied updates, and withdrawn proposals appear here.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#e9eee8] bg-[#fcfdfb] text-[11px] font-semibold text-stone-600">
                        <th className="px-4 py-3">Action</th>
                        <th className="px-3 py-3">Detail</th>
                        <th className="px-3 py-3">Actor</th>
                        <th className="px-3 py-3">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#edf1ec]">
                      {resolvedEvents.map((event, idx) => (
                        <tr key={`${event.at}-${idx}`} className="hover:bg-[#f8fbf8]">
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#dcf5e1] px-2.5 py-0.5 text-[11px] font-semibold text-[#166534] ring-1 ring-[#b8e2c1]">
                              <CheckCircleIcon className="h-3.5 w-3.5" />
                              {resolvedActionLabel(event.action)}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-stone-700">
                            {event.detail ?? "—"}
                          </td>
                          <td className="px-3 py-3 text-stone-600">{event.actor}</td>
                          <td className="px-3 py-3 tabular-nums text-stone-500">
                            {formatDateTime(event.at, "Asia/Kolkata")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : visibleRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-stone-600">
                <p className="font-semibold text-stone-900">
                  There are no requests waiting for review in this tab.
                </p>
                <p className="mt-1 text-stone-500">
                  Changed requirements, stock conflicts, and stale (&gt;24h) requests appear automatically.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#e9eee8] bg-[#fcfdfb] text-[11px] font-semibold text-stone-600">
                      <th className="px-4 py-3">Request / Shelter</th>
                      <th className="px-3 py-3">Change / Issue</th>
                      <th className="px-3 py-3">Requested</th>
                      <th className="px-3 py-3">Updated</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="w-9 px-3 py-3" aria-label="Select row" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#edf1ec]">
                    {visibleRows.map((row) => {
                      const isSelected = selectedRow?.id === row.id;
                      const isReduced = row.kind !== "unconfirmed" && row.direction === "reduced";
                      const isIncreased = row.kind !== "unconfirmed" && row.direction === "increased";

                      return (
                        <tr
                          key={row.id}
                          onClick={() => setSelectedRowId(row.id)}
                          aria-selected={isSelected}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? "border-l-[3px] border-l-[#15803d] bg-[#f2f9f3]"
                              : "border-l-[3px] border-l-transparent hover:bg-[#f8fbf8]"
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="font-bold tabular-nums text-stone-900">
                              {shortRequestCode(row.request.id)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-stone-600">
                              {row.shelterName}
                            </p>
                          </td>

                          <td className="px-3 py-3">
                            {row.kind === "conflict" ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fce6e6] px-2.5 py-1 text-[11px] font-semibold text-[#991b1b] ring-1 ring-[#f4c7c7]">
                                <AlertCircleIcon className="h-3.5 w-3.5" />
                                Stock conflict
                              </span>
                            ) : row.kind === "unconfirmed" ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fef2c2] px-2.5 py-1 text-[11px] font-semibold text-[#854d0e] ring-1 ring-[#eed889]">
                                <HourglassIcon className="h-3.5 w-3.5" />
                                Pending confirmation
                              </span>
                            ) : isIncreased ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#dcf5e1] px-2.5 py-1 text-[11px] font-semibold text-[#166534] ring-1 ring-[#b8e2c1]">
                                <ArrowUpIcon className="h-3.5 w-3.5" />
                                Requirement increased
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fef2c2] px-2.5 py-1 text-[11px] font-semibold text-[#854d0e] ring-1 ring-[#eed889]">
                                <RefreshCwIcon className="h-3.5 w-3.5" />
                                {isReduced ? "Requirement reduced" : "Requirement changed"}
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-3 font-medium tabular-nums text-stone-800">
                            {formatQtyLines(row.requestedSummary)}
                          </td>

                          <td className="px-3 py-3 font-medium tabular-nums text-stone-800">
                            {row.kind === "unconfirmed"
                              ? "—"
                              : formatQtyLines(row.updatedSummary)}
                          </td>

                          <td className="px-3 py-3">
                            {row.kind === "conflict" ? (
                              <span className="inline-flex rounded-full bg-[#fce6e6] px-2.5 py-0.5 text-[11px] font-semibold text-[#991b1b] ring-1 ring-[#f4c7c7]">
                                Conflict
                              </span>
                            ) : row.kind === "unconfirmed" ? (
                              <span className="inline-flex rounded-full bg-[#fef2c2] px-2.5 py-0.5 text-[11px] font-semibold text-[#854d0e] ring-1 ring-[#eed889]">
                                Awaiting response
                              </span>
                            ) : isIncreased ? (
                              <span className="inline-flex rounded-full bg-[#dcf5e1] px-2.5 py-0.5 text-[11px] font-semibold text-[#166534] ring-1 ring-[#b8e2c1]">
                                Needs allocation
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full bg-[#fef2c2] px-2.5 py-0.5 text-[11px] font-semibold text-[#854d0e] ring-1 ring-[#eed889]">
                                Needs review
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-3 text-right">
                            <ChevronRightIcon className="inline-block h-4 w-4 text-stone-400" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Affected Claims & Resolution Controls for Selected Changed/Conflict Item */}
          {selectedRow && selectedRow.kind !== "unconfirmed" && (
            <div className="rounded-2xl border border-[#e6d18a] bg-[#fef9e8] p-4 text-xs shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-stone-900">
                  Resolution Controls · {selectedRow.shelterName} (
                  <span className="capitalize">{selectedRow.exception.pending.itemType}</span>)
                </p>
                <span className="rounded-full bg-[#faeab6] px-2.5 py-0.5 text-[11px] font-semibold text-[#705309]">
                  {selectedRow.exception.affectedClaims.length} affected active pickup(s)
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 tabular-nums sm:grid-cols-4">
                <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-[#eee2b8]">
                  <span className="text-[11px] text-stone-500">Current Need</span>
                  <p className="font-bold text-stone-900">
                    {selectedRow.exception.currentRequested}
                  </p>
                </div>
                <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-[#eee2b8]">
                  <span className="text-[11px] text-stone-500">Proposed Need</span>
                  <p className="font-bold text-[#b91c1c]">
                    {selectedRow.exception.pending.proposedRequested}
                  </p>
                </div>
                <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-[#eee2b8]">
                  <span className="text-[11px] text-stone-500">Reserved</span>
                  <p className="font-bold text-[#b45309]">
                    {selectedRow.exception.reserved}
                  </p>
                </div>
                <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-[#eee2b8]">
                  <span className="text-[11px] text-stone-500">Fulfilled</span>
                  <p className="font-bold text-[#166534]">
                    {selectedRow.exception.fulfilled}
                  </p>
                </div>
              </div>

              {selectedRow.exception.affectedClaims.length > 0 && (
                <div className="mt-3 space-y-2">
                  {selectedRow.exception.affectedClaims.map((claim) => {
                    const qty =
                      claim.lines.find(
                        (l) => l.itemType === selectedRow.exception.pending.itemType,
                      )?.quantity ?? 0;
                    return (
                      <div
                        key={claim.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e6e0cc] bg-white px-3 py-2.5"
                      >
                        <div>
                          <span className="font-bold text-stone-900">
                            {claim.volunteerLabel}
                          </span>{" "}
                          · {qty} {selectedRow.exception.pending.itemType} ·{" "}
                          <span className="font-semibold">
                            {deliveryStatusLabel(claim.status)}
                          </span>
                          {claim.status === "CLAIMED" ? (
                            <p className="mt-0.5 text-[11px] text-stone-600">
                              Cancelling releases {qty} {selectedRow.exception.pending.itemType} back to stock so the reduced need can apply.
                            </p>
                          ) : (
                            <p className="mt-0.5 text-[11px] text-[#991b1b]">
                              Manual coordination required: no automatic cancellation, rerouting, or notification was sent.
                            </p>
                          )}
                        </div>
                        {claim.status === "CLAIMED" && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              void handleTransitionClaim(claim.id, "CANCELLED")
                            }
                            className={`btn-tactile rounded-full border border-[#f2c4c4] bg-[#fdf2f2] px-3 py-1 text-xs font-semibold text-[#991b1b] hover:bg-[#fce5e5] disabled:opacity-50 ${focusRing}`}
                          >
                            Cancel Claim to Release
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2 border-t border-[#ebd99f] pt-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    void handleProposeNeedChange(
                      selectedRow.request.id,
                      selectedRow.exception.pending.itemType,
                      String(selectedRow.exception.pending.proposedRequested),
                    )
                  }
                  className={`btn-tactile rounded-full bg-[#0d5b34] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#094728] disabled:opacity-50 ${focusRing}`}
                >
                  Retry Proposed Reduction ({selectedRow.exception.currentRequested} →{" "}
                  {selectedRow.exception.pending.proposedRequested})
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    void handleWithdrawNeedChange(
                      selectedRow.request.id,
                      selectedRow.exception.pending.itemType,
                    )
                  }
                  className={`btn-tactile rounded-full border border-stone-300 bg-white px-4 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50 ${focusRing}`}
                >
                  Withdraw Proposal
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Rail */}
        <aside className="space-y-4" aria-label="Request details and recommended action">
          {/* 1. Request Details Card */}
          <section className="overflow-hidden rounded-2xl border border-[#e9e3c6] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center gap-2 border-b border-[#efe2b0] bg-[#fef7df] px-4 py-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#faeab6] text-[#a16207]">
                <FileTextIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-bold text-stone-900">Request Details</h2>
            </div>

            {!selectedRow ? (
              <div className="p-4 text-xs text-stone-500">
                Select a request from the table to inspect original vs. updated quantities and its review reason.
              </div>
            ) : (
              <div className="space-y-3.5 p-4 text-xs">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-base font-bold tabular-nums text-stone-900">
                      {shortRequestCode(selectedRow.request.id)}
                    </p>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        selectedRow.kind === "conflict"
                          ? "bg-[#fce6e6] text-[#991b1b] ring-1 ring-[#f4c7c7]"
                          : selectedRow.kind === "unconfirmed"
                            ? "bg-[#fef2c2] text-[#854d0e] ring-1 ring-[#eed889]"
                            : "bg-[#fef2c2] text-[#854d0e] ring-1 ring-[#eed889]"
                      }`}
                    >
                      {selectedRow.kind === "conflict"
                        ? "Conflict"
                        : selectedRow.kind === "unconfirmed"
                          ? "Unconfirmed"
                          : "Changed request"}
                    </span>
                  </div>
                  <p className="mt-0.5 font-medium text-stone-600">
                    {selectedRow.shelterName}
                  </p>
                </div>

                {/* Original -> Updated Comparison Box */}
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                  <div className="rounded-xl border border-[#e7ece5] bg-[#f8faf7] p-3">
                    <p className="text-[11px] font-medium text-stone-500">Original</p>
                    <div className="mt-1 space-y-0.5 font-bold tabular-nums text-stone-900">
                      {formatQtyLines(selectedRow.requestedSummary)}
                    </div>
                  </div>
                  <ArrowRightIcon className="h-4 w-4 text-stone-400" />
                  <div
                    className={`rounded-xl border p-3 ${
                      selectedRow.kind === "unconfirmed"
                        ? "border-[#e7ece5] bg-[#f8faf7]"
                        : "border-[#cde4d0] bg-[#eef7ef]"
                    }`}
                  >
                    <p
                      className={`text-[11px] font-semibold ${
                        selectedRow.kind === "unconfirmed"
                          ? "text-stone-500"
                          : "text-[#15803d]"
                      }`}
                    >
                      Updated
                    </p>
                    <div className="mt-1 space-y-0.5 font-bold tabular-nums text-stone-900">
                      {selectedRow.kind === "unconfirmed" ? (
                        <span className="text-stone-500">Unconfirmed</span>
                      ) : (
                        formatQtyLines(selectedRow.updatedSummary)
                      )}
                    </div>
                  </div>
                </div>

                {/* Reason */}
                <div className="border-t border-[#edf1ec] pt-3">
                  <p className="font-bold text-stone-900">Reason</p>
                  <p className="mt-1 leading-relaxed text-stone-600">
                    {selectedRow.kind === "unconfirmed"
                      ? `Last confirmed ${formatDateTime(selectedRow.request.lastConfirmedAt, selectedRow.request.timezone)} by ${selectedRow.request.lastConfirmedBy} (${Math.floor(selectedRow.hoursSinceConfirmed)}h ago, exceeding the 24h confirmation threshold).`
                      : selectedRow.exception.pending.reason}
                  </p>
                  {selectedRow.request.notes && (
                    <p className="mt-1.5 text-[11px] text-stone-500">
                      Request note: {selectedRow.request.notes}
                    </p>
                  )}
                  {mode === "sample" && selectedRow.kind === "unconfirmed" && (
                    <p className="mt-1.5 text-[11px] text-[#854d0e]">
                      Practice mode: reconfirming updates the in-memory timestamp only.
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 2. Recommended Action Card */}
          <section className="overflow-hidden rounded-2xl border border-[#d7e8d9] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center gap-2 border-b border-[#cfe4d1] bg-[#edf7ee] px-4 py-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#daf0dd] text-[#15803d]">
                <SparklesIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-bold text-stone-900">Recommended Action</h2>
            </div>

            <div className="space-y-3 p-4 text-xs">
              <p className="leading-relaxed text-stone-700">
                {recommendation.message}
              </p>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={submitting || !recommendation.canApply || !recommendation.onApply}
                  onClick={() => {
                    if (recommendation.onApply) void recommendation.onApply();
                  }}
                  className={`btn-tactile flex w-full items-center justify-center gap-1.5 rounded-full bg-[#0d5b34] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#094728] disabled:opacity-50 ${focusRing}`}
                >
                  <span>{recommendation.applyLabel}</span>
                  <ArrowRightIcon className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={onOpenAllocationPlan}
                  className={`btn-tactile flex w-full items-center justify-center rounded-full border border-[#d2ddd1] bg-white px-4 py-2.5 text-xs font-semibold text-stone-900 hover:bg-[#f6faf6] ${focusRing}`}
                >
                  View Allocation Plan
                </button>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </section>
  );
}
