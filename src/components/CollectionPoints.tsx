"use client";

import { useMemo, useState, type FormEvent } from "react";
import type {
  Claim,
  CollectionPoint,
  InventoryRecord,
  ItemType,
} from "@/lib/types";
import {
  ArrowLeftRightIcon,
  BellIcon,
  BlanketStackIcon,
  BookmarkIcon,
  BuildingIcon,
  CheckCircleIcon,
  ClipboardListIcon,
  JacketIcon,
  LayersIcon,
  MapPinIcon,
  MoreVerticalIcon,
  PackageIcon,
  PlusIcon,
  XIcon,
  ZapIcon,
} from "./Icons";

export interface StockHistoryEvent {
  at: string;
  actor: string;
  action: string;
  detail?: string;
}

type ActiveModal = "add_point" | "update_stock" | "transfer" | "history" | null;
type UpdateMode = "add" | "write_off";

const LOW_STOCK_THRESHOLD = 5;

export interface CollectionPointsProps {
  mode?: "sample" | "live";
  points: CollectionPoint[];
  inventory: InventoryRecord[];
  claims?: Claim[];
  auditEvents?: StockHistoryEvent[];
  canAdd: boolean;
  submitting?: boolean;
  focusRing?: string;
  onAdd: () => void;
  onCreatePoint?: (input: { name: string; areaLabel: string }) => Promise<boolean>;
  onAddStock?: (input: {
    collectionPointId: string;
    itemType: ItemType;
    quantityDelta: number;
    conditionNote?: string;
  }) => Promise<boolean>;
  onWriteOffStock?: (input: {
    collectionPointId: string;
    itemType: ItemType;
    quantity: number;
    reason: string;
  }) => Promise<boolean>;
  onTransferStock?: (input: {
    fromPointId: string;
    toPointId: string;
    itemType: ItemType;
    quantity: number;
  }) => Promise<boolean>;
  onOpenTonightsNeeds?: () => void;
}

