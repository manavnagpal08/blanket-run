import { tenantTable } from "@/lib/db/tenant-table";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth/session";
import { getTableName } from "@/lib/db/client";
import {
  addInventoryStock,
  createCollectionPoint,
  createShelter,
  createShelterRequest,
  reconfirmShelterRequest,
} from "@/lib/db/repository";
import { RATE_LIMIT_POLICIES, enforceRateLimit } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  try {
    const user = await requireAuth(request, { allowedRoles: ["coordinator"] });
    const limited = await enforceRateLimit({
      ...RATE_LIMIT_POLICIES.seedDemo,
      key: `${user.orgId}:${user.userId}`,
    });
    if (limited) return limited;

    const tableName = tenantTable(user.orgId);
    const cpNorth = await createCollectionPoint(
      {
        name: "Northside Community Hall (Fictional Demo)",
        areaLabel: "North District · Fictional Demo",
        orgId: user.orgId,
      },
      tableName
    );
    await addInventoryStock(
      {
        collectionPointId: cpNorth.id,
        itemType: "blankets",
        quantityDelta: 30,
        conditionNote: "Heavy wool, clean",
        orgId: user.orgId,
      },
      tableName
    );
    await addInventoryStock(
      {
        collectionPointId: cpNorth.id,
        itemType: "jackets",
        quantityDelta: 5,
        conditionNote: "Insulated winter coats",
        orgId: user.orgId,
      },
      tableName
    );

    const cpOak = await createCollectionPoint(
      {
        name: "Oakwood Library Annex (Fictional Demo)",
        areaLabel: "East District · Fictional Demo",
        orgId: user.orgId,
      },
      tableName
    );
    await addInventoryStock(
      {
        collectionPointId: cpOak.id,
        itemType: "blankets",
        quantityDelta: 12,
        orgId: user.orgId,
      },
      tableName
    );
    await addInventoryStock(
      {
        collectionPointId: cpOak.id,
        itemType: "jackets",
        quantityDelta: 6,
        orgId: user.orgId,
      },
      tableName
    );

    const shCedar = await createShelter(
      {
        name: "Cedar Street Warming Center (Fictional Demo)",
        areaLabel: "Central Ward · Fictional Demo",
        orgId: user.orgId,
      },
      tableName
    );
    const reqCedar = await createShelterRequest(
      {
        shelterId: shCedar.id,
        priority: "urgent",
        neededBy: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
        timezone: "Asia/Kolkata",
        items: [
          { itemType: "blankets", requested: 20 },
          { itemType: "jackets", requested: 10 },
        ],
        actor: user.email,
        orgId: user.orgId,
      },
      tableName
    );
    // Simulate a 28-hour stale confirmation so Tonight's Coverage flags it immediately
    await reconfirmShelterRequest(
      {
        requestId: reqCedar.id,
        actor: user.email,
        orgId: user.orgId,
        confirmedAt: new Date(Date.now() - 28 * 60 * 60 * 1000).toISOString(),
      },
      tableName
    );

    const shRiver = await createShelter(
      {
        name: "Riverbend Overnight Shelter (Fictional Demo)",
        areaLabel: "South Ward · Fictional Demo",
        orgId: user.orgId,
      },
      tableName
    );
    await createShelterRequest(
      {
        shelterId: shRiver.id,
        priority: "urgent",
        neededBy: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        timezone: "Asia/Kolkata",
        items: [
          { itemType: "blankets", requested: 14 },
          { itemType: "jackets", requested: 6 },
        ],
        actor: user.email,
        orgId: user.orgId,
      },
      tableName
    );

    const shElm = await createShelter(
      {
        name: "Elm Park Family Refuge (Fictional Demo)",
        areaLabel: "West Ward · Fictional Demo",
        orgId: user.orgId,
      },
      tableName
    );
    await createShelterRequest(
      {
        shelterId: shElm.id,
        priority: "normal",
        neededBy: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
        timezone: "Asia/Kolkata",
        items: [
          { itemType: "blankets", requested: 10 },
          { itemType: "jackets", requested: 4 },
        ],
        actor: user.email,
        orgId: user.orgId,
      },
      tableName
    );

    return NextResponse.json(
      {
        seeded: true,
        collectionPoints: [cpNorth.id, cpOak.id],
        shelters: [shCedar.id, shRiver.id, shElm.id],
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
