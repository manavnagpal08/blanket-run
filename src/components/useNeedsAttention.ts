"use client";

import { useMemo, useState } from "react";
import { isRequestStale } from "@/lib/coverage";
import { getOutstandingQuantity } from "@/lib/validation";
import type { ExceptionQueueItem } from "@/lib/exception-queue";
import type { ItemType, ShelterRequest } from "@/lib/types";
import type { NeedsAttentionProps } from "./NeedsAttentionWorkspace";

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

function isSameCalendarDay(iso: string, ref: Date): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
}

export function useNeedsAttention({ requests, shelters, inventory, exceptionQueueItems, resolvedEvents, referenceNow, handleReconfirm, handleProposeNeedChange }: NeedsAttentionProps) {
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

  return { activeTab, setActiveTab, setSelectedRowId, changedRows, conflictRows, unconfirmedRows, allOpenRows, visibleRows, resolvedTodayCount, selectedRow, tabs, recommendation };
}
