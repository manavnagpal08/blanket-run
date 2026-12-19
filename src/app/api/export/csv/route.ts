import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { getTableName } from "@/lib/db/client";
import { listLiveDashboardData } from "@/lib/db/repository";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getOutstandingQuantity } from "@/lib/validation";

function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsvRow(cells: unknown[]): string {
  return cells.map(sanitizeCsvCell).join(",");
}

export async function GET(request: Request) {
  try {
    const user = await requireAuth(request);
    const rl = checkRateLimit({
      key: `read:${user.userId}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const data = await listLiveDashboardData(tenantTable(user.orgId), {
      orgId: user.orgId,
      role: user.role,
      userId: user.userId,
    });

    const shelterById = new Map(data.shelters.map((s) => [s.id, s]));
    const cpById = new Map(data.collectionPoints.map((c) => [c.id, c]));

    const lines: string[] = [
      toCsvRow([
        "RecordType",
        "OrgId",
        "PrimaryLocation",
        "Area",
        "ItemOrStatus",
        "RequestedOrAvailable",
        "Reserved",
        "FulfilledOrDelivered",
        "OutstandingOrWrittenOff",
        "PriorityOrVolunteer",
        "UpdatedOrReconfirmedAt",
        "Notes",
      ]),
    ];

    for (const req of data.requests) {
      const shelter = shelterById.get(req.shelterId);
      for (const line of req.items) {
        const pending = req.pendingNeedChanges?.[line.itemType];
        lines.push(
          toCsvRow([
            "SHELTER_DEMAND",
            user.orgId,
            shelter?.name ?? req.shelterId,
            shelter?.areaLabel ?? "",
            line.itemType,
            line.requested,
            line.reserved,
            line.fulfilled,
            Math.max(0, getOutstandingQuantity(line)),
            req.priority,
            req.lastConfirmedAt,
            pending
              ? `Exception: proposed=${pending.proposedRequested}`
              : "",
          ])
        );
      }
    }

    for (const inv of data.inventory) {
      const cp = cpById.get(inv.collectionPointId);
      lines.push(
        toCsvRow([
          "INVENTORY",
          user.orgId,
          cp?.name ?? inv.collectionPointId,
          cp?.areaLabel ?? "",
          inv.itemType,
          inv.available,
          inv.reserved,
          inv.delivered,
          inv.writtenOff ?? 0,
          "",
          inv.updatedAt,
          "",
        ])
      );
    }

    for (const claim of data.claims) {
      const shelter = shelterById.get(claim.shelterId);
      const cp = cpById.get(claim.collectionPointId);
      const itemsSummary = (claim.lines ?? [])
        .map((i) => `${i.itemType}:${i.quantity}`)
        .join("; ");
      lines.push(
        toCsvRow([
          "CLAIM",
          user.orgId,
          `${cp?.name ?? claim.collectionPointId} -> ${shelter?.name ?? claim.shelterId}`,
          shelter?.areaLabel ?? "",
          claim.status,
          "",
          "",
          "",
          "",
          claim.volunteerLabel,
          claim.updatedAt,
          itemsSummary,
        ])
      );
    }

    const datePart = new Date().toISOString().slice(0, 10);
    const filename = `blanket-run-ops-${user.orgId}-${datePart}.csv`;

    return new NextResponse(lines.join("\r\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
