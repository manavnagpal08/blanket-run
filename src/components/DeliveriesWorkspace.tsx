"use client";

import {
  useMemo,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { rankTonightsCoverage } from "@/lib/coverage";
import { deliveryStatusLabel } from "@/lib/delivery-labels";
import type {
  Claim,
  ClaimLine,
  ClaimStatus,
  CollectionPoint,
  InventoryRecord,
  ItemType,
  Shelter,
  ShelterRequest,
} from "@/lib/types";
import { DeliveryReceiptForms } from "./DeliveryReceiptForms";
import {
  ArrowUpDownIcon,
  BlanketStackIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  PackageIcon,
  PlusIcon,
  PrinterIcon,
  RefreshCwIcon,
  TruckIcon,
  UserIcon,
  XCircleIcon,
  XIcon,
  ZapIcon,
} from "./Icons";

type StatusTab = "all" | "in_progress" | "scheduled" | "completed" | "cancelled";
type QuickModal = "claim" | "record" | "reassign" | null;

export interface DeliveriesWorkspaceProps {
  mode: "live" | "sample";
  claims: Claim[];
  points: CollectionPoint[];
  shelters: Shelter[];
  requests: ShelterRequest[];
  inventory?: InventoryRecord[];
  referenceNow?: Date;
  snapshotRecent?: boolean;
  viewerRole: "coordinator" | "volunteer" | null;
  viewerSubject?: string | null;
  submitting: boolean;
  focusRing: string;
  ackLabelByClaim: Record<string, string>;
  setAckLabelByClaim: Dispatch<SetStateAction<Record<string, string>>>;
  handleTransitionClaim: (
    id: string,
    status: Exclude<ClaimStatus, "CLAIMED">,
  ) => Promise<void>;
  handleClaimCoverage?: (input: {
    collectionPointId: string;
    shelterId: string;
    requestId: string;
    lines: ClaimLine[];
  }) => Promise<void>;
  handlePartialReceipt?: (
    event: FormEvent<HTMLFormElement>,
    claim: Claim,
  ) => Promise<void>;
  handleReconciliation?: (
    event: FormEvent<HTMLFormElement>,
    claim: Claim,
  ) => Promise<void>;
  onOpenTonightsNeeds?: () => void;
}

function shortClaimCode(id: string): string {
  const cleaned = id.replace(/^claim-(sample-)?/i, "");
  if (cleaned.length <= 8) return `#${cleaned.toUpperCase()}`;
  return `#${cleaned.slice(-6).toUpperCase()}`;
}

function formatShortTime(iso?: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatItemsLine(lines: ClaimLine[]): string {
  return lines
    .map((l) => {
      const label =
        l.itemType === "blankets"
          ? l.quantity === 1
            ? "Blanket"
            : "Blankets"
          : l.quantity === 1
            ? "Jacket"
            : "Jackets";
      return `${l.quantity} ${label}`;
    })
    .join(" · ");
}

function statusPillMeta(status: ClaimStatus): {
  label: string;
  classes: string;
  icon: "progress" | "scheduled" | "completed" | "cancelled";
} {
  switch (status) {
    case "PICKED_UP":
      return {
        label: "In Progress",
        classes: "bg-[#dff3e2] text-[#14532d] ring-1 ring-[#bfe3c5]",
        icon: "progress",
      };
    case "CLAIMED":
      return {
        label: "Scheduled",
        classes: "bg-[#fef2c2] text-[#854d0e] ring-1 ring-[#eed889]",
        icon: "scheduled",
      };
    case "DELIVERED":
    case "RECONCILED":
      return {
        label: "Completed",
        classes: "bg-[#dcf5e1] text-[#166534] ring-1 ring-[#b8e2c1]",
        icon: "completed",
      };
    case "CANCELLED":
      return {
        label: "Cancelled",
        classes: "bg-[#fce6e6] text-[#991b1b] ring-1 ring-[#f4c7c7]",
        icon: "cancelled",
      };
  }
}

export function DeliveriesWorkspace({
  mode,
  claims,
  points,
  shelters,
  requests,
  inventory = [],
  referenceNow,
  snapshotRecent = true,
  viewerRole,
  viewerSubject,
  submitting,
  focusRing,
  ackLabelByClaim,
  setAckLabelByClaim,
  handleTransitionClaim,
  handleClaimCoverage,
  handlePartialReceipt,
  handleReconciliation,
  onOpenTonightsNeeds,
}: DeliveriesWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<StatusTab>("all");
  const [sortDir, setSortDir] = useState<"default" | "asc" | "desc">("default");
  const [selectedClaimId, setSelectedClaimId] = useState<string>("");
  const [printClaimId, setPrintClaimId] = useState<string | null>(null);
  const [quickModal, setQuickModal] = useState<QuickModal>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Claim Pickup modal state
  const [claimReqId, setClaimReqId] = useState<string>("");
  const [claimPointId, setClaimPointId] = useState<string>("");
  const [claimQtyDraft, setClaimQtyDraft] = useState<Partial<Record<ItemType, string>>>({});

  // Record Delivery modal state
  const [recordClaimId, setRecordClaimId] = useState<string>("");

  // Reassign modal state
  const [reassignClaimId, setReassignClaimId] = useState<string>("");

  const shelterMap = useMemo(
    () => new Map(shelters.map((s) => [s.id, s])),
    [shelters],
  );
  const pointMap = useMemo(
    () => new Map(points.map((p) => [p.id, p])),
    [points],
  );

  const inProgressClaims = useMemo(
    () => claims.filter((c) => c.status === "PICKED_UP"),
    [claims],
  );
  const scheduledClaims = useMemo(
    () => claims.filter((c) => c.status === "CLAIMED"),
    [claims],
  );
  const completedClaims = useMemo(
    () => claims.filter((c) => c.status === "DELIVERED" || c.status === "RECONCILED"),
    [claims],
  );
  const cancelledClaims = useMemo(
    () => claims.filter((c) => c.status === "CANCELLED"),
    [claims],
  );

  const filteredClaims = useMemo(() => {
    const base =
      activeTab === "in_progress"
        ? inProgressClaims
        : activeTab === "scheduled"
          ? scheduledClaims
          : activeTab === "completed"
            ? completedClaims
            : activeTab === "cancelled"
              ? cancelledClaims
              : claims;
    if (sortDir === "default") return base;
    return [...base].sort((a, b) => {
      const nameA = shelterMap.get(a.shelterId)?.name ?? a.shelterId;
      const nameB = shelterMap.get(b.shelterId)?.name ?? b.shelterId;
      return sortDir === "asc"
        ? nameA.localeCompare(nameB)
        : nameB.localeCompare(nameA);
    });
  }, [
    activeTab,
    inProgressClaims,
    scheduledClaims,
    completedClaims,
    cancelledClaims,
    claims,
    sortDir,
    shelterMap,
  ]);

  const selectedClaim = useMemo(() => {
    const inFiltered = filteredClaims.find((c) => c.id === selectedClaimId);
    if (inFiltered) return inFiltered;
    const inAll = claims.find((c) => c.id === selectedClaimId);
    if (inAll && activeTab === "all") return inAll;
    return (
      filteredClaims.find((c) => c.status === "PICKED_UP") ??
      filteredClaims.find((c) => c.status === "CLAIMED") ??
      filteredClaims[0] ??
      inProgressClaims[0] ??
      scheduledClaims[0] ??
      claims[0] ??
      null
    );
  }, [filteredClaims, claims, selectedClaimId, activeTab, inProgressClaims, scheduledClaims]);

  const printedClaim = printClaimId
    ? claims.find((c) => c.id === printClaimId) ?? null
    : null;

  // Real ranked active shelter requests for Claim Pickup modal
  const rankedRequests = useMemo(() => {
    if (!requests.length || !points.length) return [];
    return rankTonightsCoverage({
      requests,
      shelters,
      collectionPoints: points,
      inventory,
      now: referenceNow ?? new Date(),
    }).filter((item) => item.allPointCoverages.some((c) => c.totalCoveredUnits > 0));
  }, [requests, shelters, points, inventory, referenceNow]);

  const activeClaimRank =
    rankedRequests.find((r) => r.request.id === claimReqId) ??
    rankedRequests[0] ??
    null;
  const activeClaimPointCov =
    activeClaimRank?.allPointCoverages.find(
      (c) => c.collectionPoint.id === claimPointId,
    ) ??
    activeClaimRank?.recommendedPoint ??
    null;

  function openModal(type: QuickModal) {
    setModalError(null);
    if (type === "claim") {
      const firstReq = rankedRequests[0];
      setClaimReqId(firstReq?.request.id ?? "");
      setClaimPointId(firstReq?.recommendedPoint?.collectionPoint.id ?? "");
      setClaimQtyDraft({});
    } else if (type === "record") {
      const defaultId =
        selectedClaim?.status === "PICKED_UP"
          ? selectedClaim.id
          : inProgressClaims[0]?.id ?? "";
      setRecordClaimId(defaultId);
    } else if (type === "reassign") {
      const defaultId =
        selectedClaim?.status === "CLAIMED"
          ? selectedClaim.id
          : scheduledClaims[0]?.id ?? selectedClaim?.id ?? "";
      setReassignClaimId(defaultId);
    }
    setQuickModal(type);
  }

  async function submitClaimPickup(e: FormEvent) {
    e.preventDefault();
    setModalError(null);
    if (!handleClaimCoverage) {
      setModalError("Claim creation is unavailable in this view.");
      return;
    }
    if (!activeClaimRank || !activeClaimPointCov) {
      setModalError("Select an active request and collection point with available stock.");
      return;
    }
    if (mode === "live" && (!viewerSubject || !snapshotRecent)) {
      setModalError("Refresh the dashboard snapshot before reserving a pickup.");
      return;
    }

    try {
      const lines: ClaimLine[] = activeClaimPointCov.items
        .filter((item) => item.suggestedCover > 0)
        .map((item) => {
          const raw = claimQtyDraft[item.itemType];
          const qty =
            raw !== undefined
              ? Math.floor(Number(raw))
              : item.suggestedCover;
          return {
            itemType: item.itemType,
            quantity: Number.isFinite(qty) ? qty : 0,
            max: item.suggestedCover,
          };
        })
        .filter((l) => l.quantity > 0)
        .map(({ itemType, quantity, max }) => {
          if (quantity > max) {
            throw new Error(`Maximum available for ${itemType} at this point is ${max}.`);
          }
          return { itemType, quantity };
        });

      if (lines.length === 0) {
        setModalError("Enter a quantity greater than 0 for at least one item.");
        return;
      }

      await handleClaimCoverage({
        collectionPointId: activeClaimPointCov.collectionPoint.id,
        shelterId: activeClaimRank.shelter.id,
        requestId: activeClaimRank.request.id,
        lines,
      });
      setQuickModal(null);
      setActiveTab("scheduled");
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Could not reserve pickup.");
    }
  }

  async function submitRecordDelivery(e: FormEvent) {
    e.preventDefault();
    setModalError(null);
    const target = inProgressClaims.find((c) => c.id === recordClaimId);
    if (!target) {
      setModalError("Select a picked-up delivery to record.");
      return;
    }
    await handleTransitionClaim(target.id, "DELIVERED");
    setQuickModal(null);
  }

  async function submitReleaseForReassign() {
    setModalError(null);
    const target = claims.find((c) => c.id === reassignClaimId);
    if (!target || target.status !== "CLAIMED") {
      setModalError("Only scheduled (CLAIMED) deliveries can be released for reassignment.");
      return;
    }
    await handleTransitionClaim(target.id, "CANCELLED");
    setQuickModal(null);
  }

  const tabs: Array<{ id: StatusTab; label: string; count: number }> = [
    { id: "all", label: "All Deliveries", count: claims.length },
    { id: "in_progress", label: "In Progress", count: inProgressClaims.length },
    { id: "scheduled", label: "Scheduled", count: scheduledClaims.length },
    { id: "completed", label: "Completed", count: completedClaims.length },
    { id: "cancelled", label: "Cancelled", count: cancelledClaims.length },
  ];

  // Active Delivery timeline data from real statusHistory
  const selectedShelterName = selectedClaim
    ? shelterMap.get(selectedClaim.shelterId)?.name ?? selectedClaim.shelterId
    : "";
  const selectedPointName = selectedClaim
    ? pointMap.get(selectedClaim.collectionPointId)?.name ??
      selectedClaim.collectionPointId
    : "";
  const selectedRequest = selectedClaim
    ? requests.find((r) => r.id === selectedClaim.requestId)
    : undefined;
  const affectedPending = selectedClaim
    ? selectedClaim.lines
        .map((l) => selectedRequest?.pendingNeedChanges?.[l.itemType])
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
    : [];

  const claimedEvent = selectedClaim?.statusHistory.find((e) => e.status === "CLAIMED");
  const pickedUpEvent = selectedClaim?.statusHistory.find((e) => e.status === "PICKED_UP");
  const completedEvent = selectedClaim?.statusHistory.find(
    (e) => e.status === "DELIVERED" || e.status === "RECONCILED",
  );
  const cancelledEvent = selectedClaim?.statusHistory.find((e) => e.status === "CANCELLED");

  const canCancelClaim = mode === "sample" || viewerRole === "coordinator";
  const recordTargetClaim = inProgressClaims.find((c) => c.id === recordClaimId) ?? null;
  const reassignTargetClaim = claims.find((c) => c.id === reassignClaimId) ?? null;

  return (
    <section
      aria-label={mode === "sample" ? "Practice deliveries" : "Live volunteer claims"}
      className="space-y-4"
    >
      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_316px]">
        {/* Left Primary Area */}
        <div className="min-w-0 space-y-4">
          {/* Header Row */}
          <header className="flex flex-wrap items-end justify-between gap-3 px-0.5 pt-1">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#166534]">
                Blanket Run
              </p>
              <h1 className="display-heading mt-0.5 text-[28px] font-bold tracking-tight text-stone-900 sm:text-[32px]">
                Deliveries
              </h1>
              <p className="mt-1 text-sm text-stone-600">
                Track pickups, deliveries and manage active requests.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openModal("record")}
              className={`btn-tactile inline-flex items-center gap-1.5 rounded-full bg-[#0d5b34] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#094728] ${focusRing}`}
            >
              <PlusIcon className="h-3.5 w-3.5" />
              <span>Record Delivery</span>
            </button>
          </header>

          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="flex items-center gap-3 rounded-2xl border border-[#cce3cf] bg-[#edf7ee] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#d9f0dc] text-[#15803d] ring-1 ring-[#c4e5c8]">
                <TruckIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-stone-700">Active deliveries</p>
                <p className="mt-0.5 text-2xl font-bold leading-none tabular-nums text-stone-900">
                  {inProgressClaims.length}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-[#efe0a6] bg-[#fef7df] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#faeab6] text-[#b45309] ring-1 ring-[#ebd48c]">
                <PackageIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-stone-700">Scheduled</p>
                <p className="mt-0.5 text-2xl font-bold leading-none tabular-nums text-stone-900">
                  {scheduledClaims.length}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-[#d6e7d8] bg-[#f1f8f2] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e0f1e2] text-[#166534] ring-1 ring-[#c9e3cc]">
                <CheckCircleIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-stone-700">Completed</p>
                <p className="mt-0.5 text-2xl font-bold leading-none tabular-nums text-stone-900">
                  {completedClaims.length}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-[#e9dddd] bg-[#faf6f6] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fae2e2] text-[#b91c1c] ring-1 ring-[#f2cccc]">
                <XCircleIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-stone-700">Cancelled</p>
                <p className="mt-0.5 text-2xl font-bold leading-none tabular-nums text-stone-900">
                  {cancelledClaims.length}
                </p>
              </div>
            </div>
          </div>

          {/* Filter Tabs Bar */}
          <div
            role="tablist"
            aria-label="Filter deliveries by status"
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

          {/* Printable Run Sheet */}
          {printedClaim && (
            <div className="rounded-2xl border-2 border-stone-900 bg-white p-5 text-xs shadow-sm">
              <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Blanket Run · Printable Volunteer Run Sheet
                  </p>
                  <h3 className="text-base font-bold text-stone-900">
                    Claim {shortClaimCode(printedClaim.id)} ({printedClaim.id})
                  </h3>
                </div>
                <div className="no-print flex gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="rounded-lg bg-[#0d5b34] px-3 py-1.5 font-semibold text-white hover:bg-[#094728]"
                  >
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintClaimId(null)}
                    className="rounded-lg border border-stone-300 px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Close
                  </button>
                </div>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <p>
                  <strong>Pickup Point:</strong>{" "}
                  {pointMap.get(printedClaim.collectionPointId)?.name ??
                    printedClaim.collectionPointId}
                </p>
                <p>
                  <strong>Deliver To:</strong>{" "}
                  {shelterMap.get(printedClaim.shelterId)?.name ??
                    printedClaim.shelterId}{" "}
                  ({shelterMap.get(printedClaim.shelterId)?.areaLabel ?? ""})
                </p>
                <p>
                  <strong>Volunteer:</strong> {printedClaim.volunteerLabel}
                </p>
                <p>
                  <strong>Status:</strong> {deliveryStatusLabel(printedClaim.status)}
                </p>
              </div>
              <p className="mt-3 rounded-lg bg-stone-50 p-2.5 font-semibold tabular-nums text-stone-900">
                Items: {formatItemsLine(printedClaim.lines)}
              </p>
            </div>
          )}

          {/* Deliveries Table */}
          <div className="overflow-hidden rounded-2xl border border-[#dfe8de] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            {filteredClaims.length === 0 ? (
              <div className="p-8 text-center text-xs text-stone-600">
                <p className="font-semibold text-stone-900">
                  No deliveries in this view.
                </p>
                <p className="mt-1 text-stone-500">
                  {activeTab === "all"
                    ? "Reserve a pickup from Tonight’s needs or click Claim Pickup to start."
                    : "Switch tabs to see other deliveries."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#e9eee8] bg-[#fcfdfb] text-[11px] font-semibold text-stone-600">
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() =>
                            setSortDir((prev) =>
                              prev === "default"
                                ? "asc"
                                : prev === "asc"
                                  ? "desc"
                                  : "default",
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded hover:text-stone-900 ${focusRing}`}
                        >
                          <span>Request / Shelter</span>
                          <ArrowUpDownIcon className="h-3 w-3 text-stone-400" />
                        </button>
                      </th>
                      <th className="px-3 py-3">Items</th>
                      <th className="px-3 py-3">Volunteer</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="w-9 px-3 py-3" aria-label="Open details" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#edf1ec]">
                    {filteredClaims.map((claim) => {
                      const isSelected = selectedClaim?.id === claim.id;
                      const shelterName =
                        shelterMap.get(claim.shelterId)?.name ?? claim.shelterId;
                      const meta = statusPillMeta(claim.status);
                      return (
                        <tr
                          key={claim.id}
                          onClick={() => setSelectedClaimId(claim.id)}
                          aria-selected={isSelected}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? "border-l-[3px] border-l-[#15803d] bg-[#f2f9f3]"
                              : "border-l-[3px] border-l-transparent hover:bg-[#f8fbf8]"
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="font-bold tabular-nums text-stone-900">
                              {shortClaimCode(claim.id)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-stone-600">
                              {shelterName}
                            </p>
                          </td>
                          <td className="px-3 py-3 font-medium tabular-nums text-stone-800">
                            <span className="inline-flex items-center gap-1.5">
                              <BlanketStackIcon className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                              {formatItemsLine(claim.lines)}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-stone-700">
                            <span className="inline-flex items-center gap-1.5">
                              <UserIcon className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                              <span className="max-w-[150px] truncate">
                                {claim.volunteerLabel}
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <span
                              title={deliveryStatusLabel(claim.status)}
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.classes}`}
                            >
                              {meta.icon === "completed" ? (
                                <CheckIcon className="h-3 w-3" />
                              ) : meta.icon === "cancelled" ? (
                                <XIcon className="h-3 w-3" />
                              ) : (
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    meta.icon === "progress"
                                      ? "bg-[#15803d]"
                                      : "bg-[#b45309]"
                                  }`}
                                  aria-hidden="true"
                                />
                              )}
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right">
                            <button
                              type="button"
                              aria-label={`Select delivery ${shortClaimCode(claim.id)}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedClaimId(claim.id);
                              }}
                              className={`rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 ${focusRing}`}
                            >
                              <ChevronRightIcon className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Selected Delivery Details & Coordinator Receipt / Reconciliation Forms */}
          {selectedClaim && (
            <div className="rounded-2xl border border-[#dce6da] bg-white p-4 text-xs shadow-[0_1px_2px_rgba(20,40,25,0.03)] sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#edf1ec] pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-stone-900">
                      Delivery {shortClaimCode(selectedClaim.id)} · {selectedShelterName}
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusPillMeta(selectedClaim.status).classes}`}
                    >
                      {deliveryStatusLabel(selectedClaim.status)}
                    </span>
                  </div>
                  <p className="mt-1 text-stone-600">
                    {selectedPointName} → {selectedShelterName} ·{" "}
                    <span className="font-semibold tabular-nums text-stone-900">
                      {formatItemsLine(selectedClaim.lines)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPrintClaimId(selectedClaim.id)}
                  className={`no-print btn-tactile inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 ${focusRing}`}
                >
                  <PrinterIcon className="h-3.5 w-3.5" />
                  <span>Run Sheet</span>
                </button>
              </div>

              {/* Warnings */}
              {affectedPending.length > 0 &&
                (selectedClaim.status === "CLAIMED" ||
                  selectedClaim.status === "PICKED_UP") && (
                  <div
                    role="alert"
                    className="mt-3 rounded-xl border border-[#e6be5f] bg-[#fef7e0] px-3 py-2 text-[11px] text-[#705309]"
                  >
                    {selectedClaim.status === "PICKED_UP"
                      ? "Coordinator review needed: manual coordination with the volunteer is required (no automatic cancellation or notification sent)."
                      : "Coordinator review needed: cancel this CLAIMED pickup to release its reservation if the lower need applies."}
                  </div>
                )}

              {/* Acknowledgements, Receipts & Reconciliation Audit Details */}
              <div className="mt-3 space-y-1.5 text-stone-700">
                {selectedClaim.deliveryAcknowledgement && (
                  <p className="text-[#14532d]">
                    Acknowledged by{" "}
                    <strong>
                      {selectedClaim.deliveryAcknowledgement.acknowledgedByLabel}
                    </strong>{" "}
                    (self-reported at{" "}
                    {new Date(
                      selectedClaim.deliveryAcknowledgement.recordedAt,
                    ).toLocaleString()}
                    )
                  </p>
                )}
                {selectedClaim.receipt && (
                  <p className="text-stone-600">
                    Full delivery self-reported by {selectedClaim.receipt.recordedBy} at{" "}
                    {new Date(selectedClaim.receipt.recordedAt).toLocaleString()}.
                  </p>
                )}
                {selectedClaim.receivedQuantities && (
                  <p>
                    Self-reported received:{" "}
                    {Object.entries(selectedClaim.receivedQuantities)
                      .map(([item, quantity]) => `${quantity} ${item}`)
                      .join(" · ")}
                    . Remaining quantities stay reserved.
                  </p>
                )}
                {selectedClaim.receiptHistory?.map((receipt) => (
                  <p key={receipt.operationId}>
                    {new Date(receipt.at).toLocaleString()}: self-reported{" "}
                    {receipt.lines
                      .filter((line) => line.quantity > 0)
                      .map((line) => `${line.quantity} ${line.itemType}`)
                      .join(", ")}
                    {receipt.discrepancy ? ` — ${receipt.discrepancy}` : ""}
                  </p>
                ))}
                {selectedClaim.reconciliation && (
                  <p>
                    Reconciled {new Date(selectedClaim.reconciliation.at).toLocaleString()}:{" "}
                    {selectedClaim.reconciliation.lines
                      .map(
                        (line) =>
                          `${line.itemType}: ${line.returned} returned, ${line.lost} written off`,
                      )
                      .join(" · ")}
                  </p>
                )}
              </div>

              {/* Action Controls */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {selectedClaim.status === "CLAIMED" && (
                  <>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() =>
                        void handleTransitionClaim(selectedClaim.id, "PICKED_UP")
                      }
                      className={`btn-tactile rounded-full bg-[#0d5b34] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#094728] disabled:opacity-50 ${focusRing}`}
                    >
                      Mark Picked Up
                    </button>
                    {canCancelClaim && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          void handleTransitionClaim(selectedClaim.id, "CANCELLED")
                        }
                        className={`btn-tactile rounded-full border border-[#f2c4c4] bg-[#fdf2f2] px-4 py-1.5 text-xs font-semibold text-[#991b1b] hover:bg-[#fce5e5] disabled:opacity-50 ${focusRing}`}
                      >
                        {mode === "sample" ? "Cancel pickup" : "Cancel Claim"}
                      </button>
                    )}
                  </>
                )}

                {selectedClaim.status === "PICKED_UP" &&
                  !selectedClaim.receivedQuantities && (
                    <div className="flex flex-wrap items-center gap-2">
                      {mode === "live" && (
                        <input
                          type="text"
                          maxLength={80}
                          aria-label="Recipient acknowledgement name or role"
                          placeholder="Shelter recipient (optional)"
                          value={ackLabelByClaim[selectedClaim.id] ?? ""}
                          onChange={(e) =>
                            setAckLabelByClaim((prev) => ({
                              ...prev,
                              [selectedClaim.id]: e.target.value,
                            }))
                          }
                          className={`rounded-xl border border-stone-300 px-3 py-1.5 text-xs ${focusRing}`}
                        />
                      )}
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          void handleTransitionClaim(selectedClaim.id, "DELIVERED")
                        }
                        className={`btn-tactile rounded-full bg-[#0d5b34] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#094728] disabled:opacity-50 ${focusRing}`}
                      >
                        {mode === "sample"
                          ? "Record delivery"
                          : "Record full delivery (self-reported)"}
                      </button>
                    </div>
                  )}
              </div>

              {/* Coordinator Partial Receipt & Reconciliation Forms (preserved intact) */}
              {mode === "live" &&
                viewerRole === "coordinator" &&
                selectedClaim.status === "PICKED_UP" &&
                handlePartialReceipt &&
                handleReconciliation && (
                  <DeliveryReceiptForms
                    claim={selectedClaim}
                    submitting={submitting}
                    onReceipt={handlePartialReceipt}
                    onReconcile={handleReconciliation}
                  />
                )}
            </div>
          )}
        </div>

        {/* Right Rail */}
        <aside className="space-y-4" aria-label="Delivery tracking and quick actions">
          {/* 1. Active Delivery Card */}
          <section className="overflow-hidden rounded-2xl border border-[#dfeadf] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center justify-between gap-2 border-b border-[#d9e9db] bg-[#eef7ef] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#daf0dd] text-[#15803d]">
                  <TruckIcon className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold text-stone-900">Active Delivery</h2>
              </div>
              {selectedClaim && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-stone-800 ring-1 ring-[#d3e3d5]">
                  {shortClaimCode(selectedClaim.id)}
                </span>
              )}
            </div>

            {!selectedClaim ? (
              <div className="p-4 text-xs text-stone-500">
                No delivery selected. Claim a pickup to start tracking.
              </div>
            ) : selectedClaim.status === "CANCELLED" ? (
              <div className="p-4 text-xs">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#fce6e6] text-[#b91c1c]">
                    <XIcon className="h-3.5 w-3.5" />
                  </span>
                  <div>
                    <p className="font-bold text-stone-900">Delivery Cancelled</p>
                    <p className="mt-0.5 text-stone-600">
                      Reserved stock was returned to {selectedPointName}.
                    </p>
                    {cancelledEvent && (
                      <p className="mt-1 text-[11px] text-stone-500">
                        {formatShortTime(cancelledEvent.at)}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4">
                <ol className="relative space-y-4">
                  {/* Step 1: Pickup Confirmed */}
                  <li className="relative flex gap-3 pb-1">
                    <span
                      className={`absolute left-[11px] top-6 h-[calc(100%-6px)] w-[2px] ${
                        pickedUpEvent ||
                        selectedClaim.status === "PICKED_UP" ||
                        completedEvent
                          ? "bg-[#15803d]"
                          : "bg-stone-200"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#15803d] text-white">
                      <CheckIcon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-xs font-bold text-stone-900">Pickup Confirmed</p>
                        <span className="shrink-0 text-[11px] tabular-nums text-stone-500">
                          {formatShortTime(claimedEvent?.at ?? selectedClaim.createdAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone-600">
                        {selectedPointName} · {formatItemsLine(selectedClaim.lines)}
                      </p>
                    </div>
                  </li>

                  {/* Step 2: En Route */}
                  <li className="relative flex gap-3 pb-1">
                    <span
                      className={`absolute left-[11px] top-6 h-[calc(100%-6px)] w-[2px] ${
                        completedEvent ? "bg-[#15803d]" : "bg-stone-200"
                      }`}
                      aria-hidden="true"
                    />
                    {completedEvent ? (
                      <span className="relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#15803d] text-white">
                        <CheckIcon className="h-3.5 w-3.5" />
                      </span>
                    ) : selectedClaim.status === "PICKED_UP" ? (
                      <span className="relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[3px] border-[#15803d] bg-white">
                        <span className="h-2 w-2 rounded-full bg-[#15803d]" />
                      </span>
                    ) : (
                      <span className="relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-stone-300 bg-white" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p
                          className={`text-xs font-bold ${
                            selectedClaim.status === "CLAIMED"
                              ? "text-stone-500"
                              : "text-stone-900"
                          }`}
                        >
                          En Route
                        </p>
                        {pickedUpEvent && (
                          <span className="shrink-0 text-[11px] tabular-nums text-stone-500">
                            {formatShortTime(pickedUpEvent.at)}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone-600">
                        To {selectedShelterName}
                      </p>
                    </div>
                  </li>

                  {/* Step 3: Delivery & Confirmation */}
                  <li className="relative flex gap-3">
                    {completedEvent ? (
                      <span className="relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#15803d] text-white">
                        <CheckIcon className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <span className="relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-stone-300 bg-white" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p
                          className={`text-xs font-bold ${
                            completedEvent ? "text-stone-900" : "text-stone-500"
                          }`}
                        >
                          Delivery &amp; Confirmation
                        </p>
                        {completedEvent && (
                          <span className="shrink-0 text-[11px] tabular-nums text-stone-500">
                            {formatShortTime(completedEvent.at)}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone-600">
                        {completedEvent
                          ? selectedClaim.deliveryAcknowledgement
                            ? `Acknowledged by ${selectedClaim.deliveryAcknowledgement.acknowledgedByLabel}`
                            : deliveryStatusLabel(selectedClaim.status)
                          : "Mark items as delivered"}
                      </p>
                    </div>
                  </li>
                </ol>
              </div>
            )}
          </section>

          {/* 2. Quick Actions Card */}
          <section className="overflow-hidden rounded-2xl border border-[#e7ece4] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center gap-2 border-b border-[#f0e3b6] bg-[#fef9e8] px-4 py-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#faeab6] text-[#b45309]">
                <ZapIcon className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-sm font-bold text-stone-900">Quick Actions</h2>
            </div>
            <div className="grid grid-cols-3 gap-2 p-3">
              <button
                type="button"
                onClick={() => openModal("claim")}
                className={`btn-tactile flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[#cde3cf] bg-[#eef7ef] px-2 py-3 text-center transition-colors hover:bg-[#e1f1e3] ${focusRing}`}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#15803d] ring-1 ring-[#cce3cf]">
                  <PackageIcon className="h-4 w-4" />
                </span>
                <span className="text-[11px] font-bold leading-tight text-stone-800">
                  Claim Pickup
                </span>
              </button>

              <button
                type="button"
                onClick={() => openModal("record")}
                className={`btn-tactile flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[#cde3cf] bg-[#eef7ef] px-2 py-3 text-center transition-colors hover:bg-[#e1f1e3] ${focusRing}`}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#15803d] ring-1 ring-[#cce3cf]">
                  <CheckCircleIcon className="h-4 w-4" />
                </span>
                <span className="text-[11px] font-bold leading-tight text-stone-800">
                  Record Delivery
                </span>
              </button>

              <button
                type="button"
                onClick={() => openModal("reassign")}
                className={`btn-tactile flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[#edd996] bg-[#fef7df] px-2 py-3 text-center transition-colors hover:bg-[#fbefc6] ${focusRing}`}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#b45309] ring-1 ring-[#ebd58e]">
                  <RefreshCwIcon className="h-4 w-4" />
                </span>
                <span className="text-[11px] font-bold leading-tight text-stone-800">
                  Reassign
                </span>
              </button>
            </div>
          </section>

          {/* 3. Pending Pickups Card */}
          <section className="overflow-hidden rounded-2xl border border-[#e7ece4] bg-white shadow-[0_1px_2px_rgba(20,40,25,0.03)]">
            <div className="flex items-center gap-2 border-b border-[#f0e3b6] bg-[#fef9e8] px-4 py-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#faeab6] text-[#b45309]">
                <ClockIcon className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-sm font-bold text-stone-900">
                Pending Pickups ({scheduledClaims.length})
              </h2>
            </div>
            <div className="divide-y divide-[#edf1ec]">
              {scheduledClaims.length === 0 ? (
                <div className="p-4 text-xs text-stone-500">
                  <p>No scheduled pickups waiting right now.</p>
                  <button
                    type="button"
                    onClick={() => openModal("claim")}
                    className={`mt-2 font-semibold text-[#166534] underline ${focusRing}`}
                  >
                    Claim a pickup
                  </button>
                </div>
              ) : (
                scheduledClaims.map((claim) => {
                  const shelterName =
                    shelterMap.get(claim.shelterId)?.name ?? claim.shelterId;
                  return (
                    <button
                      key={claim.id}
                      type="button"
                      onClick={() => {
                        setSelectedClaimId(claim.id);
                        setActiveTab("scheduled");
                      }}
                      className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-[#f6fbf6] ${focusRing}`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-stone-900">
                          {shortClaimCode(claim.id)} – {shelterName}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] tabular-nums text-stone-600">
                          <ClockIcon className="h-3 w-3 shrink-0 text-stone-400" />
                          <span>{formatItemsLine(claim.lines)}</span>
                        </p>
                      </div>
                      <ChevronRightIcon className="h-4 w-4 shrink-0 text-stone-400" />
                    </button>
                  );
                })
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Quick Action Modals */}
      {quickModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={
            quickModal === "claim"
              ? "Claim Pickup"
              : quickModal === "record"
                ? "Record Delivery"
                : "Reassign Delivery"
          }
          onClick={() => setQuickModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#dce6da] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#edf1ec] pb-3">
              <div>
                <h3 className="text-base font-bold text-stone-900">
                  {quickModal === "claim"
                    ? "Claim Pickup"
                    : quickModal === "record"
                      ? "Record Delivery"
                      : "Reassign Delivery"}
                </h3>
                <p className="mt-0.5 text-xs text-stone-600">
                  {quickModal === "claim"
                    ? mode === "sample"
                      ? "Reserve stock from an active shelter request (Practice mode)."
                      : "Atomically reserve stock from a collection point for a shelter."
                    : quickModal === "record"
                      ? "Confirm delivery of a picked-up claim."
                      : "Release a scheduled pickup so another volunteer can claim it."}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setQuickModal(null)}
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

            {/* CLAIM PICKUP FORM */}
            {quickModal === "claim" && (
              <form onSubmit={(e) => void submitClaimPickup(e)} className="mt-4 space-y-3 text-xs">
                {rankedRequests.length === 0 ? (
                  <p className="rounded-xl bg-stone-50 p-3 text-stone-600">
                    No active shelter requests currently have coverable stock available.
                  </p>
                ) : (
                  <>
                    <label className="block font-semibold text-stone-700">
                      Shelter Request
                      <select
                        value={activeClaimRank?.request.id ?? ""}
                        onChange={(e) => {
                          const next = rankedRequests.find(
                            (r) => r.request.id === e.target.value,
                          );
                          setClaimReqId(e.target.value);
                          setClaimPointId(
                            next?.recommendedPoint?.collectionPoint.id ?? "",
                          );
                          setClaimQtyDraft({});
                        }}
                        className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                      >
                        {rankedRequests.map((item) => (
                          <option key={item.request.id} value={item.request.id}>
                            #{item.rank} {item.shelter.name} ({item.totals.outstanding} outstanding)
                          </option>
                        ))}
                      </select>
                    </label>

                    {activeClaimRank && (
                      <label className="block font-semibold text-stone-700">
                        Collection Point
                        <select
                          value={activeClaimPointCov?.collectionPoint.id ?? ""}
                          onChange={(e) => {
                            setClaimPointId(e.target.value);
                            setClaimQtyDraft({});
                          }}
                          className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                        >
                          {activeClaimRank.allPointCoverages
                            .filter((c) => c.totalCoveredUnits > 0)
                            .map((c) => (
                              <option
                                key={c.collectionPoint.id}
                                value={c.collectionPoint.id}
                              >
                                {c.collectionPoint.name} ({c.totalCoveredUnits} covered)
                              </option>
                            ))}
                        </select>
                      </label>
                    )}

                    {activeClaimPointCov && (
                      <div className="grid grid-cols-2 gap-3">
                        {activeClaimPointCov.items
                          .filter((l) => l.suggestedCover > 0)
                          .map((l) => (
                            <label
                              key={l.itemType}
                              className="block font-semibold capitalize text-stone-700"
                            >
                              {l.itemType} (max {l.suggestedCover})
                              <input
                                type="number"
                                min={0}
                                max={l.suggestedCover}
                                step={1}
                                value={
                                  claimQtyDraft[l.itemType] ??
                                  String(l.suggestedCover)
                                }
                                onChange={(e) =>
                                  setClaimQtyDraft((prev) => ({
                                    ...prev,
                                    [l.itemType]: e.target.value,
                                  }))
                                }
                                className={`mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 text-xs tabular-nums text-stone-900 ${focusRing}`}
                              />
                            </label>
                          ))}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setQuickModal(null)}
                        className="rounded-full border border-stone-300 px-4 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting || !handleClaimCoverage}
                        className="rounded-full bg-[#0d5b34] px-4 py-1.5 font-semibold text-white hover:bg-[#094728] disabled:opacity-50"
                      >
                        {mode === "sample" ? "Simulate Reserve" : "Reserve Pickup"}
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}

            {/* RECORD DELIVERY FORM */}
            {quickModal === "record" && (
              <form onSubmit={(e) => void submitRecordDelivery(e)} className="mt-4 space-y-3 text-xs">
                {inProgressClaims.length === 0 ? (
                  <div className="space-y-3">
                    <p className="rounded-xl bg-stone-50 p-3 text-stone-600">
                      No picked-up deliveries are currently en route. Mark a scheduled pickup as picked up first, or claim a new pickup.
                    </p>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => openModal("claim")}
                        className="rounded-full bg-[#0d5b34] px-4 py-1.5 font-semibold text-white hover:bg-[#094728]"
                      >
                        Claim Pickup
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <label className="block font-semibold text-stone-700">
                      Picked-Up Delivery
                      <select
                        value={recordClaimId}
                        onChange={(e) => setRecordClaimId(e.target.value)}
                        className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                      >
                        {inProgressClaims.map((c) => (
                          <option key={c.id} value={c.id}>
                            {shortClaimCode(c.id)} –{" "}
                            {shelterMap.get(c.shelterId)?.name ?? c.shelterId} (
                            {formatItemsLine(c.lines)})
                          </option>
                        ))}
                      </select>
                    </label>

                    {mode === "live" && recordTargetClaim && (
                      <label className="block font-semibold text-stone-700">
                        Shelter Recipient Acknowledgement (optional)
                        <input
                          type="text"
                          maxLength={80}
                          placeholder="Name or role at shelter"
                          value={ackLabelByClaim[recordTargetClaim.id] ?? ""}
                          onChange={(e) =>
                            setAckLabelByClaim((prev) => ({
                              ...prev,
                              [recordTargetClaim.id]: e.target.value,
                            }))
                          }
                          className={`mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                        />
                      </label>
                    )}

                    {recordTargetClaim?.receivedQuantities && (
                      <p className="rounded-xl border border-[#edd996] bg-[#fef7e0] p-2.5 text-[11px] text-[#705309]">
                        This delivery already has a partial receipt recorded. Use the{" "}
                        <strong>Account for items not received</strong> form on the delivery card to reconcile remaining items.
                      </p>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setQuickModal(null)}
                        className="rounded-full border border-stone-300 px-4 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={
                          submitting ||
                          !recordTargetClaim ||
                          Boolean(recordTargetClaim.receivedQuantities)
                        }
                        className="rounded-full bg-[#0d5b34] px-4 py-1.5 font-semibold text-white hover:bg-[#094728] disabled:opacity-50"
                      >
                        Confirm Delivery
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}

            {/* REASSIGN DELIVERY PANEL */}
            {quickModal === "reassign" && (
              <div className="mt-4 space-y-3 text-xs">
                {claims.length === 0 ? (
                  <p className="rounded-xl bg-stone-50 p-3 text-stone-600">
                    There are no deliveries available to reassign.
                  </p>
                ) : (
                  <>
                    <label className="block font-semibold text-stone-700">
                      Select Delivery
                      <select
                        value={reassignClaimId}
                        onChange={(e) => setReassignClaimId(e.target.value)}
                        className={`mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 ${focusRing}`}
                      >
                        {claims
                          .filter((c) => c.status === "CLAIMED" || c.status === "PICKED_UP")
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {shortClaimCode(c.id)} –{" "}
                              {shelterMap.get(c.shelterId)?.name ?? c.shelterId} (
                              {deliveryStatusLabel(c.status)})
                            </option>
                          ))}
                      </select>
                    </label>

                    {reassignTargetClaim?.status === "CLAIMED" && (
                      <div className="rounded-xl border border-[#edd996] bg-[#fef7e0] p-3 text-[11px] leading-relaxed text-[#705309]">
                        The backend binds claim ownership to the signed-in volunteer account and does not overwrite owners directly. To reassign safely with full inventory accounting, release this reservation back to stock so the next volunteer can claim it.
                      </div>
                    )}

                    {reassignTargetClaim?.status === "PICKED_UP" && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] leading-relaxed text-rose-900">
                        This delivery has already been <strong>picked up</strong>. Automatic reassignment or cancellation is disabled; coordinate directly with{" "}
                        <strong>{reassignTargetClaim.volunteerLabel}</strong>.
                      </div>
                    )}

                    {!canCancelClaim && reassignTargetClaim?.status === "CLAIMED" && (
                      <p className="text-[11px] text-rose-800">
                        Only coordinators can release scheduled claims for reassignment.
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                      {onOpenTonightsNeeds && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuickModal(null);
                            onOpenTonightsNeeds();
                          }}
                          className="rounded-full border border-stone-300 px-3.5 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
                        >
                          Open Tonight’s needs
                        </button>
                      )}
                      {canCancelClaim && reassignTargetClaim?.status === "CLAIMED" && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void submitReleaseForReassign()}
                          className="rounded-full bg-[#b45309] px-4 py-1.5 font-semibold text-white hover:bg-[#92400e] disabled:opacity-50"
                        >
                          Release for Reassignment
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
