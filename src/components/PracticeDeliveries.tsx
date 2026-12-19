import { deliveryStatusLabel } from "@/lib/delivery-labels";
import type { Claim, ClaimStatus } from "@/lib/types";

export function PracticeDeliveries({
  claims,
  onTransition,
}: {
  claims: Claim[];
  onTransition: (id: string, status: Exclude<ClaimStatus, "CLAIMED">) => void;
}) {
  return (
    <section aria-label="Practice deliveries" className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-stone-900">
          Practice deliveries ({claims.length})
        </h2>
        <p className="mt-1 text-sm text-stone-600">
          Try pickup, delivery, and cancellation with example information. Your
          changes are not saved.
        </p>
      </div>
      {claims.length === 0 ? (
        <p className="rounded-xl bg-white p-4 text-sm text-stone-600">
          No practice deliveries yet. Choose a shelter request to try one.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {claims.map((claim) => (
            <article
              key={claim.id}
              className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-stone-900">
                  {claim.volunteerLabel}
                </h3>
                <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-700">
                  {deliveryStatusLabel(claim.status)}
                </span>
              </div>
              <p className="mt-2 text-sm text-stone-700">
                {claim.lines
                  .map((line) => `${line.quantity} ${line.itemType}`)
                  .join(" · ")}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {claim.status === "CLAIMED" && (
                  <>
                    <button
                      type="button"
                      onClick={() => onTransition(claim.id, "PICKED_UP")}
                      className="rounded-xl bg-emerald-900 px-3 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      Mark picked up
                    </button>
                    <button
                      type="button"
                      onClick={() => onTransition(claim.id, "CANCELLED")}
                      className="rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      Cancel pickup
                    </button>
                  </>
                )}
                {claim.status === "PICKED_UP" && (
                  <button
                    type="button"
                    onClick={() => onTransition(claim.id, "DELIVERED")}
                    className="rounded-xl bg-emerald-900 px-3 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2"
                  >
                    Record delivery
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
