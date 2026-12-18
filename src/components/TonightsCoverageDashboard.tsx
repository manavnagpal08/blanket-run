"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  calculateSplitCoveragePlan,
  filterCoverageItems,
  rankTonightsCoverage,
  summarizeDemand,
} from "@/lib/coverage";
import { coverageCsv } from "@/lib/coverage-export";
import { buildHandoff } from "@/lib/handoff";
import { isSnapshotRecent } from "@/lib/snapshot";
import { claimAttemptSlot, getClaimAttemptId } from "@/lib/claim-attempt";
import { toLocalDateTimeInput } from "@/lib/datetime";
import {
  SAMPLE_CLAIMS,
  SAMPLE_COLLECTION_POINTS,
  SAMPLE_INVENTORY,
  SAMPLE_NOW_ISO,
  SAMPLE_REQUESTS,
  SAMPLE_SHELTERS,
} from "@/lib/sample-data";
import type {
  Claim,
  ClaimLine,
  ClaimStatus,
  CollectionPoint,
  InventoryRecord,
  ItemType,
  PendingNeedChange,
  RequestPriority,
  Shelter,
  ShelterRequest,
} from "@/lib/types";

import {
  AwsInspectorRail,
  type AwsHealthSnapshot,
  type OperationTraceEntry,
} from "./AwsInspectorRail";
import { CoverageVisualBar } from "./CoverageVisualBar";
import { AlertIcon, ClockIcon, DatabaseIcon, PackageIcon, ShieldIcon, TruckIcon } from "./Icons";
import { InvariantAuditPanel } from "./InvariantAuditPanel";
import { type NavTab, SidebarNav } from "./SidebarNav";

type DataMode = "live" | "sample";

interface AuthUserView {
  userId: string;
  email: string;
  role: "coordinator" | "volunteer";
  orgId: string;
}

interface AuditEventView {
  at: string;
  actor: string;
  action: string;
  detail?: string;
}

function getCsrfTokenFromCookie(): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith("br_csrf="));
  return match ? decodeURIComponent(match.slice("br_csrf=".length)) : "";
}

