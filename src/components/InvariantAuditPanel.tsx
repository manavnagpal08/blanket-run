"use client";

import type {
  CollectionPoint,
  InventoryRecord,
  Shelter,
  ShelterRequest,
} from "@/lib/types";
import { ShieldIcon } from "./Icons";

export function InvariantAuditPanel({
  collectionPoints,
  inventory,
  shelters,
  requests,
}: {
  collectionPoints: CollectionPoint[];
  inventory: InventoryRecord[];
  shelters: Shelter[];
  requests: ShelterRequest[];
}) {
  const invChecks = inventory.map((inv) => {
    const writtenOff = inv.writtenOff ?? 0;
    const sum = inv.available + inv.reserved + inv.delivered + writtenOff;
    const ok =
      inv.available >= 0 &&
      inv.reserved >= 0 &&
      inv.delivered >= 0 &&
      writtenOff >= 0 &&
      sum === inv.totalReceived;
    const cpName =
      collectionPoints.find((c) => c.id === inv.collectionPointId)?.name ??
      inv.collectionPointId;
    return { inv, cpName, sum, writtenOff, ok };
  });

  const reqChecks = requests.flatMap((req) => {
    const shelterName =
      shelters.find((s) => s.id === req.shelterId)?.name ?? req.shelterId;
    return req.items.map((line) => {
      const outstanding = line.requested - line.reserved - line.fulfilled;
      const ok =
        line.requested >= 0 &&
        line.reserved >= 0 &&
        line.fulfilled >= 0 &&
        outstanding >= 0 &&
        line.reserved + line.fulfilled <= line.requested;
      return { req, shelterName, line, outstanding, ok };
    });
  });

  const totalViolations =
    invChecks.filter((c) => !c.ok).length +
    reqChecks.filter((c) => !c.ok).length;

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5 text-xs shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldIcon className="h-4 w-4 text-emerald-700" />
          <h3 className="text-sm font-bold text-stone-900">
            Live Accounting Invariant Verification
          </h3>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            totalViolations === 0
              ? "bg-emerald-100 text-emerald-900"
              : "bg-rose-100 text-rose-900"
          }`}
        >
          {totalViolations === 0
            ? `PASS · 0 violations (${invChecks.length + reqChecks.length} checks)`
            : `${totalViolations} VIOLATIONS`}
        </span>
      </div>
      <p className="mt-1 text-stone-500">
        Verifies{" "}
        <code className="font-mono">
          totalReceived = available + reserved + delivered + writtenOff
        </code>{" "}
        and{" "}
        <code className="font-mono">
          outstanding = requested - reserved - fulfilled &gt;= 0
        </code>
        .
      </p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-[11px]">
          <thead>
            <tr className="border-b border-stone-200 text-stone-500">
              <th className="py-1.5 pr-3 font-medium">Entity</th>
              <th className="py-1.5 pr-3 font-medium">Item</th>
              <th className="py-1.5 pr-3 font-medium">Equation</th>
              <th className="py-1.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="tabular-nums divide-y divide-stone-100">
            {invChecks.map((c) => (
              <tr key={`${c.inv.collectionPointId}-${c.inv.itemType}`}>
                <td className="py-1.5 pr-3 font-semibold text-stone-800">
                  {c.cpName}
                </td>
                <td className="py-1.5 pr-3 capitalize">{c.inv.itemType}</td>
                <td className="py-1.5 pr-3 font-mono text-stone-600">
                  {c.inv.available}+{c.inv.reserved}+{c.inv.delivered}+
                  {c.writtenOff} = {c.inv.totalReceived}
                </td>
                <td className="py-1.5 font-bold text-emerald-700">
                  {c.ok ? "PASS" : "FAIL"}
                </td>
              </tr>
            ))}
            {reqChecks.map((c) => (
              <tr key={`${c.req.id}-${c.line.itemType}`}>
                <td className="py-1.5 pr-3 font-semibold text-stone-800">
                  {c.shelterName}
                </td>
                <td className="py-1.5 pr-3 capitalize">{c.line.itemType}</td>
                <td className="py-1.5 pr-3 font-mono text-stone-600">
                  {c.line.requested} - {c.line.reserved} - {c.line.fulfilled} ={" "}
                  {c.outstanding} open
                </td>
                <td className="py-1.5 font-bold text-emerald-700">
                  {c.ok ? "PASS" : "FAIL"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
