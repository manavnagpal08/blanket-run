"use client";

import { useMemo } from "react";
import type { CollectionPoint, InventoryRecord, ItemType } from "@/lib/types";

export const LOW_STOCK_THRESHOLD = 5;

export function useCollectionPointSummary(points: CollectionPoint[], inventory: InventoryRecord[]) {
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

  return { totals, pointSummaries, lowStockAlerts };
}