function formatDateTime(iso: string, timeZone: string): string {
  try {
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
      timeZoneName: "short",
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

function formatRelativeDeadline(iso: string, now: Date): string {
  const diffMin = Math.round((Date.parse(iso) - now.getTime()) / 60_000);
  const absMin = Math.abs(diffMin);
  const h = Math.floor(absMin / 60);
  const m = absMin % 60;
  const span = h > 0 ? `${h}h ${m}m` : `${m}m`;
  return diffMin < 0 ? `Overdue by ${span}` : `Due in ${span}`;
}

export function TonightsCoverageDashboard() {
  const receiptOperationIds = useRef<Record<string, string>>({});
  const claimOperationIds = useRef<Record<string, string>>({});
  const [mode, setMode] = useState<DataMode>("sample");
  const [activeTab, setActiveTab] = useState<NavTab>("coverage");
  const [traces, setTraces] = useState<OperationTraceEntry[]>([]);
  const [health, setHealth] = useState<AwsHealthSnapshot | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUserView | null>(null);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [auditEvents, setAuditEvents] = useState<AuditEventView[]>([]);
  const [viewerRole, setViewerRole] = useState<"coordinator" | "volunteer" | null>(null);
  const [viewerSubject, setViewerSubject] = useState<string | null>(null);
  const [showManagePanel, setShowManagePanel] = useState(false);
  const [requestFilter, setRequestFilter] = useState<"all" | "urgent" | "review">("all");
  const [requestSearch, setRequestSearch] = useState("");
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [selectedPointByReq, setSelectedPointByReq] = useState<
    Record<string, string>
  >({});

  // Sample mode state
  const [sampleRequests, setSampleRequests] =
    useState<ShelterRequest[]>(SAMPLE_REQUESTS);
  const [sampleInventory, setSampleInventory] =
    useState<InventoryRecord[]>(SAMPLE_INVENTORY);
  const [sampleClaims, setSampleClaims] = useState<Claim[]>(SAMPLE_CLAIMS);

  const addTrace = useCallback(
    (entry: Omit<OperationTraceEntry, "id" | "at">) => {
      setTraces((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          at: new Date().toISOString(),
          ...entry,
        },
        ...prev.slice(0, 24),
      ]);
    },
    []
  );

  // Live DynamoDB state
  const [liveLoading, setLiveLoading] = useState(true);
  const [liveDataFresh, setLiveDataFresh] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [livePoints, setLivePoints] = useState<CollectionPoint[]>([]);
  const [liveInventory, setLiveInventory] = useState<InventoryRecord[]>([]);
  const [liveShelters, setLiveShelters] = useState<Shelter[]>([]);
  const [liveRequests, setLiveRequests] = useState<ShelterRequest[]>([]);
  const [liveClaims, setLiveClaims] = useState<Claim[]>([]);
  const [needAdjustItemByReq, setNeedAdjustItemByReq] = useState<
    Record<string, ItemType>
  >({});
  const [needAdjustQtyByReq, setNeedAdjustQtyByReq] = useState<
    Record<string, string>
  >({});
  const [invConditionNote, setInvConditionNote] = useState("");
  const [writeOffQty, setWriteOffQty] = useState("1");
  const [writeOffReason, setWriteOffReason] = useState("");
  const [customClaimQty, setCustomClaimQty] = useState<
    Record<string, Partial<Record<ItemType, string>>>
  >({});
  const [showArchivedClaims, setShowArchivedClaims] = useState(false);
  const [ackLabelByClaim, setAckLabelByClaim] = useState<Record<string, string>>({});
  const [printClaimId, setPrintClaimId] = useState<string | null>(null);
  const [s3ArchiveResult, setS3ArchiveResult] = useState<{
    bucket: string;
    key: string;
    presignedUrl: string;
    expiresInSeconds: number;
  } | null>(null);
  const [s3ArchiveHistory, setS3ArchiveHistory] = useState<
    Array<{
      key: string;
      lastModified: string;
      sizeBytes: number;
      presignedUrl: string;
      expiresInSeconds: number;
    }>
  >([]);

  // Coordinator form states (Live mode)
  const [cpName, setCpName] = useState("");
  const [cpArea, setCpArea] = useState("");
  const [invCpId, setInvCpId] = useState("");
  const [invItem, setInvItem] = useState<ItemType>("blankets");
  const [invQty, setInvQty] = useState("10");

  const [shelterName, setShelterName] = useState("");
  const [shelterArea, setShelterArea] = useState("");

  const [reqShelterId, setReqShelterId] = useState("");
  const [reqPriority, setReqPriority] = useState<RequestPriority>("urgent");
  const [reqNeededBy, setReqNeededBy] = useState(() => {
    const d = new Date(Date.now() + 4 * 60 * 60 * 1000);
    return toLocalDateTimeInput(d);
  });
  const [reqBlankets, setReqBlankets] = useState("20");
  const [reqJackets, setReqJackets] = useState("10");
  const [submitting, setSubmitting] = useState(false);

  const fetchLiveDashboard = useCallback(async () => {
    setLiveLoading(true);
    setLiveDataFresh(false);
    setLiveError(null);
    const t0 = performance.now();
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      const data = await res.json();
      const durationMs = Math.round(performance.now() - t0);
      if (res.status === 401) {
        addTrace({
          method: "GET",
          path: "/api/dashboard",
          status: 401,
          summary: "Unauthenticated — Cognito session required for Live AWS",
          durationMs,
        });
        setAuthUser(null);
        setViewerRole(null);
        setViewerSubject(null);
        setLivePoints([]);
        setLiveInventory([]);
        setLiveShelters([]);
        setLiveRequests([]);
        setLiveClaims([]);
        setAuditEvents([]);
        return;
      }
      if (!res.ok) {
        addTrace({
          method: "GET",
          path: "/api/dashboard",
          status: res.status,
          summary: data.error || "Dashboard fetch failed",
          durationMs,
        });
        throw new Error(data.error || "Failed to load DynamoDB data");
      }
      addTrace({
        method: "GET",
        path: "/api/dashboard",
        status: 200,
        summary: `Synced ${(data.requests ?? []).length} requests, ${(data.claims ?? []).length} claims from DynamoDB`,
        durationMs,
      });
      setLivePoints(data.collectionPoints ?? []);
      setLiveInventory(data.inventory ?? []);
      setLiveShelters(data.shelters ?? []);
      setLiveRequests(data.requests ?? []);
      setLiveClaims(data.claims ?? []);
      setAuditEvents(data.auditEvents ?? []);
      if (data.user) {
        setAuthUser(data.user);
        setViewerRole(data.user.role);
        setViewerSubject(data.user.userId);
      } else {
        setViewerRole(data.viewerRole === "coordinator" || data.viewerRole === "volunteer" ? data.viewerRole : null);
        setViewerSubject(typeof data.viewerSubject === "string" ? data.viewerSubject : null);
      }
      setLiveDataFresh(true);
      const syncedAt = new Date();
      setLastSyncedAt(syncedAt);
      setClockNow(syncedAt.getTime());

      if (data.collectionPoints?.length && !invCpId) {
        setInvCpId(data.collectionPoints[0].id);
      }
      if (data.shelters?.length && !reqShelterId) {
        setReqShelterId(data.shelters[0].id);
      }
    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : "Failed to load DynamoDB data"
      );
    } finally {
      setLiveLoading(false);
    }
  }, [invCpId, reqShelterId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const data = await res.json();
        if (active && data?.user) {
          setAuthUser(data.user);
          setViewerRole(data.user.role);
          setViewerSubject(data.user.userId);
          setMode("live");
        }
      } catch {
        // Stay in Sample Sandbox if /api/auth/me is unreachable
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const fetchHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as AwsHealthSnapshot;
        setHealth(data);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchHealth();
  }, [fetchHealth]);

  useEffect(() => {
    if (mode === "live") {
      void fetchLiveDashboard();
    }
  }, [mode, fetchLiveDashboard]);

  const activeCollectionPoints =
    mode === "sample" ? SAMPLE_COLLECTION_POINTS : livePoints;
  const activeInventory =
    mode === "sample" ? sampleInventory : liveInventory;
  const activeShelters = mode === "sample" ? SAMPLE_SHELTERS : liveShelters;
  const activeRequests = mode === "sample" ? sampleRequests : liveRequests;
  useEffect(() => {
    if (mode !== "live") return;
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [mode]);
  const referenceNow = useMemo(
    () => (mode === "sample" ? new Date(SAMPLE_NOW_ISO) : new Date(clockNow)),
    [mode, clockNow]
  );

  const rankedItems = useMemo(
    () =>
      rankTonightsCoverage({
        requests: activeRequests,
        shelters: activeShelters,
        collectionPoints: activeCollectionPoints,
        inventory: activeInventory,
        now: referenceNow,
      }),
    [
      activeRequests,
      activeShelters,
      activeCollectionPoints,
      activeInventory,
      referenceNow,
    ]
  );
  const visibleRankedItems = filterCoverageItems(rankedItems, requestFilter, requestSearch);
  const snapshotRecent = liveDataFresh && isSnapshotRecent(lastSyncedAt, clockNow);

  const stockSummary = useMemo(() => {
    return activeInventory.reduce(
      (acc, inv) => {
        acc[inv.itemType].available += inv.available;
        acc[inv.itemType].reserved += inv.reserved;
        acc[inv.itemType].delivered += inv.delivered;
        acc[inv.itemType].writtenOff += inv.writtenOff ?? 0;
        return acc;
      },
      {
        blankets: { available: 0, reserved: 0, delivered: 0, writtenOff: 0 },
        jackets: { available: 0, reserved: 0, delivered: 0, writtenOff: 0 },
      }
    );
  }, [activeInventory]);

  const demandSummary = useMemo(() => summarizeDemand(activeRequests), [activeRequests]);

  const exceptionQueueItems = useMemo(() => {
    const reqs = mode === "sample" ? sampleRequests : liveRequests;
    const shs = mode === "sample" ? SAMPLE_SHELTERS : liveShelters;
    const cls = mode === "sample" ? sampleClaims : liveClaims;
    const items: Array<{
      request: ShelterRequest;
      shelter: Shelter | undefined;
      pending: PendingNeedChange;
      currentRequested: number;
      reserved: number;
      fulfilled: number;
      affectedClaims: Claim[];
    }> = [];

    for (const req of reqs) {
      const pendingMap = req.pendingNeedChanges ?? {};
      for (const pending of Object.values(pendingMap)) {
        if (!pending) continue;
        const line = req.items.find((l) => l.itemType === pending.itemType);
        const affectedClaims = cls.filter(
          (c) =>
            c.requestId === req.id &&
            (c.status === "CLAIMED" || c.status === "PICKED_UP") &&
            c.lines.some((l) => l.itemType === pending.itemType && l.quantity > 0)
        );
        items.push({
          request: req,
          shelter: shs.find((s) => s.id === req.shelterId),
          pending,
          currentRequested: line?.requested ?? 0,
          reserved: line?.reserved ?? 0,
          fulfilled: line?.fulfilled ?? 0,
          affectedClaims,
        });
      }
    }

    return items.sort(
      (a, b) =>
        Date.parse(a.pending.requestedAt) - Date.parse(b.pending.requestedAt)
    );
  }, [mode, sampleRequests, liveRequests, liveShelters, sampleClaims, liveClaims]);

  async function postJson(url: string, body: unknown) {
    setSubmitting(true);
    setLiveError(null);
    setActionMessage(null);
    const t0 = performance.now();
    try {
      const csrf = getCsrfTokenFromCookie();
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      const durationMs = Math.round(performance.now() - t0);
      addTrace({
        method: "POST",
        path: url,
        status: res.status,
        summary: res.ok
          ? "Committed to DynamoDB"
          : data.error || "Request rejected",
        durationMs,
      });
      if (!res.ok) {
        const detail = data.details?.[0]?.message;
        if (res.status === 409) {
          await fetchLiveDashboard();
        }
        throw new Error(detail ? `${data.error}: ${detail}` : data.error);
      }
      await fetchLiveDashboard();
      return data;
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : "Request failed");
      return null;
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateCollectionPoint(e: React.FormEvent) {
    e.preventDefault();
    const res = await postJson("/api/collection-points", {
      name: cpName,
      areaLabel: cpArea,
    });
    if (res?.collectionPoint) {
      setCpName("");
      setCpArea("");
      setInvCpId(res.collectionPoint.id);
      setActionMessage(
        `Saved collection point "${res.collectionPoint.name}" to DynamoDB.`
      );
    }
  }

  async function handleAddInventory(e: React.FormEvent) {
    e.preventDefault();
    const qty = Number(invQty);
    const res = await postJson("/api/inventory", {
      collectionPointId: invCpId,
      itemType: invItem,
      quantityDelta: qty,
      ...(invConditionNote.trim() ? { conditionNote: invConditionNote.trim() } : {}),
    });
    if (res?.inventory) {
      setInvConditionNote("");
      setActionMessage(
        `Added ${qty} ${invItem} to DynamoDB inventory (available: ${res.inventory.available}).`
      );
    }
  }

  async function handleWriteOffStock(e: React.FormEvent) {
    e.preventDefault();
    const quantity = Number(writeOffQty);
    const res = await postJson("/api/inventory/write-off", {
      collectionPointId: invCpId,
      itemType: invItem,
      quantity,
      reason: writeOffReason,
    });
    if (res?.inventory) {
      setWriteOffReason("");
      setActionMessage(
        `Wrote off ${quantity} ${invItem} (${res.inventory.available} available remaining).`
      );
    }
  }

  async function handleCreateShelter(e: React.FormEvent) {
    e.preventDefault();
    const res = await postJson("/api/shelters", {
      name: shelterName,
      areaLabel: shelterArea,
    });
    if (res?.shelter) {
      setShelterName("");
      setShelterArea("");
      setReqShelterId(res.shelter.id);
      setActionMessage(`Saved shelter "${res.shelter.name}" to DynamoDB.`);
    }
  }

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    const items: Array<{ itemType: ItemType; requested: number }> = [];
    const bQty = Number(reqBlankets);
    const jQty = Number(reqJackets);
    if (bQty > 0) items.push({ itemType: "blankets", requested: bQty });
    if (jQty > 0) items.push({ itemType: "jackets", requested: jQty });

    const isoNeededBy = new Date(reqNeededBy).toISOString();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

    const res = await postJson("/api/requests", {
      shelterId: reqShelterId,
      priority: reqPriority,
      neededBy: isoNeededBy,
      timezone: tz,
      items,
    });
    if (res?.request) {
      setActionMessage("Saved shelter request to DynamoDB.");
    }
  }

  async function handleReconfirm(requestId: string) {
    if (mode === "sample") {
      setSampleRequests((prev) =>
        prev.map((req) =>
          req.id === requestId
            ? {
                ...req,
                lastConfirmedAt: SAMPLE_NOW_ISO,
                lastConfirmedBy: "Coordinator Demo (In-Memory)",
                updatedAt: SAMPLE_NOW_ISO,
              }
            : req
        )
      );
      return;
    }

    const res = await postJson(`/api/requests/${requestId}/reconfirm`, {});
    if (res?.request) {
      setActionMessage("Reconfirmation timestamp saved to DynamoDB.");
    }
  }

  async function handleRunCompetingRace() {
    setLiveError(null);
    setActionMessage(null);
    if (mode === "sample") {
      // Simulate two concurrent volunteers competing for the same 10 blankets
      const t0 = performance.now();
      await handleClaimCoverage({
        collectionPointId: "cp-sample-northside",
        shelterId: "sh-sample-cedar",
        requestId: "req-sample-cedar-1",
        lines: [{ itemType: "blankets", quantity: 10 }],
      });
      addTrace({
        method: "SIM",
        path: "/api/claims (Worker B)",
        status: 409,
        summary: "Competing claim rejected by ConditionExpression (available >= qty); 0 partial writes",
        durationMs: Math.max(12, Math.round(performance.now() - t0) + 19),
      });
      setLiveError(
        "Competing Claim Race (2x parallel): Worker A reserved 10 blankets (201 Created); Worker B rejected (409 Conflict) with zero partial writes."
      );
      return;
    }

    // Live AWS: fire two real simultaneous POST /api/claims with DIFFERENT idempotency keys
    const target = rankedItems.find(
      (r) => r.recommendedPoint && r.recommendedPoint.totalCoveredUnits > 0
    );
    if (!target || !target.recommendedPoint) {
      setLiveError("Need at least 1 active request and available stock in DynamoDB to run a live race.");
      return;
    }
    const line = target.recommendedPoint.items.find((i) => i.suggestedCover > 0);
    if (!line) return;
    // Claim full suggestedCover from both workers simultaneously so at most 1 can win!
    const payloadBase = {
      collectionPointId: target.recommendedPoint.collectionPoint.id,
      shelterId: target.shelter.id,
      requestId: target.request.id,
      lines: [{ itemType: line.itemType, quantity: line.suggestedCover }],
    };
    const csrf = getCsrfTokenFromCookie();
    const headers = {
      "Content-Type": "application/json",
      ...(csrf ? { "X-CSRF-Token": csrf } : {}),
    };
    setSubmitting(true);
    try {
      const t0 = performance.now();
      const [resA, resB] = await Promise.all([
        fetch("/api/claims", {
          method: "POST",
          headers,
          body: JSON.stringify({ ...payloadBase, idempotencyKey: crypto.randomUUID() }),
        }),
        fetch("/api/claims", {
          method: "POST",
          headers,
          body: JSON.stringify({ ...payloadBase, idempotencyKey: crypto.randomUUID() }),
        }),
      ]);
      const dur = Math.round(performance.now() - t0);
      addTrace({
        method: "POST",
        path: "/api/claims (Race A)",
        status: resA.status,
        summary: resA.ok ? "Winner committed TransactWriteItems" : "Rejected by ConditionExpression",
        durationMs: dur,
      });
      addTrace({
        method: "POST",
        path: "/api/claims (Race B)",
        status: resB.status,
        summary: resB.ok ? "Winner committed TransactWriteItems" : "Rejected by ConditionExpression",
        durationMs: dur,
      });
      setActionMessage(`Live DynamoDB 2x Race complete: HTTP ${resA.status} vs HTTP ${resB.status}.`);
      await fetchLiveDashboard();
      await fetchHealth();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRunIdempotencyReplay() {
    setLiveError(null);
    setActionMessage(null);
    if (mode === "sample") {
      await handleClaimCoverage({
        collectionPointId: "cp-sample-northside",
        shelterId: "sh-sample-cedar",
        requestId: "req-sample-cedar-1",
        lines: [{ itemType: "blankets", quantity: 5 }],
      });
      addTrace({
        method: "SIM",
        path: "/api/claims (Retry)",
        status: 200,
        summary: "Idempotent replay: same SHA-256 payloadHash returned existing claim (0 extra reserved)",
        durationMs: 14,
      });
      setActionMessage("Idempotency Replay: 2x same-key requests reserved 5 blankets ONCE (201 + 200 Replay).");
      return;
    }

    const target = rankedItems.find(
      (r) => r.recommendedPoint && r.recommendedPoint.totalCoveredUnits > 0
    );
    if (!target || !target.recommendedPoint) {
      setLiveError("Need at least 1 active request and available stock in DynamoDB to run idempotency replay.");
      return;
    }
    const line = target.recommendedPoint.items.find((i) => i.suggestedCover > 0);
    if (!line) return;
    const sharedKey = crypto.randomUUID();
    const payload = {
      collectionPointId: target.recommendedPoint.collectionPoint.id,
      shelterId: target.shelter.id,
      requestId: target.request.id,
      idempotencyKey: sharedKey,
      lines: [{ itemType: line.itemType, quantity: 1 }],
    };
    const csrf = getCsrfTokenFromCookie();
    const headers = {
      "Content-Type": "application/json",
      ...(csrf ? { "X-CSRF-Token": csrf } : {}),
    };
    setSubmitting(true);
    try {
      const t0 = performance.now();
      const [r1, r2] = await Promise.all([
        fetch("/api/claims", { method: "POST", headers, body: JSON.stringify(payload) }),
        fetch("/api/claims", { method: "POST", headers, body: JSON.stringify(payload) }),
      ]);
      const dur = Math.round(performance.now() - t0);
      addTrace({
        method: "POST",
        path: "/api/claims (Key #1)",
        status: r1.status,
        summary: "Same-key simultaneous call #1",
        durationMs: dur,
      });
      addTrace({
        method: "POST",
        path: "/api/claims (Key #2)",
        status: r2.status,
        summary: "Same-key simultaneous call #2 (idempotent replay)",
        durationMs: dur,
      });
      setActionMessage(`Live Idempotency Test: HTTP ${r1.status} + HTTP ${r2.status} (reserved 1 unit once).`);
      await fetchLiveDashboard();
      await fetchHealth();
    } finally {
      setSubmitting(false);
    }
  }

  function handleTriggerSampleException() {
    const nowIso = SAMPLE_NOW_ISO;
    setSampleRequests((prev) =>
      prev.map((req) =>
        req.id === "req-sample-riverbend-1"
          ? {
              ...req,
              pendingNeedChanges: {
                ...(req.pendingNeedChanges ?? {}),
                blankets: {
                  itemType: "blankets",
                  proposedRequested: 3,
                  committedQuantity: 6,
                  hasPickedUpClaim: true,
                  reason:
                    "Coordinator review needed: proposed 3 blankets, but 6 already committed (including PICKED_UP stock). Manual coordination with the volunteer is needed; no automatic cancellation, rerouting, or notification was sent.",
                  requestedAt: nowIso,
                  requestedBy: "Coordinator Demo (Sample)",
                },
              },
            }
          : req
      )
    );
    setActiveTab("exceptions");
    setLiveError(
      "Coordinator review needed (blankets): proposed 3, but 6 already committed (PICKED_UP). Switched to Exception Queue."
    );
    addTrace({
      method: "SIM",
      path: "/api/requests/req-sample-riverbend-1/change-need",
      status: 200,
      summary: "Persisted Coordinator Exception (reviewRequired=true, hasPickedUpClaim=true)",
      durationMs: 16,
    });
  }

  function handleResetSample() {
    setSampleRequests(SAMPLE_REQUESTS);
    setSampleInventory(SAMPLE_INVENTORY);
    setSampleClaims(SAMPLE_CLAIMS);
    setLiveError(null);
    setActionMessage("Sample sandbox reset to initial fictional scenario.");
    addTrace({
      method: "SIM",
      path: "/sample/reset",
      status: 200,
      summary: "Reset in-memory fictional scenario",
      durationMs: 4,
    });
  }

  async function handleSeedLiveDemo() {
    const res = await postJson("/api/seed-demo", {});
    if (res?.seeded) {
      setActionMessage(
        "Seeded fictional winter-storm scenario (2 collection points, 2 urgent shelters including 28h stale request) into DynamoDB."
      );
      await fetchHealth();
    }
  }

  const fetchS3ArchiveHistory = useCallback(async () => {
    try {
      const res = await fetch("/api/handoff/archive", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setS3ArchiveHistory(data.items ?? []);
    } catch {
      // Non-blocking
    }
  }, []);

  async function handleArchiveToS3() {
    const res = await postJson("/api/handoff/archive", {});
    if (res?.presignedUrl) {
      setS3ArchiveResult(res);
      setActionMessage(
        `Archived shift handoff snapshot to private S3 (${res.bucket}). 60s presigned download link ready below.`
      );
      await Promise.all([fetchHealth(), fetchS3ArchiveHistory()]);
    }
  }

  async function handleEscalateStale() {
    const res = await postJson("/api/requests/escalate-stale", {});
    if (res) {
      setActionMessage(
        res.escalatedCount > 0
          ? `Escalated ${res.escalatedCount} stale request(s) (>18h) to Urgent in DynamoDB.`
          : "No non-urgent stale requests (>18h) needed escalation."
      );
      await fetchHealth();
    }
  }

  async function handleClaimCoverage(params: {
    collectionPointId: string;
    shelterId: string;
    requestId: string;
    lines: ClaimLine[];
  }) {
    if (params.lines.length === 0) return;

    if (mode === "sample") {
      setLiveError(null);
      const claimId = `claim-sample-${Date.now()}`;
      const nowIso = SAMPLE_NOW_ISO;
      setSampleInventory((prev) =>
        prev.map((inv) => {
          if (inv.collectionPointId !== params.collectionPointId) return inv;
          const line = params.lines.find((l) => l.itemType === inv.itemType);
          if (!line) return inv;
          return {
            ...inv,
            available: Math.max(0, inv.available - line.quantity),
            reserved: inv.reserved + line.quantity,
            updatedAt: nowIso,
          };
        })
      );
      setSampleRequests((prev) =>
        prev.map((req) => {
          if (req.id !== params.requestId) return req;
          return {
            ...req,
            items: req.items.map((item) => {
              const line = params.lines.find((l) => l.itemType === item.itemType);
              if (!line) return item;
              return { ...item, reserved: item.reserved + line.quantity };
            }),
            updatedAt: nowIso,
          };
        })
      );
      setSampleClaims((prev) => [
        {
          id: claimId,
          collectionPointId: params.collectionPointId,
          shelterId: params.shelterId,
          requestId: params.requestId,
          volunteerLabel: "Volunteer Sandbox (Sample)",
          status: "CLAIMED",
          lines: params.lines,
          idempotencyKey: `sample-${Date.now()}`,
          statusHistory: [
            { status: "CLAIMED", at: nowIso, actor: "Volunteer Sandbox (Sample)" },
          ],
          isSample: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        ...prev,
      ]);
      const summary = params.lines.map((l) => `${l.quantity} ${l.itemType}`).join(", ");
      setActionMessage(`Sample sandbox: reserved ${summary} (in-memory only).`);
      addTrace({
        method: "SIM",
        path: "/api/claims",
        status: 201,
        summary: `Simulated atomic reservation: ${summary}`,
        durationMs: 12,
      });
      return;
    }

    if (!viewerSubject || !ensureRecentSnapshot()) return;
    const slot = claimAttemptSlot({ ...params, viewerSubject });
    const createId = () => crypto.randomUUID();
    let idempotencyKey: string;
    try {
      idempotencyKey = getClaimAttemptId(window.sessionStorage, slot, createId);
    } catch {
      idempotencyKey = claimOperationIds.current[slot] ?? createId();
      claimOperationIds.current[slot] = idempotencyKey;
    }

    const res = await postJson("/api/claims", {
      collectionPointId: params.collectionPointId,
      shelterId: params.shelterId,
      requestId: params.requestId,
      idempotencyKey,
      lines: params.lines,
    });
    if (res?.claim) {
      try { window.sessionStorage.removeItem(slot); } catch { /* storage unavailable */ }
      delete claimOperationIds.current[slot];
      const summary = (res.claim.lines as ClaimLine[])
        .map((l) => `${l.quantity} ${l.itemType}`)
        .join(", ");
      setActionMessage(
        res.idempotentReplay
          ? `Idempotent replay: existing claim returned (${summary}).`
          : `Reserved ${summary} in DynamoDB.`
      );
    }
  }

  async function handleTransitionClaim(
    claimId: string,
    targetStatus: Exclude<ClaimStatus, "CLAIMED">
  ) {
    if (mode === "sample") {
      const target = sampleClaims.find((c) => c.id === claimId);
      if (!target) return;
      const nowIso = SAMPLE_NOW_ISO;
      if (targetStatus === "DELIVERED" || targetStatus === "CANCELLED") {
        setSampleInventory((prev) =>
          prev.map((inv) => {
            if (inv.collectionPointId !== target.collectionPointId) return inv;
            const line = target.lines.find((l) => l.itemType === inv.itemType);
            if (!line) return inv;
            return targetStatus === "DELIVERED"
              ? {
                  ...inv,
                  reserved: Math.max(0, inv.reserved - line.quantity),
                  delivered: inv.delivered + line.quantity,
                }
              : {
                  ...inv,
                  available: inv.available + line.quantity,
                  reserved: Math.max(0, inv.reserved - line.quantity),
                };
          })
        );
        setSampleRequests((prev) =>
          prev.map((req) => {
            if (req.id !== target.requestId) return req;
            return {
              ...req,
              items: req.items.map((item) => {
                const line = target.lines.find((l) => l.itemType === item.itemType);
                if (!line) return item;
                return targetStatus === "DELIVERED"
                  ? {
                      ...item,
                      reserved: Math.max(0, item.reserved - line.quantity),
                      fulfilled: item.fulfilled + line.quantity,
                    }
                  : {
                      ...item,
                      reserved: Math.max(0, item.reserved - line.quantity),
                    };
              }),
            };
          })
        );
      }
      setSampleClaims((prev) =>
        prev.map((c) =>
          c.id === claimId ? { ...c, status: targetStatus, updatedAt: nowIso } : c
        )
      );
      setActionMessage(`Sample sandbox: claim updated to ${targetStatus}.`);
      addTrace({
        method: "SIM",
        path: `/api/claims/${claimId.slice(0, 10)}/transition`,
        status: 200,
        summary: `Simulated transition -> ${targetStatus}`,
        durationMs: 9,
      });
      return;
    }

    const ack = ackLabelByClaim[claimId]?.trim();
    const res = await postJson(`/api/claims/${claimId}/transition`, {
      targetStatus,
      ...(targetStatus === "DELIVERED" && ack
        ? { acknowledgedByLabel: ack }
        : {}),
    });
    if (res?.claim) {
      setActionMessage(`Claim updated to ${res.claim.status} in DynamoDB.`);
    }
  }

  async function handlePartialReceipt(e: React.FormEvent<HTMLFormElement>, claim: Claim) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const lines = claim.lines.map(line => ({ itemType: line.itemType, quantity: Number(form.get(line.itemType) || 0) }));
    const discrepancy = String(form.get("discrepancy") || "");
    const key = JSON.stringify({ claimId: claim.id, lines, discrepancy });
    const operationId = receiptOperationIds.current[key] ?? crypto.randomUUID();
    receiptOperationIds.current[key] = operationId;
    const response = await postJson(`/api/claims/${claim.id}/receipt`, { operationId, lines, discrepancy });
    if (response) { delete receiptOperationIds.current[key]; setActionMessage("Receipt recorded as self-reported. Unreceived items remain reserved."); }
  }

  async function handleProposeNeedChange(
    requestId: string,
    itemType: ItemType,
    rawQty: string
  ) {
    const proposedRequested = Number(rawQty);
    if (mode === "sample") {
      const targetReq = sampleRequests.find((r) => r.id === requestId);
      const line = targetReq?.items.find((i) => i.itemType === itemType);
      if (!targetReq || !line) return;
      const committed = line.reserved + line.fulfilled;
      if (proposedRequested >= committed) {
        setSampleRequests((prev) =>
          prev.map((r) => {
            if (r.id !== requestId) return r;
            const nextPending = { ...(r.pendingNeedChanges ?? {}) };
            delete nextPending[itemType];
            return {
              ...r,
              pendingNeedChanges: nextPending,
              items: r.items.map((l) =>
                l.itemType === itemType ? { ...l, requested: proposedRequested } : l
              ),
            };
          })
        );
        setActionMessage(`Sample sandbox: updated ${itemType} need to ${proposedRequested}.`);
      } else {
        const hasPickedUpClaim = sampleClaims.some(
          (c) =>
            c.requestId === requestId &&
            c.status === "PICKED_UP" &&
            c.lines.some((l) => l.itemType === itemType && l.quantity > 0)
        );
        const reason = hasPickedUpClaim
          ? `Coordinator review needed: proposed ${proposedRequested} ${itemType}, but ${committed} already committed (including PICKED_UP stock). Manual coordination with the volunteer is needed; no automatic cancellation, rerouting, or notification was sent.`
          : `Coordinator review needed: proposed ${proposedRequested} ${itemType}, but ${committed} already committed. Cancel an active CLAIMED pickup to release its reservation, then retry.`;
        setSampleRequests((prev) =>
          prev.map((r) =>
            r.id === requestId
              ? {
                  ...r,
                  pendingNeedChanges: {
                    ...(r.pendingNeedChanges ?? {}),
                    [itemType]: {
                      itemType,
                      proposedRequested,
                      committedQuantity: committed,
                      hasPickedUpClaim,
                      reason,
                      requestedAt: SAMPLE_NOW_ISO,
                      requestedBy: "Coordinator Demo (Sample)",
                    },
                  },
                }
              : r
          )
        );
        setLiveError(reason);
      }
      return;
    }

    const res = await postJson(`/api/requests/${requestId}/change-need`, {
      itemType,
      proposedRequested,
      actor: "Coordinator (Local Demo)",
    });
    if (res?.reviewRequired && res?.pendingChange) {
      setLiveError(res.pendingChange.reason);
    } else if (res?.applied) {
      setActionMessage(
        `Updated ${itemType} requested quantity to ${proposedRequested} in DynamoDB.`
      );
    }
  }

  async function handleWithdrawNeedChange(
    requestId: string,
    itemType: ItemType
  ) {
    if (mode === "sample") {
      setSampleRequests((prev) =>
        prev.map((r) => {
          if (r.id !== requestId) return r;
          const nextPending = { ...(r.pendingNeedChanges ?? {}) };
          delete nextPending[itemType];
          return { ...r, pendingNeedChanges: nextPending };
        })
      );
      setActionMessage(`Sample sandbox: withdrew proposed ${itemType} change without altering stock.`);
      return;
    }

    const res = await postJson(`/api/requests/${requestId}/withdraw-need`, {
      itemType,
      actor: "Coordinator (Local Demo)",
    });
    if (res?.withdrawn) {
      setActionMessage(
        `Withdrew proposed ${itemType} change at ${res.resolvedAt}. Stock and claim quantities were not altered.`
      );
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setLiveError(null);
    setActionMessage(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Sign-in failed");
      }
      setLoginPassword("");
      setAuthUser(data.user);
      setViewerRole(data.user.role);
      setViewerSubject(data.user.userId);
      setActionMessage(`Signed in as ${data.user.email} (${data.user.role}, ${data.user.orgId}).`);
      await fetchLiveDashboard();
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthUser(null);
    setViewerRole(null);
    setViewerSubject(null);
    setLivePoints([]);
    setLiveInventory([]);
    setLiveShelters([]);
    setLiveRequests([]);
    setLiveClaims([]);
    setAuditEvents([]);
    setActionMessage("Signed out.");
  }

  function ensureRecentSnapshot(): boolean {
    const now = Date.now();
    if (liveDataFresh && isSnapshotRecent(lastSyncedAt, now)) return true;
    setClockNow(now);
    setLiveError("The dashboard snapshot is out of date. Refresh before continuing.");
    return false;
  }

  const focusRing =
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900";

  return (
    <div className="min-h-screen">
      {/* Translucent Sticky Top Bar */}
      <nav
        aria-label="Workspace controls"
        className="chrome-translucent sticky top-0 z-20 border-b border-stone-200/80"
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-900 text-base font-semibold text-white">✳</span>
            <span className="text-sm font-semibold tracking-tight text-stone-900">
              Blanket Run
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                mode === "live"
                  ? "bg-emerald-100 text-emerald-900"
                  : "bg-amber-100 text-amber-900"
              }`}
            >
              {mode === "live" ? "Live AWS DynamoDB" : "Sample Data (Fictional)"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Data source mode"
              className="inline-flex rounded-xl border border-stone-300/90 bg-white p-0.5 shadow-xs"
            >
              <button
                type="button"
                onClick={() => setMode("live")}
                className={`btn-tactile rounded-lg px-3 py-1.5 text-xs font-semibold ${focusRing} ${
                  mode === "live"
                    ? "bg-stone-900 text-white"
                    : "text-stone-700 hover:bg-stone-100"
                }`}
              >
                Live AWS
              </button>
              <button
                type="button"
                onClick={() => setMode("sample")}
                className={`btn-tactile rounded-lg px-3 py-1.5 text-xs font-semibold ${focusRing} ${
                  mode === "sample"
                    ? "bg-amber-600 text-white"
                    : "text-stone-700 hover:bg-stone-100"
                }`}
              >
                Sample Demo
              </button>
            </div>

            {mode === "live" && (
              <>
                {viewerRole === "coordinator" && <button
                  type="button"
                  onClick={() => setShowManagePanel((v) => !v)}
                  aria-expanded={showManagePanel}
                  className={`btn-tactile rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-900 hover:bg-stone-50 ${focusRing}`}
                >
                  {showManagePanel ? "Hide Supply Forms" : "Add Stock / Needs"}
                </button>}
                {viewerRole === "coordinator" && <button
                  type="button"
                  disabled={!snapshotRecent || liveLoading}
                  onClick={() => {
                    if (!ensureRecentSnapshot()) return;
                    const csv = coverageCsv(liveRequests, liveShelters);
                    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "blanket-run-needs-snapshot.csv";
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  }}
                  className={`btn-tactile rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50 ${focusRing}`}
                >Export needs snapshot</button>}
                {viewerRole === "coordinator" && <button
                  type="button"
                  disabled={!snapshotRecent || liveLoading || !lastSyncedAt}
                  onClick={async () => {
                    if (!lastSyncedAt || !ensureRecentSnapshot()) return;
                    try {
                      await navigator.clipboard.writeText(buildHandoff({
                        syncedAt: lastSyncedAt,
                        blankets: stockSummary.blankets.available,
                        jackets: stockSummary.jackets.available,
                        outstanding: demandSummary.outstanding,
                        reserved: demandSummary.reserved,
                        fulfilled: demandSummary.fulfilled,
                        writtenOff: stockSummary.blankets.writtenOff + stockSummary.jackets.writtenOff,
                        unresolved: liveRequests.reduce((count, request) => count + Object.keys(request.pendingNeedChanges ?? {}).length, 0),
                      }));
                      setActionMessage("Shift handoff copied. It contains aggregate counts only.");
                    } catch {
                      setLiveError("Could not copy the handoff. Check clipboard permissions and try again.");
                    }
                  }}
                  className={`btn-tactile rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50 ${focusRing}`}
                >Copy shift handoff</button>}
                <button
                  type="button"
                  onClick={() => void fetchLiveDashboard()}
                  disabled={liveLoading}
                  className={`btn-tactile rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50 ${focusRing}`}
                >
                  {liveLoading ? "Syncing..." : "Refresh"}
                </button>
                {authUser && (
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className={`btn-tactile rounded-xl border border-stone-300 bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 ${focusRing}`}
                  >
                    Sign Out ({authUser.role})
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </nav>

      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <SidebarNav
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            mode={mode}
            onSelectMode={setMode}
            authUser={authUser}
            onLogout={() => void handleLogout()}
            counts={{
              coverage: rankedItems.length,
              runs: mode === "sample" ? sampleClaims.length : liveClaims.length,
              exceptions: exceptionQueueItems.length,
              points: activeCollectionPoints.length,
              audit: auditEvents.length,
            }}
          />
          <div className="min-w-0 flex-1">
        {/* Data Source Context Notice */}
        {mode === "sample" ? (
          <div
            role="status"
            className="mb-6 rounded-2xl border border-amber-300/90 bg-amber-50/90 p-4 text-sm text-amber-950"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                Fictional Sample Data — In-Memory Preview
              </span>
              <span className="text-xs text-amber-800">
                Reference time:{" "}
                {formatDateTime(SAMPLE_NOW_ISO, "Asia/Kolkata")}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              Organizations, quantities, and claims in this view are fictional.
              Switch to <strong>Live AWS</strong> to persist real records and
              atomic claims to DynamoDB.
            </p>
          </div>
        ) : (
          <div
            role="status"
            className="mb-6 rounded-2xl border border-stone-200 bg-white p-4 text-xs text-stone-700 shadow-xs"
          >
            <span className="font-semibold text-stone-900">
              {authUser
                ? `${authUser.email} (${authUser.role} · ${authUser.orgId})`
                : "Sign in required for Live AWS DynamoDB"}:
            </span>{" "}
            {authUser ? (
              <>
                Connected to AWS DynamoDB.{" "}
                {lastSyncedAt
                  ? `Last refreshed at ${lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`
                  : "Live data has not been refreshed."}{" "}
                {lastSyncedAt && !snapshotRecent
                  ? "Refresh before reserving or exporting; this snapshot may be out of date. "
                  : ""}
                Keep this local demo limited to fictional data.
              </>
            ) : (
              "Authenticate with your Cognito demo account below, or switch to Sample Demo."
            )}
          </div>
        )}

        {/* Cognito Sign-In Form when unauthenticated in Live mode */}
        {mode === "live" && !authUser && !liveLoading && (
          <section
            aria-label="Sign in"
            className="mb-8 rounded-2xl border border-stone-200 bg-white p-6 shadow-xs"
          >
            <h2 className="text-base font-bold text-stone-900">
              Sign in with Amazon Cognito
            </h2>
            <p className="mt-1 text-xs text-stone-600">
              Roles (<code>coordinator</code> / <code>volunteer</code>) and
              organization membership are verified server-side from Cognito JWTs.
            </p>
            <form
              onSubmit={handleLogin}
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              <input
                type="email"
                required
                autoComplete="username"
                placeholder="Email (e.g. coordinator@demo.local)"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className={`rounded-xl border border-stone-300 px-3 py-2 text-xs ${focusRing}`}
              />
              <input
                type="password"
                required
                autoComplete="current-password"
                placeholder="Password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className={`rounded-xl border border-stone-300 px-3 py-2 text-xs ${focusRing}`}
              />
              <button
                type="submit"
                disabled={submitting}
                className={`btn-tactile rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 ${focusRing}`}
              >
                {submitting ? "Signing in..." : "Sign In"}
              </button>
            </form>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
              <span>Demo accounts (fill email):</span>
              {[
                { email: "coordinator@demo.local", label: "Coordinator (org-north)" },
                { email: "volunteer-a@demo.local", label: "Volunteer A (org-north)" },
                { email: "volunteer-b@demo.local", label: "Volunteer B (org-north)" },
                { email: "other-org@demo.local", label: "Other Org (org-south)" },
              ].map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => setLoginEmail(acct.email)}
                  className="rounded-lg border border-stone-200 bg-stone-50 px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
                >
                  {acct.label}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Inline Feedback Banners */}
        {liveError && (
          <div
            role="alert"
            className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-950"
          >
            <div>
              <strong className="font-semibold">Action blocked: </strong>
              {liveError}
            </div>
            <button
              type="button"
              onClick={() => setLiveError(null)}
              aria-label="Dismiss error"
              className={`rounded-lg px-2 py-0.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 ${focusRing}`}
            >
              Dismiss
            </button>
          </div>
        )}

        {actionMessage && (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
          >
            <div>
              <strong className="font-semibold">Saved: </strong>
              {actionMessage}
            </div>
            <button
              type="button"
              onClick={() => setActionMessage(null)}
              aria-label="Dismiss confirmation"
              className={`rounded-lg px-2 py-0.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 ${focusRing}`}
            >
              Dismiss
            </button>
          </div>
        )}

        {s3ArchiveResult && mode === "live" && (
          <div
            role="status"
            className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-300 bg-white px-4 py-3 text-xs shadow-xs"
          >
            <div>
              <strong className="text-stone-900">Private S3 Archive Ready:</strong>{" "}
              <code className="font-mono text-stone-600">{s3ArchiveResult.key}</code>
            </div>
            <a
              href={s3ArchiveResult.presignedUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-emerald-800 px-3 py-1.5 font-semibold text-white hover:bg-emerald-900"
            >
              Download JSON ({s3ArchiveResult.expiresInSeconds}s Presigned URL)
            </a>
          </div>
        )}

        {/* Header */}
        <header className="dashboard-intro mb-6 overflow-hidden rounded-3xl border border-emerald-900/10 px-5 py-6 sm:px-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-800">
                <ShieldIcon className="h-3.5 w-3.5" />
                Winter relief command center
              </p>
              <h1 className="display-heading text-3xl font-bold text-stone-900 sm:text-4xl">
                Tonight&apos;s Coverage
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-stone-700">
                Prioritized shelter needs, atomic stock reservations, and live exception resolution.
              </p>
            </div>
            <div className="no-print flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("coverage")}
                className={`btn-tactile inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${focusRing} ${
                  activeTab === "coverage"
                    ? "bg-stone-900 text-white"
                    : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                <ClockIcon className="h-3.5 w-3.5" />
                Coverage ({rankedItems.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("runs")}
                className={`btn-tactile inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${focusRing} ${
                  activeTab === "runs"
                    ? "bg-stone-900 text-white"
                    : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                <TruckIcon className="h-3.5 w-3.5" />
                Runs ({mode === "sample" ? sampleClaims.length : liveClaims.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("points")}
                className={`btn-tactile inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${focusRing} ${
                  activeTab === "points"
                    ? "bg-stone-900 text-white"
                    : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                <PackageIcon className="h-3.5 w-3.5" />
                Points ({activeCollectionPoints.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("exceptions")}
                className={`btn-tactile inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${focusRing} ${
                  activeTab === "exceptions"
                    ? "bg-amber-700 text-white"
                    : "border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                }`}
              >
                <AlertIcon className="h-3.5 w-3.5" />
                Exceptions ({exceptionQueueItems.length})
              </button>
              {mode === "live" && viewerRole === "coordinator" && (
                <button
                  type="button"
                  onClick={() => setActiveTab("audit")}
                  className={`btn-tactile inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${focusRing} ${
                    activeTab === "audit"
                      ? "bg-stone-900 text-white"
                      : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                  }`}
                >
                  <DatabaseIcon className="h-3.5 w-3.5" />
                  Audit ({auditEvents.length})
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Summary Strip: Available, Reserved, Delivered, Outstanding kept distinct */}
        <section
          aria-label="Supply and demand summary"
          className="mb-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
        >
          <div className="dashboard-card rounded-2xl border border-stone-200/90 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Available Stock
            </p>
            <p className="tabular-nums mt-2 text-lg font-bold text-stone-900 sm:text-xl">
              {stockSummary.blankets.available} blankets · {stockSummary.jackets.available} jackets
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Blankets &amp; jackets unreserved
            </p>
            {stockSummary.blankets.writtenOff + stockSummary.jackets.writtenOff > 0 && <p className="mt-1 text-xs text-stone-600">{stockSummary.blankets.writtenOff + stockSummary.jackets.writtenOff} units written off</p>}
          </div>

          <div className="dashboard-card rounded-2xl border border-rose-200/80 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-700">
              Outstanding Need
            </p>
            <p className="tabular-nums mt-2 text-lg font-bold text-rose-700 sm:text-xl">
              {demandSummary.outstanding} units
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Across {rankedItems.length} active requests
            </p>
          </div>

          <div className="dashboard-card rounded-2xl border border-amber-200/80 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
              Reserved (In Progress)
            </p>
            <p className="tabular-nums mt-2 text-lg font-bold text-amber-700 sm:text-xl">
              {demandSummary.reserved} units
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Claimed, awaiting delivery
            </p>
          </div>

          <div className="dashboard-card rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
              Delivered (Fulfilled)
            </p>
            <p className="tabular-nums mt-2 text-lg font-bold text-emerald-700 sm:text-xl">
              {demandSummary.fulfilled} units
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Self-reported as delivered
            </p>
          </div>
        </section>

        {/* Collection Points & Stock Levels */}
        {activeTab === "points" && activeCollectionPoints.length > 0 && (
          <section aria-label="Collection points inventory" className="mb-8">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-stone-600">
                Collection Points ({activeCollectionPoints.length})
              </h2>
              <span className="text-xs text-stone-500">
                Live stock per point
              </span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {activeCollectionPoints.map((cp) => {
                const cpInv = activeInventory.filter(
                  (i) => i.collectionPointId === cp.id
                );
                const blankets = cpInv.find((i) => i.itemType === "blankets");
                const jackets = cpInv.find((i) => i.itemType === "jackets");
                return (
                  <div
                    key={cp.id}
                    className="dashboard-card rounded-2xl border border-stone-200/90 bg-white p-4 text-xs shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-stone-900">
                          {cp.name}
                        </p>
                        <p className="text-stone-500">{cp.areaLabel}</p>
                      </div>
                      <span className="tabular-nums rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-900">
                        {(blankets?.available ?? 0) + (jackets?.available ?? 0)} avail
                      </span>
                    </div>
                    <div className="tabular-nums mt-3 grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-lg bg-stone-50 px-2.5 py-1.5">
                        <span className="font-semibold text-stone-800">Blankets:</span>{" "}
                        {blankets?.available ?? 0} avail · {blankets?.reserved ?? 0} res ·{" "}
                        {blankets?.delivered ?? 0} del
                        {blankets?.conditionNote && (
                          <p className="mt-0.5 text-stone-500">{blankets.conditionNote}</p>
                        )}
                      </div>
                      <div className="rounded-lg bg-stone-50 px-2.5 py-1.5">
                        <span className="font-semibold text-stone-800">Jackets:</span>{" "}
                        {jackets?.available ?? 0} avail · {jackets?.reserved ?? 0} res ·{" "}
                        {jackets?.delivered ?? 0} del
                        {jackets?.conditionNote && (
                          <p className="mt-0.5 text-stone-500">{jackets.conditionNote}</p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Collapsible Live Coordinator Forms (or dedicated Setup tab) */}
        {mode === "live" &&
          viewerRole === "coordinator" &&
          (showManagePanel || activeTab === "manage") && (
          <section
            aria-label="Manage live inventory and requests"
            className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-2"
          >
            {/* Collection Point + Inventory */}
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-bold text-stone-900">
                1. Collection Points &amp; Stock
              </h2>
              <form
                onSubmit={handleCreateCollectionPoint}
                className="mt-3 flex flex-col gap-2.5"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    placeholder="Collection point name"
                    value={cpName}
                    onChange={(e) => setCpName(e.target.value)}
                    className={`rounded-xl border border-stone-300 px-3 py-2 text-xs ${focusRing}`}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Area label (no street address)"
                    value={cpArea}
                    onChange={(e) => setCpArea(e.target.value)}
                    className={`rounded-xl border border-stone-300 px-3 py-2 text-xs ${focusRing}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`btn-tactile self-start rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 ${focusRing}`}
                >
                  Add Collection Point
                </button>
              </form>

              <form
                onSubmit={handleAddInventory}
                className="mt-4 flex flex-col gap-2.5 border-t border-stone-100 pt-4"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <select
                    aria-label="Select collection point"
                    required
                    value={invCpId}
                    onChange={(e) => setInvCpId(e.target.value)}
                    className={`rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs ${focusRing}`}
                  >
                    <option value="" disabled>
                      Select point...
                    </option>
                    {livePoints.map((cp) => (
                      <option key={cp.id} value={cp.id}>
                        {cp.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Item type"
                    value={invItem}
                    onChange={(e) => setInvItem(e.target.value as ItemType)}
                    className={`rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs ${focusRing}`}
                  >
                    <option value="blankets">Blankets</option>
                    <option value="jackets">Jackets</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    required
                    aria-label="Quantity to add"
                    value={invQty}
                    onChange={(e) => setInvQty(e.target.value)}
                    className={`tabular-nums rounded-xl border border-stone-300 px-2.5 py-2 text-xs ${focusRing}`}
                  />
                </div>
                <input
                  type="text"
                  maxLength={120}
                  aria-label="Condition note (optional)"
                  placeholder="Condition note (optional, e.g. heavy wool, clean)"
                  value={invConditionNote}
                  onChange={(e) => setInvConditionNote(e.target.value)}
                  className={`rounded-xl border border-stone-300 px-3 py-2 text-xs ${focusRing}`}
                />
                <button
                  type="submit"
                  disabled={submitting || livePoints.length === 0}
                  className={`btn-tactile self-start rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-900 hover:bg-stone-100 disabled:opacity-50 ${focusRing}`}
                >
                  Add Stock
                </button>
              </form>

              <form
                onSubmit={handleWriteOffStock}
                className="mt-4 flex flex-col gap-2 border-t border-stone-100 pt-4"
              >
                <p className="text-xs font-semibold text-stone-700">
                  Write Off Damaged / Unusable Stock
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="number"
                    min={1}
                    step={1}
                    required
                    aria-label="Write-off quantity"
                    value={writeOffQty}
                    onChange={(e) => setWriteOffQty(e.target.value)}
                    className={`tabular-nums rounded-xl border border-stone-300 px-2.5 py-2 text-xs ${focusRing}`}
                  />
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={160}
                    aria-label="Write-off reason"
                    placeholder="Reason (e.g. water damaged)"
                    value={writeOffReason}
                    onChange={(e) => setWriteOffReason(e.target.value)}
                    className={`sm:col-span-2 rounded-xl border border-stone-300 px-3 py-2 text-xs ${focusRing}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || livePoints.length === 0}
                  className={`btn-tactile self-start rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 ${focusRing}`}
                >
                  Record Write-Off
                </button>
              </form>
            </div>

            {/* Shelter + Request */}
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-bold text-stone-900">
                2. Shelters &amp; Needs
              </h2>
              <form
                onSubmit={handleCreateShelter}
                className="mt-3 flex flex-col gap-2.5"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    placeholder="Shelter name"
                    value={shelterName}
                    onChange={(e) => setShelterName(e.target.value)}
                    className={`rounded-xl border border-stone-300 px-3 py-2 text-xs ${focusRing}`}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Area label (no street address)"
                    value={shelterArea}
                    onChange={(e) => setShelterArea(e.target.value)}
                    className={`rounded-xl border border-stone-300 px-3 py-2 text-xs ${focusRing}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`btn-tactile self-start rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 ${focusRing}`}
                >
                  Add Shelter
                </button>
              </form>

              <form
                onSubmit={handleCreateRequest}
                className="mt-4 flex flex-col gap-2.5 border-t border-stone-100 pt-4"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select
                    aria-label="Select shelter"
                    required
                    value={reqShelterId}
                    onChange={(e) => setReqShelterId(e.target.value)}
                    className={`rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs ${focusRing}`}
                  >
                    <option value="" disabled>
                      Select shelter...
                    </option>
                    {liveShelters.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Priority"
                    value={reqPriority}
                    onChange={(e) =>
                      setReqPriority(e.target.value as RequestPriority)
                    }
                    className={`rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs ${focusRing}`}
                  >
                    <option value="urgent">Urgent</option>
                    <option value="normal">Normal</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="datetime-local"
                    required
                    aria-label="Needed by"
                    value={reqNeededBy}
                    onChange={(e) => setReqNeededBy(e.target.value)}
                    className={`rounded-xl border border-stone-300 px-2.5 py-2 text-xs ${focusRing}`}
                  />
                  <input
                    type="number"
                    min={0}
                    step={1}
                    aria-label="Blankets requested"
                    placeholder="Blankets"
                    value={reqBlankets}
                    onChange={(e) => setReqBlankets(e.target.value)}
                    className={`tabular-nums rounded-xl border border-stone-300 px-2.5 py-2 text-xs ${focusRing}`}
                  />
                  <input
                    type="number"
                    min={0}
                    step={1}
                    aria-label="Jackets requested"
                    placeholder="Jackets"
                    value={reqJackets}
                    onChange={(e) => setReqJackets(e.target.value)}
                    className={`tabular-nums rounded-xl border border-stone-300 px-2.5 py-2 text-xs ${focusRing}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || liveShelters.length === 0}
                  className={`btn-tactile self-start rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-900 hover:bg-stone-100 disabled:opacity-50 ${focusRing}`}
                >
                  Create Shelter Request
                </button>
              </form>
            </div>
          </section>
        )}

        {/* Coordinator Exception Queue (Live & Interactive Sample Sandbox) */}
        {(mode === "sample" || viewerRole === "coordinator") &&
          (activeTab === "exceptions" ||
            (activeTab === "coverage" && exceptionQueueItems.length > 0)) && (
          <section
            aria-label="Coordinator Exception Queue"
            className="mb-8 rounded-2xl border border-amber-200/90 bg-white p-5 shadow-xs"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold tracking-tight text-stone-900">
                  Coordinator Exception Queue
                </h2>
                <span
                  className={`tabular-nums rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    exceptionQueueItems.length > 0
                      ? "bg-amber-100 text-amber-950"
                      : "bg-stone-100 text-stone-600"
                  }`}
                >
                  {exceptionQueueItems.length} unresolved
                </span>
              </div>
              <p className="text-xs text-stone-500">
                Resolved only when the reduction applies or you explicitly
                withdraw the proposal.
              </p>
            </div>

            {exceptionQueueItems.length === 0 ? (
              <p className="mt-3 text-xs text-stone-500">
                No unresolved need-change exceptions in DynamoDB.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {exceptionQueueItems.map((ex) => (
                  <div
                    key={`${ex.request.id}:${ex.pending.itemType}`}
                    className="rounded-xl border border-amber-300 bg-amber-50/60 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-stone-900">
                          {ex.shelter?.name ?? ex.request.shelterId} ·{" "}
                          <span className="capitalize">
                            {ex.pending.itemType}
                          </span>
                        </p>
                        <p className="mt-0.5 text-stone-600">
                          Reported:{" "}
                          {formatDateTime(
                            ex.pending.requestedAt,
                            ex.request.timezone
                          )}{" "}
                          by {ex.pending.requestedBy}
                        </p>
                      </div>
                      <span className="rounded-full border border-amber-400 bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-950">
                        Needs Coordinator Action
                      </span>
                    </div>

                    <div className="tabular-nums mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div className="rounded-lg bg-white px-2.5 py-2">
                        <span className="text-stone-500">Current Need</span>
                        <p className="font-bold text-stone-900">
                          {ex.currentRequested}
                        </p>
                      </div>
                      <div className="rounded-lg bg-white px-2.5 py-2">
                        <span className="text-stone-500">Proposed Need</span>
                        <p className="font-bold text-rose-700">
                          {ex.pending.proposedRequested}
                        </p>
                      </div>
                      <div className="rounded-lg bg-white px-2.5 py-2">
                        <span className="text-stone-500">Reserved</span>
                        <p className="font-bold text-amber-700">
                          {ex.reserved}
                        </p>
                      </div>
                      <div className="rounded-lg bg-white px-2.5 py-2">
                        <span className="text-stone-500">Fulfilled</span>
                        <p className="font-bold text-emerald-700">
                          {ex.fulfilled}
                        </p>
                      </div>
                    </div>

                    <p className="mt-3 text-amber-950">{ex.pending.reason}</p>

                    {ex.affectedClaims.length > 0 && (
                      <div className="mt-3 space-y-2">
                        <p className="font-semibold text-stone-800">
                          Affected Claims ({ex.affectedClaims.length}):
                        </p>
                        {ex.affectedClaims.map((claim) => {
                          const qty =
                            claim.lines.find(
                              (l) => l.itemType === ex.pending.itemType
                            )?.quantity ?? 0;
                          return (
                            <div
                              key={claim.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2"
                            >
                              <div>
                                <span className="font-semibold text-stone-900">
                                  {claim.volunteerLabel}
                                </span>{" "}
                                · {qty} {ex.pending.itemType} ·{" "}
                                <span className="font-semibold">
                                  {claim.status}
                                </span>
                                {claim.status === "CLAIMED" ? (
                                  <p className="mt-0.5 text-[11px] text-stone-600">
                                    Effect: cancelling releases {qty}{" "}
                                    {ex.pending.itemType} back to available
                                    stock and outstanding demand so you can
                                    retry the reduction.
                                  </p>
                                ) : (
                                  <p className="mt-0.5 text-[11px] text-rose-800">
                                    Manual coordination required: contact this
                                    volunteer directly. No automatic
                                    cancellation, rerouting, or notification was
                                    sent.
                                  </p>
                                )}
                              </div>
                              {claim.status === "CLAIMED" && (
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() =>
                                    void handleTransitionClaim(
                                      claim.id,
                                      "CANCELLED"
                                    )
                                  }
                                  className={`btn-tactile rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 ${focusRing}`}
                                >
                                  Cancel Claim to Release
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap gap-2 border-t border-amber-200/80 pt-3">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          void handleProposeNeedChange(
                            ex.request.id,
                            ex.pending.itemType,
                            String(ex.pending.proposedRequested)
                          )
                        }
                        className={`btn-tactile rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 ${focusRing}`}
                      >
                        Retry Proposed Reduction ({ex.currentRequested} →{" "}
                        {ex.pending.proposedRequested})
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          void handleWithdrawNeedChange(
                            ex.request.id,
                            ex.pending.itemType
                          )
                        }
                        className={`btn-tactile rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50 ${focusRing}`}
                      >
                        Withdraw Proposal
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Ranked Shelter Requests */}
        {activeTab === "coverage" && (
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
              <input type="search" value={requestSearch} onChange={(event) => setRequestSearch(event.target.value)} placeholder="Search shelters or areas" className={`w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm sm:w-56 ${focusRing}`} />
            </label>
            <label className="text-xs font-medium text-stone-700">
              Show{" "}
              <select aria-label="Filter shelter requests" value={requestFilter} onChange={(event) => setRequestFilter(event.target.value as "all" | "urgent" | "review")} className="rounded-lg border border-stone-300 bg-white px-2 py-1.5">
                <option value="all">All requests</option>
                <option value="urgent">Urgent</option>
                <option value="review">Stale or past due</option>
              </select>
            </label>
          </div>

          {mode === "live" && liveLoading && (
            <div className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-600 shadow-xs">
              Loading live records from AWS DynamoDB...
            </div>
          )}

          {mode === "live" && !liveLoading && rankedItems.length === 0 && (
            <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-stone-600">
              <p className="font-medium text-stone-900">
                No active shelter requests in DynamoDB yet.
              </p>
              <p className="mt-1 text-xs text-stone-500">
                Click <strong>Add Stock / Needs</strong> in the top bar to add a
                collection point, stock, shelter, and request—or switch to{" "}
                <strong>Sample Demo</strong> to preview the workflow.
              </p>
            </div>
          )}

          {rankedItems.length > 0 && visibleRankedItems.length === 0 && (
            <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-5 text-sm text-stone-600"><p>No requests match your search and filter.</p><button type="button" onClick={() => { setRequestFilter("all"); setRequestSearch(""); }} className={`mt-2 font-semibold text-emerald-800 underline ${focusRing}`}>Clear filters</button></div>
          )}
          {visibleRankedItems.map((item) => {
            const selectedPointId =
              selectedPointByReq[item.request.id] ??
              item.recommendedPoint?.collectionPoint.id ??
              "";
            const activeCoverage =
              item.allPointCoverages.find(
                (c) => c.collectionPoint.id === selectedPointId
              ) ?? item.recommendedPoint;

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

                  {(mode === "sample" || viewerRole === "coordinator") && <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleReconfirm(item.request.id)}
                    className={`btn-tactile rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50 ${focusRing}`}
                  >
                    {mode === "sample"
                      ? "Reconfirm Need (Sample)"
                      : "Reconfirm Need"}
                  </button>}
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
                        Most units covered first (ties broken by name). Not a
                        route or safety recommendation.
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
                              {cov.collectionPoint.name} ({cov.totalCoveredUnits}{" "}
                              covered)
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
                            <th className="py-1.5 pr-3 font-medium">
                              Outstanding
                            </th>
                            <th className="py-1.5 pr-3 font-medium">
                              Available
                            </th>
                            <th className="py-1.5 pr-3 font-medium">
                              Suggested Cover
                            </th>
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
                                {line.suggestedCover}{" "}
                                <span className="font-normal text-stone-500">
                                  (min({line.availableAtPoint},{" "}
                                  {line.outstanding}))
                                </span>
                              </td>
                              <td className="py-2 font-semibold text-rose-700">
                                {line.shortageAtPoint}{" "}
                                <span className="font-normal text-stone-500">
                                  (max(0, {line.outstanding} -{" "}
                                  {line.availableAtPoint}))
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {activeCoverage.totalShortageUnits > 0 && (() => {
                        const splitPlan = calculateSplitCoveragePlan(
                          item.request,
                          activeCollectionPoints,
                          activeInventory
                        );
                        if (splitPlan.legs.length <= 1) return null;
                        return (
                          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
                            <p className="font-semibold">
                              Multi-Point Split Coverage Suggestion ({splitPlan.totalCoveredUnits} units across {splitPlan.legs.length} points)
                            </p>
                            <ul className="mt-1 space-y-0.5 text-[11px] text-emerald-900">
                              {splitPlan.legs.map((leg, idx) => (
                                <li key={leg.collectionPoint.id}>
                                  Leg {idx + 1}: <strong>{leg.collectionPoint.name}</strong> —{" "}
                                  {leg.items.map((l) => `${l.quantity} ${l.itemType}`).join(", ")}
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

                      {activeCoverage.totalCoveredUnits > 0 && (() => {
                          const reqCustom = customClaimQty[item.request.id] ?? {};
                          const customLines = activeCoverage.items
                            .filter((l) => l.suggestedCover > 0)
                            .map((l) => {
                              const raw = reqCustom[l.itemType];
                              const qty =
                                raw !== undefined
                                  ? Math.min(l.suggestedCover, Math.max(0, Math.floor(Number(raw) || 0)))
                                  : l.suggestedCover;
                              return { itemType: l.itemType, quantity: qty, max: l.suggestedCover };
                            })
                            .filter((l) => l.quantity > 0);
                          const customTotal = customLines.reduce((s, l) => s + l.quantity, 0);
                          const reserveDisabled =
                            mode === "live"
                              ? submitting || !snapshotRecent || !viewerSubject || customTotal === 0
                              : customTotal === 0;

                          return (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-medium text-stone-600">Claim qty:</span>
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
                                    collectionPointId:
                                      activeCoverage.collectionPoint.id,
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
                            <p className="mt-1 leading-relaxed">
                              {pending.reason}
                            </p>
                          </div>
                        )
                    )}

                    {(mode === "sample" || viewerRole === "coordinator") && <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const chosenItem =
                          needAdjustItemByReq[item.request.id] ??
                          item.request.items[0]?.itemType ??
                          "blankets";
                        const rawQty =
                          needAdjustQtyByReq[item.request.id] ?? "0";
                        void handleProposeNeedChange(
                          item.request.id,
                          chosenItem,
                          rawQty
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
                          onChange={(e) =>
                            setNeedAdjustItemByReq((prev) => ({
                              ...prev,
                              [item.request.id]: e.target.value as ItemType,
                            }))
                          }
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
                          value={needAdjustQtyByReq[item.request.id] ?? "10"}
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
                    </form>}
                  </div>
              </article>
            );
          })}
        </section>
        )}

        {/* Live Claims & Delivery Transitions */}
        {mode === "live" && activeTab === "runs" && (() => {
          const activeClaims = liveClaims.filter(
            (c) => c.status === "CLAIMED" || c.status === "PICKED_UP"
          );
          const visibleClaims = showArchivedClaims ? liveClaims : activeClaims;
          const printedClaim = printClaimId
            ? liveClaims.find((c) => c.id === printClaimId)
            : null;

          return (
          <section aria-label="Live volunteer claims" className="mt-10">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-stone-900">
                  {viewerRole === "volunteer"
                    ? `My Active Runs (${activeClaims.length})`
                    : `Volunteer Claims & Delivery Status (${activeClaims.length} active)`}
                </h2>
                <p className="mt-1 text-xs text-stone-500">
                  Conditional DynamoDB transitions: CLAIMED → PICKED_UP → DELIVERED,
                  or CLAIMED → CANCELLED.
                </p>
              </div>
              {liveClaims.length > activeClaims.length && (
                <button
                  type="button"
                  onClick={() => setShowArchivedClaims((v) => !v)}
                  className={`no-print btn-tactile rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 ${focusRing}`}
                >
                  {showArchivedClaims
                    ? "Hide Completed / Archived"
                    : `Show Completed / Archived (${liveClaims.length - activeClaims.length})`}
                </button>
              )}
            </div>

            {printedClaim && (
              <div className="mt-4 rounded-2xl border-2 border-stone-900 bg-white p-5 text-xs shadow-sm">
                <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                      Blanket Run · Printable Volunteer Run Sheet
                    </p>
                    <h3 className="text-base font-bold text-stone-900">
                      Claim {printedClaim.id}
                    </h3>
                  </div>
                  <div className="no-print flex gap-2">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="rounded-lg bg-stone-900 px-3 py-1.5 font-semibold text-white"
                    >
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintClaimId(null)}
                      className="rounded-lg border border-stone-300 px-3 py-1.5 font-semibold text-stone-700"
                    >
                      Close
                    </button>
                  </div>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <p>
                    <strong>Pickup Point:</strong>{" "}
                    {livePoints.find((p) => p.id === printedClaim.collectionPointId)
                      ?.name ?? printedClaim.collectionPointId}
                  </p>
                  <p>
                    <strong>Deliver To:</strong>{" "}
                    {liveShelters.find((s) => s.id === printedClaim.shelterId)
                      ?.name ?? printedClaim.shelterId}{" "}
                    (
                    {liveShelters.find((s) => s.id === printedClaim.shelterId)
                      ?.areaLabel ?? ""}
                    )
                  </p>
                  <p>
                    <strong>Volunteer:</strong> {printedClaim.volunteerLabel}
                  </p>
                  <p>
                    <strong>Status:</strong> {printedClaim.status}
                  </p>
                </div>
                <p className="tabular-nums mt-3 rounded-lg bg-stone-50 p-2.5 font-semibold text-stone-900">
                  Items:{" "}
                  {printedClaim.lines
                    .map((l) => `${l.quantity} ${l.itemType}`)
                    .join(" · ")}
                </p>
              </div>
            )}

            {visibleClaims.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-dashed border-stone-300 bg-white p-5 text-xs text-stone-600">
                No active claims recorded in DynamoDB yet. Use{" "}
                <strong>Reserve Pickup</strong> on an active request above.
              </div>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {visibleClaims.map((claim) => {
                  const shelterName =
                    liveShelters.find((s) => s.id === claim.shelterId)?.name ??
                    claim.shelterId;
                  const pointName =
                    livePoints.find((p) => p.id === claim.collectionPointId)
                      ?.name ?? claim.collectionPointId;
                  const claimRequest = liveRequests.find(
                    (r) => r.id === claim.requestId
                  );
                  const affectedPending = claim.lines
                    .map((l) => claimRequest?.pendingNeedChanges?.[l.itemType])
                    .filter((p): p is NonNullable<typeof p> => Boolean(p));
                  return (
                    <div
                      key={claim.id}
                      className="rounded-2xl border border-stone-200 bg-white p-4 text-xs shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-stone-900">
                          {claim.volunteerLabel}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-semibold ${
                            claim.status === "DELIVERED"
                              ? "bg-emerald-100 text-emerald-900"
                              : claim.status === "CANCELLED"
                                ? "bg-stone-200 text-stone-700"
                                : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {claim.status}
                        </span>
                      </div>
                      <p className="mt-1 text-stone-600">
                        {pointName} → {shelterName}
                      </p>
                      <p className="tabular-nums mt-1 font-semibold text-stone-900">
                        {claim.lines
                          .map((l) => `${l.quantity} ${l.itemType}`)
                          .join(" · ")}
                      </p>
                      {claim.deliveryAcknowledgement && (
                        <p className="mt-1 text-emerald-900">
                          Acknowledged by{" "}
                          <strong>{claim.deliveryAcknowledgement.acknowledgedByLabel}</strong>{" "}
                          (self-reported at{" "}
                          {new Date(claim.deliveryAcknowledgement.recordedAt).toLocaleString()})
                        </p>
                      )}
                      {claim.receipt && (
                        <p className="mt-1 text-stone-600">Full delivery self-reported by {claim.receipt.recordedBy} at {new Date(claim.receipt.recordedAt).toLocaleString()}.</p>
                      )}
                      {claim.receivedQuantities && <p className="mt-1 text-stone-700">Self-reported received: {Object.entries(claim.receivedQuantities).map(([item, quantity]) => `${quantity} ${item}`).join(" · ")}. Remaining quantities stay reserved.</p>}
                      {claim.receiptHistory?.map(receipt => <p key={receipt.operationId} className="mt-1 text-stone-700">{new Date(receipt.at).toLocaleString()}: self-reported {receipt.lines.filter(line => line.quantity > 0).map(line => `${line.quantity} ${line.itemType}`).join(", ")}{receipt.discrepancy ? ` — ${receipt.discrepancy}` : ""}</p>)}
                      {claim.reconciliation && <p className="mt-1 text-stone-700">Reconciled {new Date(claim.reconciliation.at).toLocaleString()}: {claim.reconciliation.lines.map(line => `${line.itemType}: ${line.returned} returned, ${line.lost} written off`).join(" · ")}</p>}
                      {viewerRole === "coordinator" && claim.status === "PICKED_UP" && <form className="mt-3 grid gap-2" onSubmit={(event) => void handlePartialReceipt(event, claim)}>
                        <p className="font-semibold">Record partial receipt (self-reported)</p>
                        {claim.lines.map(line => <label key={line.itemType}>Received {line.itemType} (remaining {line.quantity - (claim.receivedQuantities?.[line.itemType] ?? 0)}) <input className="ml-2 w-20 rounded border p-1" type="number" name={line.itemType} min={0} max={line.quantity - (claim.receivedQuantities?.[line.itemType] ?? 0)} defaultValue={0} /></label>)}
                        <label>Discrepancy note <input className="ml-2 rounded border p-1" name="discrepancy" maxLength={300} placeholder="Optional" /></label>
                        <button disabled={submitting} className="rounded border px-2 py-1" type="submit">Save receipt</button>
                      </form>}
                      {viewerRole === "coordinator" && claim.status === "PICKED_UP" && <form className="mt-3 grid gap-2" onSubmit={async event => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        const lines = claim.lines.map(line => ({ itemType: line.itemType, returned: Number(form.get(`${line.itemType}-returned`) || 0), lost: Number(form.get(`${line.itemType}-lost`) || 0) }));
                        const key = JSON.stringify({ reconcile: claim.id, lines });
                        const operationId = receiptOperationIds.current[key] ?? crypto.randomUUID();
                        receiptOperationIds.current[key] = operationId;
                        if (await postJson(`/api/claims/${claim.id}/reconcile`, { operationId, lines })) { delete receiptOperationIds.current[key]; setActionMessage("Remaining supplies reconciled. Returned stock is available; lost stock is written off."); }
                      }}>
                        <p className="font-semibold">Reconcile all remaining supplies</p>
                        {claim.lines.map(line => <div key={line.itemType}>{line.itemType}: {line.quantity - (claim.receivedQuantities?.[line.itemType] ?? 0)} remaining <label>Returned <input className="w-16 rounded border p-1" type="number" min={0} name={`${line.itemType}-returned`} defaultValue={0} /></label> <label>Lost <input className="w-16 rounded border p-1" type="number" min={0} name={`${line.itemType}-lost`} defaultValue={0} /></label></div>)}
                        <button disabled={submitting} className="rounded border px-2 py-1" type="submit">Confirm reconciliation</button>
                      </form>}
                      {affectedPending.length > 0 &&
                        (claim.status === "CLAIMED" ||
                          claim.status === "PICKED_UP") && (
                          <div
                            role="alert"
                            className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950"
                          >
                            {claim.status === "PICKED_UP"
                              ? "Coordinator review needed: manual coordination with the volunteer is required (no automatic cancellation or notification sent)."
                              : "Coordinator review needed: cancel this CLAIMED pickup to release its reservation if the lower need applies."}
                          </div>
                        )}
                      <div className="mt-3 flex flex-wrap gap-2">
                        {claim.status === "CLAIMED" && (
                          <>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() =>
                                void handleTransitionClaim(
                                  claim.id,
                                  "PICKED_UP"
                                )
                              }
                              className={`btn-tactile rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 ${focusRing}`}
                            >
                              Mark Picked Up
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() =>
                                void handleTransitionClaim(
                                  claim.id,
                                  "CANCELLED"
                                )
                              }
                              className={`btn-tactile rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 ${focusRing}`}
                            >
                              Cancel Claim
                            </button>
                          </>
                        )}
                        {claim.status === "PICKED_UP" && !claim.receivedQuantities && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              maxLength={80}
                              aria-label="Recipient acknowledgement name or role"
                              placeholder="Shelter recipient (optional)"
                              value={ackLabelByClaim[claim.id] ?? ""}
                              onChange={(e) =>
                                setAckLabelByClaim((prev) => ({
                                  ...prev,
                                  [claim.id]: e.target.value,
                                }))
                              }
                              className={`rounded-xl border border-stone-300 px-2.5 py-1.5 text-xs ${focusRing}`}
                            />
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() =>
                                void handleTransitionClaim(claim.id, "DELIVERED")
                              }
                              className={`btn-tactile rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 ${focusRing}`}
                            >
                              Record full delivery (self-reported)
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setPrintClaimId(claim.id)}
                          className={`no-print btn-tactile rounded-xl border border-stone-300 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 ${focusRing}`}
                        >
                          Run Sheet
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          );
        })()}

        {/* Live Accounting Invariant Audit & Protected Audit Log */}
        {activeTab === "audit" && (
          <section aria-label="Audit and invariants" className="space-y-6">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 text-xs shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">
                    Production Operations &amp; AWS Readiness
                  </h3>
                  <p className="mt-0.5 text-stone-500">
                    Live infrastructure posture, offline CSV audit export, and stale-request escalation.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {mode === "live" && (
                    <a
                      href="/api/export/csv"
                      download
                      className={`btn-tactile rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-100 ${focusRing}`}
                    >
                      Export Operations CSV
                    </a>
                  )}
                  {mode === "live" && viewerRole === "coordinator" && (
                    <>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleEscalateStale()}
                        className={`btn-tactile rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 ${focusRing}`}
                      >
                        Escalate Stale (&gt;18h) to Urgent
                      </button>
                      <button
                        type="button"
                        onClick={() => void fetchS3ArchiveHistory()}
                        className={`btn-tactile rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 ${focusRing}`}
                      >
                        Refresh S3 Archive History
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                    DynamoDB + GSI1
                  </p>
                  <p className="mt-1 font-mono text-xs font-bold text-emerald-700">
                    {health?.dynamodb.status ?? "CHECKING"} ({health?.dynamodb.gsi1Status ?? "ACTIVE"})
                  </p>
                </div>
                <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                    Cognito + CSRF
                  </p>
                  <p className="mt-1 font-mono text-xs font-bold text-emerald-700">
                    {health?.cognito.configured ? "HttpOnly + X-CSRF" : "Local"}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                    Private S3 Archive
                  </p>
                  <p className="mt-1 font-mono text-xs font-bold text-emerald-700">
                    {health?.s3Archive?.configured ? "BlockPublicAccess ON" : "Not configured"}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                    CloudWatch Metrics
                  </p>
                  <p className="mt-1 font-mono text-xs font-bold text-stone-900">
                    {health?.cloudwatch?.namespace ?? "BlanketRun/Operations"}
                  </p>
                </div>
              </div>
            </div>

            <InvariantAuditPanel
              collectionPoints={activeCollectionPoints}
              inventory={activeInventory}
              shelters={activeShelters}
              requests={activeRequests}
            />
            {mode === "live" && viewerRole === "coordinator" && s3ArchiveHistory.length > 0 && (
              <div className="rounded-2xl border border-stone-200 bg-white p-5 text-xs shadow-xs">
                <h3 className="text-sm font-bold text-stone-900">
                  Private S3 Shift Handoff Archive History ({s3ArchiveHistory.length})
                </h3>
                <p className="mt-1 text-stone-500">
                  AES-256 encrypted JSON snapshots scoped to your organization, accessible via short-lived 60s presigned URLs.
                </p>
                <div className="mt-3 divide-y divide-stone-100 rounded-xl border border-stone-200">
                  {s3ArchiveHistory.map((item) => (
                    <div
                      key={item.key}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11px] font-semibold text-stone-800">
                          {item.key}
                        </p>
                        <p className="text-[11px] text-stone-500">
                          {new Date(item.lastModified).toLocaleString()} · {item.sizeBytes} bytes
                        </p>
                      </div>
                      <a
                        href={item.presignedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        Download (60s URL)
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {mode === "live" && health?.cloudwatch?.metricsLast3h && (
              <div className="rounded-2xl border border-stone-200 bg-white p-5 text-xs shadow-xs">
                <h3 className="text-sm font-bold text-stone-900">
                  Amazon CloudWatch Operations Telemetry (Last 3h · {health.cloudwatch.namespace})
                </h3>
                <div className="tabular-nums mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {Object.entries(health.cloudwatch.metricsLast3h).map(
                    ([metric, val]) => (
                      <div
                        key={metric}
                        className="rounded-xl border border-stone-100 bg-stone-50 p-3"
                      >
                        <p className="text-[10px] font-semibold text-stone-500">
                          {metric}
                        </p>
                        <p className="mt-1 text-lg font-bold text-stone-900">
                          {val}
                        </p>
                      </div>
                    )
                  )}
                </div>
              </div>
            )}
            {mode === "live" && viewerRole === "coordinator" && auditEvents.length > 0 && (
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-stone-900">
                  Protected Audit History ({auditEvents.length})
                </h2>
                <p className="mt-1 text-xs text-stone-500">
                  Server-recorded actions derived from verified Cognito identities.
                </p>
                <div className="mt-3 divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white text-xs shadow-xs">
                  {auditEvents.slice(0, 12).map((ev, idx) => (
                    <div
                      key={`${ev.at}-${ev.action}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div>
                        <span className="font-semibold text-stone-900">
                          {ev.action}
                        </span>{" "}
                        <span className="text-stone-600">by {ev.actor}</span>
                        {ev.detail && (
                          <span className="text-stone-500"> · {ev.detail}</span>
                        )}
                      </div>
                      <span className="tabular-nums text-[11px] text-stone-400">
                        {new Date(ev.at).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Sample Claims Interactive Sandbox */}
        {mode === "sample" && activeTab === "runs" && (
          <section aria-label="Sample active pickups" className="mt-10">
            <h2 className="text-lg font-semibold tracking-tight text-stone-900">
              Interactive Volunteer Runs (Sample Sandbox · {sampleClaims.length})
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              In-memory fictional simulation—test Pick Up, Deliver, and Cancel here, or sign in to Live AWS for real DynamoDB persistence.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {sampleClaims.map((claim) => (
                <div
                  key={claim.id}
                  className="dashboard-card rounded-2xl border border-stone-200 bg-white p-4 text-xs shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-stone-900">
                      {claim.volunteerLabel}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-semibold ${
                        claim.status === "DELIVERED"
                          ? "bg-emerald-100 text-emerald-900"
                          : claim.status === "CANCELLED"
                            ? "bg-stone-200 text-stone-700"
                            : "bg-amber-100 text-amber-900"
                      }`}
                    >
                      {claim.status}
                    </span>
                  </div>
                  <p className="tabular-nums mt-1.5 font-medium text-stone-700">
                    {claim.lines
                      .map((l) => `${l.quantity} ${l.itemType}`)
                      .join(" · ")}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {claim.status === "CLAIMED" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleTransitionClaim(claim.id, "PICKED_UP")}
                          className={`btn-tactile rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 ${focusRing}`}
                        >
                          Mark Picked Up
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTransitionClaim(claim.id, "CANCELLED")}
                          className={`btn-tactile rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 ${focusRing}`}
                        >
                          Cancel
                        </button>
                      </>
                    )}
                    {claim.status === "PICKED_UP" && (
                      <button
                        type="button"
                        onClick={() => void handleTransitionClaim(claim.id, "DELIVERED")}
                        className={`btn-tactile rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 ${focusRing}`}
                      >
                        Record Delivery
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
          </div>

          <div className="w-full shrink-0 lg:w-80">
            <AwsInspectorRail
              mode={mode}
              authUser={authUser}
              health={health}
              healthLoading={healthLoading}
              traces={traces}
              submitting={submitting}
              onRefreshHealth={() => void fetchHealth()}
              onRunCompetingRace={() => void handleRunCompetingRace()}
              onRunIdempotencyReplay={() => void handleRunIdempotencyReplay()}
              onTriggerSampleException={handleTriggerSampleException}
              onResetSample={handleResetSample}
              onSwitchToLive={() => setMode("live")}
              onSeedLiveDemo={() => void handleSeedLiveDemo()}
              onArchiveToS3={() => void handleArchiveToS3()}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