export function CollectionPoints({
  mode = "live",
  points,
  inventory,
  claims = [],
  auditEvents = [],
  canAdd,
  submitting = false,
  focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700",
  onAdd,
  onCreatePoint,
  onAddStock,
  onWriteOffStock,
  onTransferStock,
  onOpenTonightsNeeds,
}: CollectionPointsProps) {
  const [openMenuPointId, setOpenMenuPointId] = useState<string | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Add Collection Point form state
  const [newPointName, setNewPointName] = useState("");
  const [newPointArea, setNewPointArea] = useState("");

  // Update Stock form state
  const [updateMode, setUpdateMode] = useState<UpdateMode>("add");
  const [updatePointId, setUpdatePointId] = useState("");
  const [updateItemType, setUpdateItemType] = useState<ItemType>("blankets");
  const [updateQty, setUpdateQty] = useState("10");
  const [updateNote, setUpdateNote] = useState("");

  // Transfer Stock form state
  const [transferFromId, setTransferFromId] = useState("");
  const [transferToId, setTransferToId] = useState("");
  const [transferItemType, setTransferItemType] = useState<ItemType>("blankets");
  const [transferQty, setTransferQty] = useState("1");

  // History modal filter state
  const [historyPointId, setHistoryPointId] = useState<string>("all");

  const totals = useMemo(() => {
    let available = 0;
    let reserved = 0;
    let delivered = 0;
    let writtenOff = 0;
    for (const inv of inventory) {
      available += inv.available;
      reserved += inv.reserved;
      delivered += inv.delivered;
      writtenOff += inv.writtenOff ?? 0;
    }
    const activeTotal = available + reserved + delivered;
    const pct = (value: number) =>
      activeTotal > 0 ? Math.round((value / activeTotal) * 100) : 0;
    return {
      available,
      reserved,
      delivered,
      writtenOff,
      activeTotal,
      availPct: pct(available),
      resPct: pct(reserved),
      delPct: pct(delivered),
    };
  }, [inventory]);

  const pointSummaries = useMemo(() => {
    return points.map((point) => {
      const blankets = inventory.find(
        (r) => r.collectionPointId === point.id && r.itemType === "blankets",
      );
      const jackets = inventory.find(
        (r) => r.collectionPointId === point.id && r.itemType === "jackets",
      );
      const available = (blankets?.available ?? 0) + (jackets?.available ?? 0);
      const reserved = (blankets?.reserved ?? 0) + (jackets?.reserved ?? 0);
      const delivered = (blankets?.delivered ?? 0) + (jackets?.delivered ?? 0);
      const writtenOff = (blankets?.writtenOff ?? 0) + (jackets?.writtenOff ?? 0);
      const total = available + reserved + delivered;
      const availPct = total > 0 ? Math.round((available / total) * 100) : 0;
      const resPct = total > 0 ? Math.round((reserved / total) * 100) : 0;
      const delPct = total > 0 ? Math.max(0, 100 - availPct - resPct) : 0;
      const activePoolPct = total > 0 ? Math.round(((available + reserved) / total) * 100) : 0;
      return {
        point,
        blankets,
        jackets,
        available,
        reserved,
        delivered,
        writtenOff,
        total,
        availPct,
        resPct,
        delPct,
        activePoolPct,
      };
    });
  }, [points, inventory]);

  const lowStockAlerts = useMemo(() => {
    const alerts: Array<{
      pointId: string;
      pointName: string;
      itemType: ItemType;
      available: number;
    }> = [];
    for (const summary of pointSummaries) {
      for (const itemType of ["blankets", "jackets"] as const) {
        const rec = itemType === "blankets" ? summary.blankets : summary.jackets;
        const available = rec?.available ?? 0;
        if (available <= LOW_STOCK_THRESHOLD) {
          alerts.push({
            pointId: summary.point.id,
            pointName: summary.point.name,
            itemType,
            available,
          });
        }
      }
    }
    return alerts;
  }, [pointSummaries]);

  const canManageStock = mode === "sample" || canAdd;

  const selectedSourceAvail = useMemo(() => {
    const rec = inventory.find(
      (r) =>
        r.collectionPointId === transferFromId &&
        r.itemType === transferItemType,
    );
    return rec?.available ?? 0;
  }, [inventory, transferFromId, transferItemType]);

  const selectedUpdateAvail = useMemo(() => {
    const rec = inventory.find(
      (r) =>
        r.collectionPointId === updatePointId && r.itemType === updateItemType,
    );
    return rec?.available ?? 0;
  }, [inventory, updatePointId, updateItemType]);

  function openAddPointModal() {
    setOpenMenuPointId(null);
    setModalError(null);
    if (!onCreatePoint) {
      onAdd();
      return;
    }
    setNewPointName("");
    setNewPointArea("");
    setModal("add_point");
  }

  function openUpdateStockModal(pointId?: string, itemType?: ItemType) {
    setOpenMenuPointId(null);
    setModalError(null);
    setUpdateMode("add");
    setUpdatePointId(pointId ?? points[0]?.id ?? "");
    setUpdateItemType(itemType ?? "blankets");
    setUpdateQty("10");
    setUpdateNote("");
    setModal("update_stock");
  }

  function openTransferModal(fromPointId?: string) {
    setOpenMenuPointId(null);
    setModalError(null);
    const src = fromPointId ?? points[0]?.id ?? "";
    const dst = points.find((p) => p.id !== src)?.id ?? "";
    setTransferFromId(src);
    setTransferToId(dst);
    setTransferItemType("blankets");
    setTransferQty("1");
    setModal("transfer");
  }

  function openHistoryModal(pointId?: string) {
    setOpenMenuPointId(null);
    setModalError(null);
    setHistoryPointId(pointId ?? "all");
    setModal("history");
  }

  async function handleSubmitNewPoint(e: FormEvent) {
    e.preventDefault();
    setModalError(null);
    const name = newPointName.trim();
    const areaLabel = newPointArea.trim();
    if (name.length < 2 || areaLabel.length < 2) {
      setModalError("Enter both a location name and area (at least 2 characters each).");
      return;
    }
    if (!onCreatePoint) return;
    const ok = await onCreatePoint({ name, areaLabel });
    if (ok) setModal(null);
  }

  async function handleSubmitUpdateStock(e: FormEvent) {
    e.preventDefault();
    setModalError(null);
    const qty = Number(updateQty);
    if (!updatePointId) {
      setModalError("Select a collection point.");
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0 || qty > 100_000) {
      setModalError("Enter a whole number between 1 and 100,000.");
      return;
    }

    if (updateMode === "add") {
      if (!onAddStock) {
        onAdd();
        setModal(null);
        return;
      }
      const ok = await onAddStock({
        collectionPointId: updatePointId,
        itemType: updateItemType,
        quantityDelta: qty,
        conditionNote: updateNote.trim() || undefined,
      });
      if (ok) setModal(null);
    } else {
      if (qty > selectedUpdateAvail) {
        setModalError(
          `Cannot write off ${qty} ${updateItemType}; only ${selectedUpdateAvail} currently available.`,
        );
        return;
      }
      if (updateNote.trim().length < 3) {
        setModalError("Enter a short reason (at least 3 characters) for writing off stock.");
        return;
      }
      if (!onWriteOffStock) {
        setModalError("Write-off is unavailable in this view.");
        return;
      }
      const ok = await onWriteOffStock({
        collectionPointId: updatePointId,
        itemType: updateItemType,
        quantity: qty,
        reason: updateNote.trim(),
      });
      if (ok) setModal(null);
    }
  }

  async function handleSubmitTransfer(e: FormEvent) {
    e.preventDefault();
    setModalError(null);
    const qty = Number(transferQty);
    if (!transferFromId || !transferToId || transferFromId === transferToId) {
      setModalError("Choose two different collection points.");
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      setModalError("Enter a valid positive whole number.");
      return;
    }
    if (qty > selectedSourceAvail) {
      setModalError(
        `Cannot transfer ${qty} ${transferItemType}; only ${selectedSourceAvail} available at source.`,
      );
      return;
    }
    if (!onTransferStock) {
      setModalError("Cross-point transfers are unavailable.");
      return;
    }
    const ok = await onTransferStock({
      fromPointId: transferFromId,
      toPointId: transferToId,
      itemType: transferItemType,
      quantity: qty,
    });
    if (ok) setModal(null);
  }

  // Real history entries combining audit events + claims for the selected point
  const historyRows = useMemo(() => {
    const pointObj = points.find((p) => p.id === historyPointId);
    const rows: Array<{ id: string; title: string; detail: string; actor: string; at: string }> = [];

    for (const claim of claims) {
      if (historyPointId !== "all" && claim.collectionPointId !== historyPointId) continue;
      const pointName =
        points.find((p) => p.id === claim.collectionPointId)?.name ??
        claim.collectionPointId;
      rows.push({
        id: `claim-${claim.id}`,
        title: `Claim ${claim.status.replace(/_/g, " ")}`,
        detail: `${pointName} · ${claim.lines.map((l) => `${l.quantity} ${l.itemType}`).join(", ")}`,
        actor: claim.volunteerLabel,
        at: claim.updatedAt,
      });
    }

    for (let i = 0; i < auditEvents.length; i += 1) {
      const ev = auditEvents[i]!;
      if (
        historyPointId !== "all" &&
        pointObj &&
        !(ev.detail ?? "").toLowerCase().includes(pointObj.name.toLowerCase()) &&
        !(ev.detail ?? "").toLowerCase().includes(pointObj.id.toLowerCase())
      ) {
        continue;
      }
      rows.push({
        id: `audit-${i}-${ev.at}`,
        title: ev.action.replace(/_/g, " "),
        detail: ev.detail ?? "—",
        actor: ev.actor,
        at: ev.at,
      });
    }

    return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [claims, auditEvents, historyPointId, points]);

  // SVG Donut ring geometry
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const availLen = totals.activeTotal > 0 ? (totals.available / totals.activeTotal) * circumference : 0;
  const resLen = totals.activeTotal > 0 ? (totals.reserved / totals.activeTotal) * circumference : 0;
  const delLen = totals.activeTotal > 0 ? (totals.delivered / totals.activeTotal) * circumference : 0;

  return (
    <section aria-label="Collection point supplies" className="space-y-4">
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_316px]">
        {/* Left Main Area */}
        <div className="min-w-0 space-y-4">
          {/* Header Row */}
          <header className="flex flex-wrap items-end justify-between gap-3 px-0.5 pt-1">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#166534]">
                Blanket Run
              </p>
              <h1 className="display-heading mt-0.5 text-[28px] font-bold tracking-tight text-stone-900 sm:text-[32px]">
                Collection Points
              </h1>
              <p className="mt-1 text-sm text-stone-600">
                Manage collection centres, inventory and availability across locations.
              </p>
            </div>
            {canManageStock && (
              <button
                type="button"
                onClick={openAddPointModal}
                className={`btn-tactile inline-flex items-center gap-1.5 rounded-full bg-[#0d5b34] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#094728] ${focusRing}`}
              >
                <PlusIcon className="h-3.5 w-3.5" />
                <span>Add Collection Point</span>
              </button>
            )}
          </header>

          {/* 5 KPI Summary Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <div className="flex items-center gap-2.5 rounded-2xl border border-[#cfe4d1] bg-[#eff8f0] px-3.5 py-3 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#daf0dd] text-[#15803d]">
                <MapPinIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-stone-600">Total Points</p>
                <p className="text-xl font-bold leading-tight tabular-nums text-stone-900">
                  {points.length}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-2xl border border-[#efe0a6] bg-[#fef7df] px-3.5 py-3 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#faeab6] text-[#b45309]">
                <PackageIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-stone-600">Total Stock</p>
                <p className="text-base font-bold leading-tight tabular-nums text-stone-900 sm:text-[17px]">
                  {totals.activeTotal} items
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-2xl border border-[#cfe4d1] bg-[#eff8f0] px-3.5 py-3 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#daf0dd] text-[#15803d]">
                <LayersIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-stone-600">Available</p>
                <p className="text-base font-bold leading-tight tabular-nums text-stone-900 sm:text-[17px]">
                  {totals.available} items
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-2xl border border-[#dce8dc] bg-[#f4f9f4] px-3.5 py-3 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e2efe3] text-[#166534]">
                <BookmarkIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-stone-600">Reserved</p>
                <p className="text-base font-bold leading-tight tabular-nums text-stone-900 sm:text-[17px]">
                  {totals.reserved} items
                </p>
              </div>
            </div>

            <div className="col-span-2 flex items-center gap-2.5 rounded-2xl border border-[#dce8dc] bg-[#f4f9f4] px-3.5 py-3 shadow-[0_1px_2px_rgba(20,40,25,0.03)] sm:col-span-1">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e2efe3] text-[#166534]">
                <CheckCircleIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-stone-600">Delivered</p>
                <p className="text-base font-bold leading-tight tabular-nums text-stone-900 sm:text-[17px]">
                  {totals.delivered} items
                </p>
              </div>
            </div>
          </div>

          {/* Collection Point Cards */}
          {points.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#c7d8c8] bg-white p-6 text-sm text-stone-600">
              No collection points have been added yet.{" "}
              {canManageStock && "Use Add Collection Point to create one."}
            </div>
          ) : (
            <div className="space-y-3.5">
              {pointSummaries.map((summary) => {
                const { point, blankets, jackets } = summary;
                const menuOpen = openMenuPointId === point.id;
                return (
                  <article
                    key={point.id}
                    className="relative rounded-2xl border border-[#dfe8de] bg-white p-4 shadow-[0_1px_2px_rgba(20,40,25,0.03)] sm:p-5"
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eaf6eb] text-[#15803d] ring-1 ring-[#cce6cf]">
                          <BuildingIcon className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <h2 className="truncate text-base font-bold tracking-tight text-stone-900">
                            {point.name}
                          </h2>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-stone-600">
                            <MapPinIcon className="h-3.5 w-3.5 shrink-0 text-[#15803d]" />
                            <span className="truncate">{point.areaLabel}</span>
                          </p>
                        </div>
                      </div>

                      <div className="relative flex shrink-0 items-center gap-2">
                        <span className="rounded-full bg-[#dff3e2] px-3 py-0.5 text-[11px] font-bold text-[#166534] ring-1 ring-[#c2e4c6]">
                          Active
                        </span>
                        <button
                          type="button"
                          aria-label={`Actions for ${point.name}`}
                          aria-expanded={menuOpen}
                          onClick={() =>
                            setOpenMenuPointId(menuOpen ? null : point.id)
                          }
                          className={`rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900 ${focusRing}`}
                        >
                          <MoreVerticalIcon className="h-4 w-4" />
                        </button>

                        {menuOpen && (
                          <div
                            role="menu"
                            className="absolute right-0 top-9 z-20 w-48 overflow-hidden rounded-xl border border-[#dce6da] bg-white py-1 text-xs shadow-lg"
                          >
                            {canManageStock && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => openUpdateStockModal(point.id)}
                                className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-stone-800 hover:bg-[#f2f9f3]"
                              >
                                <PackageIcon className="h-3.5 w-3.5 text-[#15803d]" />
                                Update Stock
                              </button>
                            )}
                            {canManageStock && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => openTransferModal(point.id)}
                                className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-stone-800 hover:bg-[#f2f9f3]"
                              >
                                <ArrowLeftRightIcon className="h-3.5 w-3.5 text-[#15803d]" />
                                Transfer Stock
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => openHistoryModal(point.id)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-stone-800 hover:bg-[#f2f9f3]"
                            >
                              <ClipboardListIcon className="h-3.5 w-3.5 text-[#b45309]" />
                              View History
                            </button>
                            {onOpenTonightsNeeds && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuPointId(null);
                                  onOpenTonightsNeeds();
                                }}
                                className="flex w-full items-center gap-2 border-t border-stone-100 px-3 py-2 text-left font-medium text-[#166534] hover:bg-[#f2f9f3]"
                              >
                                <LayersIcon className="h-3.5 w-3.5" />
                                View on Tonight’s needs
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Inventory Breakdown & Stock Utilisation Bar */}
                    <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#eef2ec] pt-3.5 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)] md:divide-x md:divide-[#e9eee8]">
                      {/* Left: Blankets & Jackets */}
                      <div className="space-y-2">
                        <p className="text-[11px] font-bold text-stone-700">Inventory</p>
                        {(
                          [
                            {
                              item: "blankets" as const,
                              label: "Blankets",
                              rec: blankets,
                              icon: <BlanketStackIcon className="h-4 w-4 text-[#15803d]" />,
                            },
                            {
                              item: "jackets" as const,
                              label: "Jackets",
                              rec: jackets,
                              icon: <JacketIcon className="h-4 w-4 text-[#15803d]" />,
                            },
                          ]
                        ).map(({ item, label, rec, icon }) => (
                          <div key={item} className="space-y-0.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="inline-flex items-center gap-2 font-semibold text-stone-800">
                                {icon}
                                {label}
                              </span>
                              <span
                                className={`font-bold tabular-nums ${
                                  (rec?.available ?? 0) <= LOW_STOCK_THRESHOLD
                                    ? "text-[#b45309]"
                                    : "text-stone-900"
                                }`}
                              >
                                {rec?.available ?? 0} available
                              </span>
                            </div>
                            {rec?.conditionNote && (
                              <p className="pl-6 text-[10px] text-stone-500">
                                {rec.conditionNote}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Right: Stock Utilisation Bar & Legend */}
                      <div className="flex flex-col justify-center md:pl-5">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-bold text-stone-800">Stock utilisation</span>
                          <span className="tabular-nums text-[11px] font-semibold text-stone-700">
                            {summary.available + summary.reserved} / {summary.total} items ({summary.activePoolPct}%)
                          </span>
                        </div>

                        <div
                          role="img"
                          aria-label={`Stock distribution: ${summary.available} available, ${summary.reserved} reserved, ${summary.delivered} delivered`}
                          className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-[#e5e9e4]"
                        >
                          {summary.availPct > 0 && (
                            <div
                              className="bg-[#11693d] transition-all duration-300"
                              style={{ width: `${summary.availPct}%` }}
                            />
                          )}
                          {summary.resPct > 0 && (
                            <div
                              className="bg-[#eab308] transition-all duration-300"
                              style={{ width: `${summary.resPct}%` }}
                            />
                          )}
                          {summary.delPct > 0 && (
                            <div
                              className="bg-[#cfd4d0] transition-all duration-300"
                              style={{ width: `${summary.delPct}%` }}
                            />
                          )}
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] tabular-nums text-stone-700">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#11693d]" aria-hidden="true" />
                            Available ({summary.available})
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#eab308]" aria-hidden="true" />
                            Reserved ({summary.reserved})
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#cfd4d0]" aria-hidden="true" />
                            Delivered ({summary.delivered})
                          </span>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Rail */}
        <aside className="space-y-4" aria-label="Inventory overview and quick actions">
          {/* 1. Inventory Overview Donut Chart */}
          <section className="overflow-hidden rounded-2xl border border-[#e9e3c6] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center gap-2 border-b border-[#efe2b0] bg-[#fef7df] px-4 py-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#faeab6] text-[#a16207]">
                <LayersIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-bold text-stone-900">Inventory Overview</h2>
            </div>

            <div className="flex items-center gap-4 p-4">
              {/* SVG Donut */}
              <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
                <svg viewBox="0 0 112 112" className="h-full w-full -rotate-90" aria-hidden="true">
                  <circle
                    cx="56"
                    cy="56"
                    r={radius}
                    fill="none"
                    stroke="#e7ebe6"
                    strokeWidth="12"
                  />
                  {availLen > 0 && (
                    <circle
                      cx="56"
                      cy="56"
                      r={radius}
                      fill="none"
                      stroke="#11693d"
                      strokeWidth="12"
                      strokeDasharray={`${availLen} ${circumference}`}
                      strokeDashoffset={0}
                    />
                  )}
                  {resLen > 0 && (
                    <circle
                      cx="56"
                      cy="56"
                      r={radius}
                      fill="none"
                      stroke="#eab308"
                      strokeWidth="12"
                      strokeDasharray={`${resLen} ${circumference}`}
                      strokeDashoffset={-availLen}
                    />
                  )}
                  {delLen > 0 && (
                    <circle
                      cx="56"
                      cy="56"
                      r={radius}
                      fill="none"
                      stroke="#cfd4d0"
                      strokeWidth="12"
                      strokeDasharray={`${delLen} ${circumference}`}
                      strokeDashoffset={-(availLen + resLen)}
                    />
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-xl font-bold leading-none tabular-nums text-stone-900">
                    {totals.activeTotal}
                  </span>
                  <span className="mt-0.5 text-[10px] font-medium text-stone-500">
                    Total Items
                  </span>
                </div>
              </div>

              {/* Legend */}
              <dl className="min-w-0 flex-1 space-y-2 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-1.5 text-stone-700">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#11693d]" aria-hidden="true" />
                    Available
                  </dt>
                  <dd className="font-bold text-stone-900">
                    {totals.available} <span className="font-medium text-stone-500">({totals.availPct}%)</span>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-1.5 text-stone-700">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#eab308]" aria-hidden="true" />
                    Reserved
                  </dt>
                  <dd className="font-bold text-stone-900">
                    {totals.reserved} <span className="font-medium text-stone-500">({totals.resPct}%)</span>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-1.5 text-stone-700">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#cfd4d0]" aria-hidden="true" />
                    Delivered
                  </dt>
                  <dd className="font-bold text-stone-900">
                    {totals.delivered} <span className="font-medium text-stone-500">({totals.delPct}%)</span>
                  </dd>
                </div>
                {totals.writtenOff > 0 && (
                  <p className="border-t border-stone-100 pt-1 text-[10px] text-stone-500">
                    {totals.writtenOff} written off (excluded from active pool)
                  </p>
                )}
              </dl>
            </div>
          </section>

          {/* 2. Quick Actions Card */}
          <section className="overflow-hidden rounded-2xl border border-[#d7e8d9] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center gap-2 border-b border-[#cfe4d1] bg-[#edf7ee] px-4 py-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#daf0dd] text-[#15803d]">
                <ZapIcon className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-sm font-bold text-stone-900">Quick Actions</h2>
            </div>

            <div className="grid grid-cols-3 gap-2 p-3">
              <button
                type="button"
                disabled={!canManageStock}
                onClick={() => openUpdateStockModal()}
                className={`btn-tactile flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[#cde3cf] bg-[#eef7ef] px-2 py-3 text-center transition-colors hover:bg-[#e1f1e3] disabled:opacity-50 ${focusRing}`}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#15803d] ring-1 ring-[#cce3cf]">
                  <PackageIcon className="h-4 w-4" />
                </span>
                <span className="text-[11px] font-bold leading-tight text-stone-800">
                  Update Stock
                </span>
              </button>

              <button
                type="button"
                disabled={!canManageStock || points.length < 2}
                onClick={() => openTransferModal()}
                className={`btn-tactile flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[#cde3cf] bg-[#eef7ef] px-2 py-3 text-center transition-colors hover:bg-[#e1f1e3] disabled:opacity-50 ${focusRing}`}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#15803d] ring-1 ring-[#cce3cf]">
                  <ArrowLeftRightIcon className="h-4 w-4" />
                </span>
                <span className="text-[11px] font-bold leading-tight text-stone-800">
                  Transfer Stock
                </span>
              </button>

              <button
                type="button"
                onClick={() => openHistoryModal()}
                className={`btn-tactile flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[#edd996] bg-[#fef7df] px-2 py-3 text-center transition-colors hover:bg-[#fbefc6] ${focusRing}`}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#b45309] ring-1 ring-[#ebd58e]">
                  <ClipboardListIcon className="h-4 w-4" />
                </span>
                <span className="text-[11px] font-bold leading-tight text-stone-800">
                  View History
                </span>
              </button>
            </div>
          </section>

          {/* 3. Low Stock Alerts Card */}
          <section className="overflow-hidden rounded-2xl border border-[#e9e3c6] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center gap-2 border-b border-[#efe2b0] bg-[#fef7df] px-4 py-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#faeab6] text-[#a16207]">
                <BellIcon className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-sm font-bold text-stone-900">Low Stock Alerts</h2>
            </div>

            <div className="p-4">
              {lowStockAlerts.length === 0 ? (
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#eef8f0] text-[#15803d] ring-1 ring-[#cde5d0]">
                    <CheckCircleIcon className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-stone-900">
                      No low stock alerts
                    </p>
                    <p className="text-[11px] text-stone-600">
                      All collection points have sufficient stock (&gt;{LOW_STOCK_THRESHOLD} available).
                    </p>
                  </div>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {lowStockAlerts.map((alert) => (
                    <li
                      key={`${alert.pointId}:${alert.itemType}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#f0e0a6] bg-[#fef9e8] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-stone-900">
                          {alert.pointName}
                        </p>
                        <p className="capitalize text-[11px] text-[#92400e]">
                          {alert.itemType}:{" "}
                          <strong className="tabular-nums">{alert.available} available</strong>
                        </p>
                      </div>
                      {canManageStock && (
                        <button
                          type="button"
                          onClick={() => openUpdateStockModal(alert.pointId, alert.itemType)}
                          className={`shrink-0 rounded-full border border-[#e3cd7a] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#705309] hover:bg-[#fef3c7] ${focusRing}`}
                        >
                          Restock
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Modals */}
      {modal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#dce6da] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#edf1ec] pb-3">
              <div>
                <h3 className="text-base font-bold text-stone-900">
                  {modal === "add_point"
                    ? "Add Collection Point"
                    : modal === "update_stock"
                      ? "Update Stock"
                      : modal === "transfer"
                        ? "Transfer Stock"
                        : "Inventory & Delivery History"}
                </h3>
                <p className="mt-0.5 text-xs text-stone-600">
                  {modal === "add_point"
                    ? mode === "sample"
                      ? "Add a fictional collection location (Practice mode)."
                      : "Save a new collection centre to your organisation."
                    : modal === "update_stock"
                      ? "Add incoming donations or write off damaged/lost available stock."
                      : modal === "transfer"
                        ? "Move available units between collection points without losing track of stock."
                        : "Recent inventory and claim activity from your current records."}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setModal(null)}
                className={`rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 ${focusRing}`}
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900"
              >
                {modalError}
              </div>
            )}

            {/* ADD COLLECTION POINT */}
            {modal === "add_point" && (
              <form onSubmit={(e) => void handleSubmitNewPoint(e)} className="mt-4 space-y-3 text-xs">
                <label className="block font-semibold text-stone-700">
                  Location Name
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    placeholder="e.g. Westside Recreation Hall"
                    value={newPointName}
                    onChange={(e) => setNewPointName(e.target.value)}
                    className={`mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                  />
                </label>
                <label className="block font-semibold text-stone-700">
                  Area / District Label
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    placeholder="e.g. West District"
                    value={newPointArea}
                    onChange={(e) => setNewPointArea(e.target.value)}
                    className={`mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                  />
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="rounded-full border border-stone-300 px-4 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-full bg-[#0d5b34] px-4 py-1.5 font-semibold text-white hover:bg-[#094728] disabled:opacity-50"
                  >
                    Save Location
                  </button>
                </div>
              </form>
            )}

            {/* UPDATE STOCK */}
            {modal === "update_stock" && (
              <form onSubmit={(e) => void handleSubmitUpdateStock(e)} className="mt-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateMode("add");
                      setModalError(null);
                    }}
                    className={`rounded-lg py-1.5 font-semibold ${
                      updateMode === "add"
                        ? "bg-white text-stone-900 shadow-2xs"
                        : "text-stone-600"
                    }`}
                  >
                    Add Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateMode("write_off");
                      setModalError(null);
                    }}
                    className={`rounded-lg py-1.5 font-semibold ${
                      updateMode === "write_off"
                        ? "bg-white text-stone-900 shadow-2xs"
                        : "text-stone-600"
                    }`}
                  >
                    Write Off
                  </button>
                </div>

                <label className="block font-semibold text-stone-700">
                  Collection Point
                  <select
                    value={updatePointId}
                    onChange={(e) => setUpdatePointId(e.target.value)}
                    className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                  >
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block font-semibold text-stone-700">
                    Item Type
                    <select
                      value={updateItemType}
                      onChange={(e) => setUpdateItemType(e.target.value as ItemType)}
                      className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                    >
                      <option value="blankets">Blankets</option>
                      <option value="jackets">Jackets</option>
                    </select>
                  </label>
                  <label className="block font-semibold text-stone-700">
                    {updateMode === "add"
                      ? "Quantity to Add"
                      : `Quantity (max ${selectedUpdateAvail})`}
                    <input
                      type="number"
                      min={1}
                      max={updateMode === "write_off" ? Math.max(1, selectedUpdateAvail) : 100_000}
                      step={1}
                      required
                      value={updateQty}
                      onChange={(e) => setUpdateQty(e.target.value)}
                      className={`mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 text-xs tabular-nums text-stone-900 ${focusRing}`}
                    />
                  </label>
                </div>

                <label className="block font-semibold text-stone-700">
                  {updateMode === "add" ? "Condition Note (optional)" : "Reason (required)"}
                  <input
                    type="text"
                    required={updateMode === "write_off"}
                    maxLength={120}
                    placeholder={
                      updateMode === "add"
                        ? "e.g. Clean winter wool blankets"
                        : "e.g. Water damage during intake"
                    }
                    value={updateNote}
                    onChange={(e) => setUpdateNote(e.target.value)}
                    className={`mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                  />
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="rounded-full border border-stone-300 px-4 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className={`rounded-full px-4 py-1.5 font-semibold text-white disabled:opacity-50 ${
                      updateMode === "add"
                        ? "bg-[#0d5b34] hover:bg-[#094728]"
                        : "bg-[#b45309] hover:bg-[#92400e]"
                    }`}
                  >
                    {updateMode === "add" ? "Save Stock" : "Confirm Write-Off"}
                  </button>
                </div>
              </form>
            )}

            {/* TRANSFER STOCK */}
            {modal === "transfer" && (
              <form onSubmit={(e) => void handleSubmitTransfer(e)} className="mt-4 space-y-3 text-xs">
                {mode === "live" ? (
                  <div className="space-y-3">
                    <p className="rounded-xl border border-[#edd996] bg-[#fef7e0] p-3 leading-relaxed text-[#705309]">
                      The live backend does not yet expose an atomic cross-point transfer endpoint. To preserve the accounting invariant (<code>available + reserved + delivered + writtenOff = totalReceived</code>) without risking partial writes, use <strong>Update Stock</strong> (Write Off / Add Stock) separately or enable a server-side transaction endpoint.
                    </p>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setModal(null)}
                        className="rounded-full bg-[#0d5b34] px-4 py-1.5 font-semibold text-white hover:bg-[#094728]"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <label className="block font-semibold text-stone-700">
                      From Collection Point
                      <select
                        value={transferFromId}
                        onChange={(e) => {
                          const nextFrom = e.target.value;
                          setTransferFromId(nextFrom);
                          if (nextFrom === transferToId) {
                            setTransferToId(
                              points.find((p) => p.id !== nextFrom)?.id ?? "",
                            );
                          }
                        }}
                        className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                      >
                        {points.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block font-semibold text-stone-700">
                      To Collection Point
                      <select
                        value={transferToId}
                        onChange={(e) => setTransferToId(e.target.value)}
                        className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                      >
                        {points
                          .filter((p) => p.id !== transferFromId)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-3">
                      <label className="block font-semibold text-stone-700">
                        Item Type
                        <select
                          value={transferItemType}
                          onChange={(e) => setTransferItemType(e.target.value as ItemType)}
                          className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                        >
                          <option value="blankets">Blankets</option>
                          <option value="jackets">Jackets</option>
                        </select>
                      </label>
                      <label className="block font-semibold text-stone-700">
                        Quantity (max {selectedSourceAvail})
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, selectedSourceAvail)}
                          step={1}
                          required
                          value={transferQty}
                          onChange={(e) => setTransferQty(e.target.value)}
                          className={`mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 text-xs tabular-nums text-stone-900 ${focusRing}`}
                        />
                      </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setModal(null)}
                        className="rounded-full border border-stone-300 px-4 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting || selectedSourceAvail <= 0}
                        className="rounded-full bg-[#0d5b34] px-4 py-1.5 font-semibold text-white hover:bg-[#094728] disabled:opacity-50"
                      >
                        Transfer Stock
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}

            {/* VIEW HISTORY */}
            {modal === "history" && (
              <div className="mt-4 space-y-3 text-xs">
                <label className="block font-semibold text-stone-700">
                  Filter by Location
                  <select
                    value={historyPointId}
                    onChange={(e) => setHistoryPointId(e.target.value)}
                    className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                  >
                    <option value="all">All collection points</option>
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {historyRows.length === 0 ? (
                    <p className="rounded-xl bg-stone-50 p-3 text-stone-600">
                      No inventory or claim activity recorded for this selection yet.
                    </p>
                  ) : (
                    historyRows.map((row) => (
                      <div
                        key={row.id}
                        className="rounded-xl border border-[#e6ede5] bg-[#fafcf9] px-3 py-2"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-bold text-stone-900">{row.title}</span>
                          <span className="shrink-0 text-[10px] tabular-nums text-stone-500">
                            {new Date(row.at).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-stone-700">{row.detail}</p>
                        <p className="mt-0.5 text-[10px] text-stone-500">{row.actor}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
