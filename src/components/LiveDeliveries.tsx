"use client";

import {
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { deliveryStatusLabel } from "@/lib/delivery-labels";
import type {
  Claim,
  ClaimStatus,
  CollectionPoint,
  Shelter,
  ShelterRequest,
} from "@/lib/types";
import { DeliveryReceiptForms } from "./DeliveryReceiptForms";

interface Props {
  liveClaims: Claim[];
  livePoints: CollectionPoint[];
  liveShelters: Shelter[];
  liveRequests: ShelterRequest[];
  viewerRole: "coordinator" | "volunteer" | null;
  submitting: boolean;
  focusRing: string;
  ackLabelByClaim: Record<string, string>;
  setAckLabelByClaim: Dispatch<SetStateAction<Record<string, string>>>;
  handleTransitionClaim: (
    id: string,
    status: Exclude<ClaimStatus, "CLAIMED">,
  ) => Promise<void>;
  handlePartialReceipt: (
    event: FormEvent<HTMLFormElement>,
    claim: Claim,
  ) => Promise<void>;
  handleReconciliation: (
    event: FormEvent<HTMLFormElement>,
    claim: Claim,
  ) => Promise<void>;
}

export function LiveDeliveries({
  liveClaims,
  livePoints,
  liveShelters,
  liveRequests,
  viewerRole,
  submitting,
  focusRing,
  ackLabelByClaim,
  setAckLabelByClaim,
  handleTransitionClaim,
  handlePartialReceipt,
  handleReconciliation,
}: Props) {
  const [showArchivedClaims, setShowArchivedClaims] = useState(false);
  const [printClaimId, setPrintClaimId] = useState<string | null>(null);
  const activeClaims = liveClaims.filter(
    (claim) => claim.status === "CLAIMED" || claim.status === "PICKED_UP",
  );
  const visibleClaims = showArchivedClaims ? liveClaims : activeClaims;
  const printedClaim = printClaimId
    ? liveClaims.find((claim) => claim.id === printClaimId)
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
            Follow each delivery from reservation to pickup and receipt.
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
              <strong>Status:</strong>{" "}
              {deliveryStatusLabel(printedClaim.status)}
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
          No active deliveries yet. Choose a shelter request to reserve a
          pickup.
        </div>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {visibleClaims.map((claim) => {
            const shelterName =
              liveShelters.find((s) => s.id === claim.shelterId)?.name ??
              claim.shelterId;
            const pointName =
              livePoints.find((p) => p.id === claim.collectionPointId)?.name ??
              claim.collectionPointId;
            const claimRequest = liveRequests.find(
              (r) => r.id === claim.requestId,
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
                    {deliveryStatusLabel(claim.status)}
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
                    <strong>
                      {claim.deliveryAcknowledgement.acknowledgedByLabel}
                    </strong>{" "}
                    (self-reported at{" "}
                    {new Date(
                      claim.deliveryAcknowledgement.recordedAt,
                    ).toLocaleString()}
                    )
                  </p>
                )}
                {claim.receipt && (
                  <p className="mt-1 text-stone-600">
                    Full delivery self-reported by {claim.receipt.recordedBy} at{" "}
                    {new Date(claim.receipt.recordedAt).toLocaleString()}.
                  </p>
                )}
                {claim.receivedQuantities && (
                  <p className="mt-1 text-stone-700">
                    Self-reported received:{" "}
                    {Object.entries(claim.receivedQuantities)
                      .map(([item, quantity]) => `${quantity} ${item}`)
                      .join(" · ")}
                    . Remaining quantities stay reserved.
                  </p>
                )}
                {claim.receiptHistory?.map((receipt) => (
                  <p key={receipt.operationId} className="mt-1 text-stone-700">
                    {new Date(receipt.at).toLocaleString()}: self-reported{" "}
                    {receipt.lines
                      .filter((line) => line.quantity > 0)
                      .map((line) => `${line.quantity} ${line.itemType}`)
                      .join(", ")}
                    {receipt.discrepancy ? ` — ${receipt.discrepancy}` : ""}
                  </p>
                ))}
                {claim.reconciliation && (
                  <p className="mt-1 text-stone-700">
                    Reconciled{" "}
                    {new Date(claim.reconciliation.at).toLocaleString()}:{" "}
                    {claim.reconciliation.lines
                      .map(
                        (line) =>
                          `${line.itemType}: ${line.returned} returned, ${line.lost} written off`,
                      )
                      .join(" · ")}
                  </p>
                )}
                {viewerRole === "coordinator" &&
                  claim.status === "PICKED_UP" && (
                    <DeliveryReceiptForms
                      claim={claim}
                      submitting={submitting}
                      onReceipt={handlePartialReceipt}
                      onReconcile={handleReconciliation}
                    />
                  )}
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
                          void handleTransitionClaim(claim.id, "PICKED_UP")
                        }
                        className={`btn-tactile rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 ${focusRing}`}
                      >
                        Mark Picked Up
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          void handleTransitionClaim(claim.id, "CANCELLED")
                        }
                        className={`btn-tactile rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 ${focusRing}`}
                      >
                        Cancel Claim
                      </button>
                    </>
                  )}
                  {claim.status === "PICKED_UP" &&
                    !claim.receivedQuantities && (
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
}
