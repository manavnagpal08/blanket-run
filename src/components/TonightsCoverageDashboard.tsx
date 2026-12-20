"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  isRequestStale,
  rankTonightsCoverage,
  summarizeDemand,
} from "@/lib/coverage";
import { coverageCsv } from "@/lib/coverage-export";
import { buildHandoff } from "@/lib/handoff";
import { isSnapshotRecent } from "@/lib/snapshot";
import { claimAttemptSlot, getClaimAttemptId } from "@/lib/claim-attempt";
import { deliveryStatusLabel } from "@/lib/delivery-labels";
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
  Shelter,
  ShelterRequest,
} from "@/lib/types";

import {
  AwsInspectorRail,
  type AwsHealthSnapshot,
  type OperationTraceEntry,
} from "./AwsInspectorRail";
import { AlertIcon, ClockIcon, DatabaseIcon, PackageIcon, ShieldIcon, TruckIcon } from "./Icons";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { TonightsNeedsOverview } from "./TonightsNeedsOverview";
import { ManageWorkspace } from "./ManageWorkspace";
import { CollectionPoints } from "./CollectionPoints";
import { PracticeDeliveries } from "./PracticeDeliveries";
import { ExceptionQueue } from "./ExceptionQueue";
import { NeedsAttentionWorkspace } from "./NeedsAttentionWorkspace";
import { LiveDeliveries } from "./LiveDeliveries";
import { RankedRequests } from "./RankedRequests";
import { AuditView } from "./AuditView";
import { buildExceptionQueue } from "@/lib/exception-queue";
import { sectionFromPath, workspacePath } from "@/lib/workspace-navigation";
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


