import type { FormEvent } from "react";
import type { Claim } from "@/lib/types";

interface Props {
  claim: Claim;
  submitting: boolean;
  onReceipt: (event: FormEvent<HTMLFormElement>, claim: Claim) => Promise<void>;
  onReconcile: (
    event: FormEvent<HTMLFormElement>,
    claim: Claim,
  ) => Promise<void>;
}

export function DeliveryReceiptForms({
  claim,
  submitting,
  onReceipt,
  onReconcile,
}: Props) {
  return (
    <div className="mt-4 space-y-4 border-t border-stone-200 pt-4">
      <form
        className="grid gap-2"
        onSubmit={(event) => void onReceipt(event, claim)}
      >
        <h4 className="text-sm font-semibold text-stone-900">
          Record items received
        </h4>
        <p className="text-xs text-stone-600">
          Enter only the items the shelter says it received. Other items remain
          reserved.
        </p>
        {claim.lines.map((line) => {
          const remaining =
            line.quantity - (claim.receivedQuantities?.[line.itemType] ?? 0);
          return (
            <label key={line.itemType} className="text-sm text-stone-700">
              Received {line.itemType} ({remaining} remaining)
              <input
                className="ml-2 w-20 rounded-lg border border-stone-300 p-2"
                type="number"
                name={line.itemType}
                min={0}
                max={remaining}
                step={1}
                required
                defaultValue={0}
              />
            </label>
          );
        })}
        <label className="text-sm text-stone-700">
          Note about a difference (optional)
          <input
            className="mt-1 block w-full rounded-lg border border-stone-300 p-2"
            name="discrepancy"
            maxLength={300}
          />
        </label>
        <button
          disabled={submitting}
          className="w-fit rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold disabled:opacity-50"
          type="submit"
        >
          Save receipt
        </button>
      </form>
      <details className="border-t border-stone-200 pt-3">
        <summary className="cursor-pointer text-sm font-semibold text-stone-900">
          Account for items not received
        </summary>
        <form
          className="mt-3 grid gap-3"
          onSubmit={(event) => void onReconcile(event, claim)}
        >
          <p className="text-xs text-stone-600">
            For each remaining item, record how many were returned and how many
            were lost. Account for the entire remainder.
          </p>
          {claim.lines.map((line) => {
            const remaining =
              line.quantity - (claim.receivedQuantities?.[line.itemType] ?? 0);
            return (
              <fieldset
                key={line.itemType}
                className="rounded-lg bg-stone-50 p-3"
              >
                <legend className="text-sm font-semibold capitalize">
                  {line.itemType}: {remaining} remaining
                </legend>
                <div className="flex flex-wrap gap-3">
                  <label className="text-sm">
                    Returned
                    <input
                      className="ml-2 w-20 rounded-lg border border-stone-300 p-2"
                      type="number"
                      min={0}
                      max={remaining}
                      step={1}
                      required
                      name={`${line.itemType}-returned`}
                      defaultValue={0}
                    />
                  </label>
                  <label className="text-sm">
                    Lost
                    <input
                      className="ml-2 w-20 rounded-lg border border-stone-300 p-2"
                      type="number"
                      min={0}
                      max={remaining}
                      step={1}
                      required
                      name={`${line.itemType}-lost`}
                      defaultValue={0}
                    />
                  </label>
                </div>
              </fieldset>
            );
          })}
          <button
            disabled={submitting}
            className="w-fit rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold disabled:opacity-50"
            type="submit"
          >
            Confirm remaining items
          </button>
        </form>
      </details>
    </div>
  );
}
