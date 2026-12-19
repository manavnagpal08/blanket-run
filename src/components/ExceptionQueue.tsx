"use client";

import { deliveryStatusLabel } from "@/lib/delivery-labels";
import type { ExceptionQueueItem } from "@/lib/exception-queue";
import type { ClaimStatus, ItemType } from "@/lib/types";

interface Props {
  exceptionQueueItems: ExceptionQueueItem[];
  submitting: boolean;
  focusRing: string;
  formatDateTime: (iso: string, timeZone: string) => string;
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
}

export function ExceptionQueue({
  exceptionQueueItems,
  submitting,
  focusRing,
  formatDateTime,
  handleTransitionClaim,
  handleProposeNeedChange,
  handleWithdrawNeedChange,
}: Props) {
  return (
    <section
      aria-label="Requests that need attention"
      className="mb-8 rounded-2xl border border-amber-200/90 bg-white p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold tracking-tight text-stone-900">
            Requests that need attention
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
          Resolved only when the reduction applies or you explicitly withdraw
          the proposal.
        </p>
      </div>

      {exceptionQueueItems.length === 0 ? (
        <p className="mt-3 text-xs text-stone-500">
          There are no changed requests waiting for review.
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
                    <span className="capitalize">{ex.pending.itemType}</span>
                  </p>
                  <p className="mt-0.5 text-stone-600">
                    Reported:{" "}
                    {formatDateTime(
                      ex.pending.requestedAt,
                      ex.request.timezone,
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
                  <p className="font-bold text-amber-700">{ex.reserved}</p>
                </div>
                <div className="rounded-lg bg-white px-2.5 py-2">
                  <span className="text-stone-500">Fulfilled</span>
                  <p className="font-bold text-emerald-700">{ex.fulfilled}</p>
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
                        (l) => l.itemType === ex.pending.itemType,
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
                            {deliveryStatusLabel(claim.status)}
                          </span>
                          {claim.status === "CLAIMED" ? (
                            <p className="mt-0.5 text-[11px] text-stone-600">
                              Effect: cancelling releases {qty}{" "}
                              {ex.pending.itemType} back to available stock and
                              outstanding demand so you can retry the reduction.
                            </p>
                          ) : (
                            <p className="mt-0.5 text-[11px] text-rose-800">
                              Manual coordination required: contact this
                              volunteer directly. No automatic cancellation,
                              rerouting, or notification was sent.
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
                      String(ex.pending.proposedRequested),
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
                      ex.pending.itemType,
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
  );
}