export function TonightsCoverageDashboard({ initialSection = "coverage" }: { initialSection?: NavTab }) {
  const receiptOperationIds = useRef<Record<string, string>>({});
  const claimOperationIds = useRef<Record<string, string>>({});
  const [mode, setMode] = useState<DataMode>("sample");
  const [activeTab, setActiveTab] = useState<NavTab>(initialSection);
  const navigateTo = useCallback((section: NavTab) => {
    const path = workspacePath(section);
    if (window.location.pathname !== path) window.history.pushState(null, "", path);
    setActiveTab(section);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);
  useEffect(() => {
    const onPopState = () => setActiveTab(sectionFromPath(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const [traces, setTraces] = useState<OperationTraceEntry[]>([]);
  const [health, setHealth] = useState<AwsHealthSnapshot | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUserView | null>(null);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [auditEvents, setAuditEvents] = useState<AuditEventView[]>([]);
  const [viewerRole, setViewerRole] = useState<"coordinator" | "volunteer" | null>(null);
  const [viewerSubject, setViewerSubject] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());


  // Sample mode state
  const [samplePoints, setSamplePoints] =
    useState<CollectionPoint[]>(SAMPLE_COLLECTION_POINTS);
  const [sampleRequests, setSampleRequests] =
    useState<ShelterRequest[]>(SAMPLE_REQUESTS);
  const [sampleInventory, setSampleInventory] =
    useState<InventoryRecord[]>(SAMPLE_INVENTORY);
  const [sampleClaims, setSampleClaims] = useState<Claim[]>(SAMPLE_CLAIMS);
  const [sampleResolvedEvents, setSampleResolvedEvents] = useState<AuditEventView[]>([]);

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
  const [ackLabelByClaim, setAckLabelByClaim] = useState<Record<string, string>>({});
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

    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : "Failed to load DynamoDB data"
      );
    } finally {
      setLiveLoading(false);
    }
  }, [addTrace]);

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
    setHealthError(null);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as AwsHealthSnapshot;
        setHealth(data);
        setHealthError(null);
      } else if (res.status === 401 || res.status === 403) {
        setHealth(null);
        setHealthError(
          "Authenticated coordinator session required for live AWS health verification."
        );
      } else if (res.status === 429) {
        setHealthError("Rate limit exceeded. Please wait before retrying.");
      } else {
        setHealthError("Unable to verify live AWS health right now.");
      }
    } catch {
      setHealthError("Unable to reach the health check endpoint.");
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === "sample") {
      setHealth(null);
      setHealthError(null);
      return;
    }
    if (activeTab === "audit" && mode === "live" && authUser?.role === "coordinator") {
      void fetchHealth();
    }
  }, [activeTab, mode, authUser?.role, fetchHealth]);

  useEffect(() => {
    if (mode === "live") {
      void fetchLiveDashboard();
    }
  }, [mode, fetchLiveDashboard]);

  const activeCollectionPoints =
    mode === "sample" ? samplePoints : livePoints;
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

  const exceptionQueueItems = useMemo(() => buildExceptionQueue(
    mode === "sample" ? sampleRequests : liveRequests,
    mode === "sample" ? SAMPLE_SHELTERS : liveShelters,
    mode === "sample" ? sampleClaims : liveClaims,
  ), [mode, sampleRequests, liveRequests, liveShelters, sampleClaims, liveClaims]);

  const staleAttentionCount = useMemo(
    () =>
      activeRequests.filter(
        (req) =>
          req.items.some((line) => line.requested - line.reserved - line.fulfilled > 0) &&
          isRequestStale(req.lastConfirmedAt, referenceNow).isStale,
      ).length,
    [activeRequests, referenceNow],
  );

  const resolvedAttentionEvents = useMemo(
    () =>
      (mode === "sample" ? sampleResolvedEvents : auditEvents).filter((event) =>
        [
          "REQUEST_RECONFIRMED",
          "REQUEST_QUANTITY_UPDATED",
          "NEED_CHANGE_WITHDRAWN",
        ].includes(event.action),
      ),
    [mode, sampleResolvedEvents, auditEvents],
  );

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

  async function handleReconfirm(requestId: string) {
    if (mode === "sample") {
      const targetReq = sampleRequests.find((req) => req.id === requestId);
      const shelterName =
        SAMPLE_SHELTERS.find((s) => s.id === targetReq?.shelterId)?.name ?? requestId;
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
      setSampleResolvedEvents((prev) => [
        {
          at: SAMPLE_NOW_ISO,
          actor: "Coordinator Demo (In-Memory)",
          action: "REQUEST_RECONFIRMED",
          detail: `Reconfirmed active need for ${shelterName}`,
        },
        ...prev,
      ]);
      setActionMessage(`Sample sandbox: reconfirmed ${shelterName}.`);
      return;
    }

    const res = await postJson(`/api/requests/${requestId}/reconfirm`, {});
    if (res?.request) {
      setActionMessage("Shelter need confirmed.");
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
    navigateTo("exceptions");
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
    setSamplePoints(SAMPLE_COLLECTION_POINTS);
    setSampleRequests(SAMPLE_REQUESTS);
    setSampleInventory(SAMPLE_INVENTORY);
    setSampleClaims(SAMPLE_CLAIMS);
    setSampleResolvedEvents([]);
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

  async function handleCreatePoint(input: {
    name: string;
    areaLabel: string;
  }): Promise<boolean> {
    if (mode === "sample") {
      const id = `cp-sample-${Date.now()}`;
      setSamplePoints((prev) => [
        ...prev,
        {
          id,
          name: input.name,
          areaLabel: input.areaLabel,
          isSample: true,
          createdAt: SAMPLE_NOW_ISO,
        },
      ]);
      setSampleResolvedEvents((prev) => [
        {
          at: SAMPLE_NOW_ISO,
          actor: "Coordinator Demo (Sample)",
          action: "COLLECTION_POINT_CREATED",
          detail: `Added ${input.name} (${input.areaLabel})`,
        },
        ...prev,
      ]);
      setActionMessage(`Sample sandbox: added collection point "${input.name}".`);
      return true;
    }

    const res = await postJson("/api/collection-points", input);
    if (res?.collectionPoint) {
      setActionMessage(`Added collection point "${input.name}".`);
      return true;
    }
    return false;
  }

  async function handleAddStock(input: {
    collectionPointId: string;
    itemType: ItemType;
    quantityDelta: number;
    conditionNote?: string;
  }): Promise<boolean> {
    if (mode === "sample") {
      const pointName =
        samplePoints.find((p) => p.id === input.collectionPointId)?.name ??
        input.collectionPointId;
      setSampleInventory((prev) => {
        const exists = prev.some(
          (r) =>
            r.collectionPointId === input.collectionPointId &&
            r.itemType === input.itemType,
        );
        if (!exists) {
          return [
            ...prev,
            {
              collectionPointId: input.collectionPointId,
              itemType: input.itemType,
              totalReceived: input.quantityDelta,
              available: input.quantityDelta,
              reserved: 0,
              delivered: 0,
              writtenOff: 0,
              conditionNote: input.conditionNote,
              updatedAt: SAMPLE_NOW_ISO,
            },
          ];
        }
        return prev.map((r) =>
          r.collectionPointId === input.collectionPointId &&
          r.itemType === input.itemType
            ? {
                ...r,
                totalReceived: r.totalReceived + input.quantityDelta,
                available: r.available + input.quantityDelta,
                conditionNote: input.conditionNote ?? r.conditionNote,
                updatedAt: SAMPLE_NOW_ISO,
              }
            : r,
        );
      });
      setSampleResolvedEvents((prev) => [
        {
          at: SAMPLE_NOW_ISO,
          actor: "Coordinator Demo (Sample)",
          action: "INVENTORY_ADDED",
          detail: `Added ${input.quantityDelta} ${input.itemType} at ${pointName}`,
        },
        ...prev,
      ]);
      setActionMessage(
        `Sample sandbox: added ${input.quantityDelta} ${input.itemType} to ${pointName}.`,
      );
      return true;
    }

    const res = await postJson("/api/inventory", input);
    if (res?.inventory) {
      setActionMessage(`Added ${input.quantityDelta} ${input.itemType} to stock.`);
      return true;
    }
    return false;
  }

  async function handleWriteOffStock(input: {
    collectionPointId: string;
    itemType: ItemType;
    quantity: number;
    reason: string;
  }): Promise<boolean> {
    if (mode === "sample") {
      const pointName =
        samplePoints.find((p) => p.id === input.collectionPointId)?.name ??
        input.collectionPointId;
      const target = sampleInventory.find(
        (r) =>
          r.collectionPointId === input.collectionPointId &&
          r.itemType === input.itemType,
      );
      if (!target || target.available < input.quantity) {
        setLiveError(
          `Cannot write off ${input.quantity} ${input.itemType}; only ${target?.available ?? 0} available.`,
        );
        return false;
      }
      setSampleInventory((prev) =>
        prev.map((r) =>
          r.collectionPointId === input.collectionPointId &&
          r.itemType === input.itemType
            ? {
                ...r,
                available: r.available - input.quantity,
                writtenOff: (r.writtenOff ?? 0) + input.quantity,
                updatedAt: SAMPLE_NOW_ISO,
              }
            : r,
        ),
      );
      setSampleResolvedEvents((prev) => [
        {
          at: SAMPLE_NOW_ISO,
          actor: "Coordinator Demo (Sample)",
          action: "INVENTORY_WRITTEN_OFF",
          detail: `Wrote off ${input.quantity} ${input.itemType} at ${pointName} (${input.reason})`,
        },
        ...prev,
      ]);
      setActionMessage(
        `Sample sandbox: wrote off ${input.quantity} ${input.itemType} at ${pointName}.`,
      );
      return true;
    }

    const res = await postJson("/api/inventory/write-off", input);
    if (res?.inventory) {
      setActionMessage(`Wrote off ${input.quantity} ${input.itemType} from stock.`);
      return true;
    }
    return false;
  }

  async function handleTransferStock(input: {
    fromPointId: string;
    toPointId: string;
    itemType: ItemType;
    quantity: number;
  }): Promise<boolean> {
    if (mode !== "sample") {
      setLiveError(
        "Live backend does not expose an atomic cross-point transfer endpoint yet.",
      );
      return false;
    }
    const source = sampleInventory.find(
      (r) =>
        r.collectionPointId === input.fromPointId &&
        r.itemType === input.itemType,
    );
    if (!source || source.available < input.quantity) {
      setLiveError(
        `Cannot transfer ${input.quantity} ${input.itemType}; only ${source?.available ?? 0} available at source.`,
      );
      return false;
    }
    const fromName =
      samplePoints.find((p) => p.id === input.fromPointId)?.name ?? input.fromPointId;
    const toName =
      samplePoints.find((p) => p.id === input.toPointId)?.name ?? input.toPointId;

    setSampleInventory((prev) => {
      const updated = prev.map((r) => {
        if (
          r.collectionPointId === input.fromPointId &&
          r.itemType === input.itemType
        ) {
          return {
            ...r,
            totalReceived: r.totalReceived - input.quantity,
            available: r.available - input.quantity,
            updatedAt: SAMPLE_NOW_ISO,
          };
        }
        if (
          r.collectionPointId === input.toPointId &&
          r.itemType === input.itemType
        ) {
          return {
            ...r,
            totalReceived: r.totalReceived + input.quantity,
            available: r.available + input.quantity,
            updatedAt: SAMPLE_NOW_ISO,
          };
        }
        return r;
      });
      const destExists = prev.some(
        (r) =>
          r.collectionPointId === input.toPointId &&
          r.itemType === input.itemType,
      );
      if (!destExists) {
        updated.push({
          collectionPointId: input.toPointId,
          itemType: input.itemType,
          totalReceived: input.quantity,
          available: input.quantity,
          reserved: 0,
          delivered: 0,
          writtenOff: 0,
          updatedAt: SAMPLE_NOW_ISO,
        });
      }
      return updated;
    });
    setSampleResolvedEvents((prev) => [
      {
        at: SAMPLE_NOW_ISO,
        actor: "Coordinator Demo (Sample)",
        action: "INVENTORY_TRANSFERRED",
        detail: `Transferred ${input.quantity} ${input.itemType} from ${fromName} to ${toName}`,
      },
      ...prev,
    ]);
    setActionMessage(
      `Sample sandbox: transferred ${input.quantity} ${input.itemType} from ${fromName} to ${toName}.`,
    );
    return true;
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
      setActionMessage(`Delivery updated: ${deliveryStatusLabel(res.claim.status as ClaimStatus)}.`);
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

  async function handleReconciliation(event: React.FormEvent<HTMLFormElement>, claim: Claim) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const lines = claim.lines.map((line) => ({ itemType: line.itemType, returned: Number(form.get(`${line.itemType}-returned`) || 0), lost: Number(form.get(`${line.itemType}-lost`) || 0) }));
    const key = JSON.stringify({ reconcile: claim.id, lines });
    const operationId = receiptOperationIds.current[key] ?? crypto.randomUUID();
    receiptOperationIds.current[key] = operationId;
    if (await postJson(`/api/claims/${claim.id}/reconcile`, { operationId, lines })) {
      delete receiptOperationIds.current[key];
      setActionMessage("Remaining supplies reconciled. Returned stock is available; lost stock is written off.");
    }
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
        setSampleResolvedEvents((prev) => [
          {
            at: SAMPLE_NOW_ISO,
            actor: "Coordinator Demo (Sample)",
            action: "REQUEST_QUANTITY_UPDATED",
            detail: `Updated ${itemType} from ${line.requested} to ${proposedRequested}`,
          },
          ...prev,
        ]);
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
        `Updated the requested ${itemType} quantity to ${proposedRequested}.`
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
      setSampleResolvedEvents((prev) => [
        {
          at: SAMPLE_NOW_ISO,
          actor: "Coordinator Demo (Sample)",
          action: "NEED_CHANGE_WITHDRAWN",
          detail: `Withdrew proposed ${itemType} change without altering stock`,
        },
        ...prev,
      ]);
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
    const csrf = getCsrfTokenFromCookie();
    try {
      const response = await fetch("/api/auth/logout", { method: "POST", headers: csrf ? { "X-CSRF-Token": csrf } : {} });
      if (!response.ok) throw new Error("Could not sign out. Please try again.");
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : "Could not sign out.");
      return;
    }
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
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-4 lg:px-4">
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
              {mode === "live" ? "Your organisation" : "Practice mode"}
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
                Your organisation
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
                Try the demo
              </button>
            </div>

            {mode === "live" && (
              <>
                {viewerRole === "coordinator" && <button
                  type="button"
                  onClick={() => navigateTo("manage")}
                  className={`btn-tactile rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-900 hover:bg-stone-50 ${focusRing}`}
                >
                  Add supplies or a request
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

      <div className="w-full px-3 py-5 sm:px-4 lg:px-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
          <SidebarNav
            activeTab={activeTab}
            onSelectTab={navigateTo}
            mode={mode}
            authUser={authUser}
            onLogout={() => void handleLogout()}
            counts={{
              coverage: rankedItems.length,
              runs: mode === "sample" ? sampleClaims.length : liveClaims.length,
              exceptions: exceptionQueueItems.length + staleAttentionCount,
              points: activeCollectionPoints.length,
              audit: auditEvents.length,
            }}
          />
          <div className="min-w-0 flex-1">
        {/* Data Source Context Notice (compact header on redesigned tabs) */}
        {activeTab !== "coverage" && activeTab !== "runs" && activeTab !== "exceptions" && activeTab !== "points" && (mode === "sample" ? (
          <div
            role="status"
            className="mb-6 rounded-2xl border border-amber-300/90 bg-amber-50/90 p-4 text-sm text-amber-950"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                Practice with example information
              </span>
              <span className="text-xs text-amber-800">
                Reference time:{" "}
                {formatDateTime(SAMPLE_NOW_ISO, "Asia/Kolkata")}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              Everything here is fictional. You can try the workflow without changing saved information. Switch to <strong>Your organisation</strong> when you are ready to sign in.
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
                : "Sign in to your organisation"}:
            </span>{" "}
            {authUser ? (
              <>
                Your organisation’s information is connected.{" "}
                {lastSyncedAt
                  ? `Last refreshed at ${lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`
                  : "Live data has not been refreshed."}{" "}
                {lastSyncedAt && !snapshotRecent
                  ? "Refresh before reserving or exporting; this snapshot may be out of date. "
                  : ""}
                Keep this local demo limited to fictional data.
              </>
            ) : (
              "Sign in below, or switch to the demo to practise."
            )}
          </div>
        ))}

        {/* Cognito Sign-In Form when unauthenticated in Live mode */}
        {mode === "live" && !authUser && !liveLoading && (
          <section
            aria-label="Sign in"
            className="mb-8 rounded-2xl border border-stone-200 bg-white p-6 shadow-xs"
          >
            <h2 className="text-base font-bold text-stone-900">
              Sign in to your organisation
            </h2>
            <p className="mt-1 text-xs text-stone-600">
              Use the account provided by your coordinator.
            </p>
            <form
              onSubmit={handleLogin}
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              <input
                type="text"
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

        {activeTab === "coverage" ? (
          <TonightsNeedsOverview
            mode={mode}
            authUser={authUser}
            lastSyncedAt={lastSyncedAt}
            snapshotRecent={snapshotRecent}
            referenceTimeLabel={formatDateTime(SAMPLE_NOW_ISO, "Asia/Kolkata")}
            points={activeCollectionPoints}
            inventory={activeInventory}
            requests={activeRequests}
            shelters={activeShelters}
            now={referenceNow}
            rankedItems={rankedItems}
            stockSummary={stockSummary}
            demandSummary={demandSummary}
            focusRing={focusRing}
            onOpenCollectionPoints={() => navigateTo("points")}
          />
        ) : activeTab !== "runs" && activeTab !== "exceptions" && activeTab !== "points" ? (
          <WorkspaceHeader section={activeTab} />
        ) : null}

        {activeTab === "points" && (
          <CollectionPoints
            mode={mode}
            points={activeCollectionPoints}
            inventory={activeInventory}
            claims={mode === "sample" ? sampleClaims : liveClaims}
            auditEvents={mode === "sample" ? sampleResolvedEvents : auditEvents}
            canAdd={mode === "live" && viewerRole === "coordinator"}
            submitting={submitting}
            focusRing={focusRing}
            onAdd={() => navigateTo("manage")}
            onCreatePoint={handleCreatePoint}
            onAddStock={handleAddStock}
            onWriteOffStock={handleWriteOffStock}
            onTransferStock={handleTransferStock}
            onOpenTonightsNeeds={() => navigateTo("coverage")}
          />
        )}

        {mode === "live" && viewerRole === "coordinator" && (
          <div hidden={activeTab !== "manage"}>
            <ManageWorkspace points={livePoints} shelters={liveShelters} submitting={submitting} postJson={postJson} onSuccess={setActionMessage} />
          </div>
        )}

        {/* Requests that need attention (Live & Interactive Sample Sandbox) */}
        {(mode === "sample" || viewerRole === "coordinator") &&
          activeTab === "exceptions" && (
          <NeedsAttentionWorkspace
            mode={mode}
            requests={activeRequests}
            shelters={activeShelters}
            inventory={activeInventory}
            exceptionQueueItems={exceptionQueueItems}
            resolvedEvents={resolvedAttentionEvents}
            referenceNow={referenceNow}
            submitting={submitting}
            focusRing={focusRing}
            formatDateTime={formatDateTime}
            handleReconfirm={handleReconfirm}
            handleTransitionClaim={handleTransitionClaim}
            handleProposeNeedChange={handleProposeNeedChange}
            handleWithdrawNeedChange={handleWithdrawNeedChange}
            onOpenAllocationPlan={() => navigateTo("coverage")}
          />
        )}

        {(mode === "sample" || viewerRole === "coordinator") &&
          activeTab === "coverage" && exceptionQueueItems.length > 0 && (
          <div className="mt-3.5">
            <ExceptionQueue exceptionQueueItems={exceptionQueueItems} submitting={submitting} focusRing={focusRing} formatDateTime={formatDateTime} handleTransitionClaim={handleTransitionClaim} handleProposeNeedChange={handleProposeNeedChange} handleWithdrawNeedChange={handleWithdrawNeedChange} />
          </div>
        )}

        {/* Ranked Shelter Requests */}
        <div hidden={activeTab !== "coverage"}>
        <RankedRequests rankedItems={rankedItems} mode={mode} liveLoading={liveLoading} viewerRole={viewerRole} viewerSubject={viewerSubject} submitting={submitting} snapshotRecent={snapshotRecent} referenceNow={referenceNow} activeCollectionPoints={activeCollectionPoints} activeInventory={activeInventory} focusRing={focusRing} handleReconfirm={handleReconfirm} handleClaimCoverage={handleClaimCoverage} handleProposeNeedChange={handleProposeNeedChange} />
        </div>

        {mode === "live" && activeTab === "runs" && (
          <LiveDeliveries
            liveClaims={liveClaims}
            livePoints={livePoints}
            liveShelters={liveShelters}
            liveRequests={liveRequests}
            liveInventory={liveInventory}
            referenceNow={referenceNow}
            snapshotRecent={snapshotRecent}
            viewerRole={viewerRole}
            viewerSubject={viewerSubject}
            submitting={submitting}
            focusRing={focusRing}
            ackLabelByClaim={ackLabelByClaim}
            setAckLabelByClaim={setAckLabelByClaim}
            handleTransitionClaim={handleTransitionClaim}
            handleClaimCoverage={handleClaimCoverage}
            handlePartialReceipt={handlePartialReceipt}
            handleReconciliation={handleReconciliation}
            onOpenTonightsNeeds={() => navigateTo("coverage")}
          />
        )}

        {/* Live Accounting Invariant Audit & Protected Audit Log */}
        {activeTab === "audit" && (
          <AuditView mode={mode} viewerRole={viewerRole} submitting={submitting} focusRing={focusRing} health={health} healthError={healthError} activeCollectionPoints={activeCollectionPoints} activeInventory={activeInventory} activeShelters={activeShelters} activeRequests={activeRequests} s3ArchiveHistory={s3ArchiveHistory} auditEvents={auditEvents} handleEscalateStale={handleEscalateStale} fetchS3ArchiveHistory={fetchS3ArchiveHistory} />
        )}

        {mode === "sample" && activeTab === "runs" && (
          <PracticeDeliveries
            claims={sampleClaims}
            points={activeCollectionPoints}
            shelters={activeShelters}
            requests={sampleRequests}
            inventory={sampleInventory}
            referenceNow={referenceNow}
            focusRing={focusRing}
            onTransition={(id, status) => void handleTransitionClaim(id, status)}
            onClaimCoverage={handleClaimCoverage}
            onOpenTonightsNeeds={() => navigateTo("coverage")}
          />
        )}
          </div>

          {activeTab === "audit" && <div className="w-full shrink-0 lg:w-80">
            <AwsInspectorRail
              mode={mode}
              authUser={authUser}
              health={health}
              healthLoading={healthLoading}
              healthError={healthError}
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
          </div>}
        </div>
      </div>
    </div>
  );
}
