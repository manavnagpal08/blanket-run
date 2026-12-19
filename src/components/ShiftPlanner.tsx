"use client";

import { useMemo, useState } from "react";
import { buildShiftPlan } from "@/lib/shift-plan";
import type { CollectionPoint, InventoryRecord, ItemType, Shelter, ShelterRequest } from "@/lib/types";

export function ShiftPlanner(props: { points: CollectionPoint[]; inventory: InventoryRecord[]; requests: ShelterRequest[]; shelters: Shelter[]; now: Date; snapshotRecent: boolean; mode: "sample" | "live" }) {
  const [pointId, setPointId] = useState("");
  const [itemType, setItemType] = useState<ItemType>("blankets");
  const [quantity, setQuantity] = useState("0");
  const selectedPoint = props.points.some((point) => point.id === pointId) ? pointId : props.points[0]?.id ?? "";
  const validQuantity = /^\d{1,6}$/.test(quantity) && Number(quantity) <= 100000;
  const plan = useMemo(() => {
    const base = { points: props.points, inventory: props.inventory, requests: props.requests, shelters: props.shelters, now: props.now };
    try {
      const current = buildShiftPlan(base);
      const projected = selectedPoint && validQuantity ? buildShiftPlan({ ...base, scenario: { pointId: selectedPoint, itemType, quantity: Number(quantity) } }) : current;
      return { current, projected };
    } catch { return null; }
  }, [props.points, props.inventory, props.requests, props.shelters, props.now, selectedPoint, validQuantity, itemType, quantity]);
  return (
    <section aria-labelledby="shift-plan-title" className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Decision support</p>
          <h2 id="shift-plan-title" className="mt-1 text-lg font-semibold text-stone-900">Tonight’s shared-stock plan</h2>
          <p className="mt-1 max-w-3xl text-sm text-stone-600">See how available supplies could be distributed across all requests, in priority order. Each unit is counted once.</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">Planning only</span>
      </div>
      {props.mode === "live" && !props.snapshotRecent && <p role="status" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Live data may be out of date. Refresh the dashboard before relying on this plan.</p>}
      {!plan ? <p role="alert" className="mt-4 text-sm text-red-800">The plan could not be calculated from the current inventory. Check the inventory records.</p> : <>
        <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
          {[{ label: "Outstanding", value: plan.projected.totals.outstanding }, { label: "Could cover", value: plan.projected.totals.planned }, { label: "Still needed", value: plan.projected.totals.shortage }].map((stat) => <div key={stat.label} className="rounded-xl bg-stone-50 p-3"><p className="text-xs text-stone-600">{stat.label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-stone-900">{stat.value}</p></div>)}
        </div>
        <details className="mt-4 rounded-xl border border-stone-200 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-stone-800">Try an incoming donation</summary>
          <p className="mt-2 text-xs text-stone-600">Explore a hypothetical delivery. It does not add stock or reserve anything.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-stone-700">Collection point<select value={selectedPoint} onChange={(e) => setPointId(e.target.value)} disabled={!props.points.length} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white p-2 text-sm"><option value="" disabled>Choose a point</option>{props.points.map((point) => <option key={point.id} value={point.id}>{point.name}</option>)}</select></label>
            <label className="text-xs font-medium text-stone-700">Item<select value={itemType} onChange={(e) => setItemType(e.target.value as ItemType)} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white p-2 text-sm"><option value="blankets">Blankets</option><option value="jackets">Jackets</option></select></label>
            <label className="text-xs font-medium text-stone-700">Extra units<input type="number" min="0" max="100000" step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} aria-invalid={!validQuantity} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white p-2 text-sm" /></label>
          </div>
          {!validQuantity ? <p role="alert" className="mt-2 text-xs text-red-800">Enter a whole number from 0 to 100,000.</p> : <p className="mt-3 text-sm text-emerald-800">Potential additional coverage: <strong>{plan.projected.totals.planned - plan.current.totals.planned}</strong> units</p>}
        </details>
        <div className="mt-4 space-y-2">
          {plan.projected.requests.length === 0 ? <p className="text-sm text-stone-600">No outstanding requests to plan.</p> : plan.projected.requests.map((request, index) => <div key={request.requestId} className="rounded-xl border border-stone-200 p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold text-stone-900">{index + 1}. {request.shelterName}</p><span className="text-xs text-stone-600">{request.priority === "urgent" ? "Urgent" : "Normal"}{request.needsConfirmation ? " · Needs reconfirmation" : ""}{request.needsReview ? " · Changed need under review" : ""}</span></div>
            <p className="mt-1 text-stone-700">{request.assignments.length ? request.assignments.map((a) => `${a.quantity} ${a.itemType} from ${a.pointName}`).join(" · ") : "No available stock allocated"}</p>
            {(request.shortage.blankets > 0 || request.shortage.jackets > 0) && <p className="mt-1 text-xs font-medium text-amber-800">Still needed: {request.shortage.blankets} blankets · {request.shortage.jackets} jackets</p>}
          </div>)}
        </div>
        <p className="mt-4 text-xs text-stone-500">This is a snapshot-based suggestion, not a reservation or route. Confirm stale or changed needs and create a claim to reserve stock.</p>
      </>}
    </section>
  );
}
