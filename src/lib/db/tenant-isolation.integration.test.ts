import { randomUUID } from "node:crypto";
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient, waitUntilTableExists, waitUntilTableNotExists } from "@aws-sdk/client-dynamodb";
import { expect, it } from "vitest";
import { addInventoryStock, createAtomicClaim, createCollectionPoint, createShelter, createShelterRequest, listLiveDashboardData, transitionClaimStatus } from "./repository";
import { recordPartialReceipt } from "./partial-receipts";
import { reconcileClaim } from "./reconcile";

// Opt-in: creates exactly two temporary on-demand tables and deletes only those names.
it.skipIf(process.env.RUN_TENANT_INTEGRATION !== "1")("isolates business records and idempotency keys in separate organization tables", async () => {
  const client = new DynamoDBClient({ region: process.env.AWS_REGION || "us-east-1" });
  const suffix = randomUUID().replaceAll("-", "");
  const tables = [`blanket-run-test-a-${suffix}`, `blanket-run-test-b-${suffix}`];
  const created: string[] = [];
  let testFailed = false;
  try {
    for (const table of tables) {
      await client.send(new CreateTableCommand({ TableName: table, BillingMode: "PAY_PER_REQUEST", AttributeDefinitions: [{ AttributeName: "PK", AttributeType: "S" }, { AttributeName: "SK", AttributeType: "S" }], KeySchema: [{ AttributeName: "PK", KeyType: "HASH" }, { AttributeName: "SK", KeyType: "RANGE" }] }));
      created.push(table);
      await waitUntilTableExists({ client, maxWaitTime: 90 }, { TableName: table });
    }
    const build = async (table: string) => {
      const point = await createCollectionPoint({ name: "Test point", areaLabel: "Test" }, table);
      await addInventoryStock({ collectionPointId: point.id, itemType: "blankets", quantityDelta: 5 }, table);
      const shelter = await createShelter({ name: "Test shelter", areaLabel: "Test" }, table);
      const request = await createShelterRequest({ shelterId: shelter.id, priority: "normal", neededBy: "2026-12-20T12:00:00Z", timezone: "Asia/Kolkata", items: [{ itemType: "blankets", requested: 5 }] }, table);
      return { point, shelter, request };
    };
    const a = await build(tables[0]), b = await build(tables[1]);
    await expect(addInventoryStock({ collectionPointId: a.point.id, itemType: "blankets", quantityDelta: 1 }, tables[1])).rejects.toThrow(/NOT_FOUND/);
    const key = `shared-${randomUUID()}`;
    const claim = async (table: string, context: typeof a) => createAtomicClaim({ collectionPointId: context.point.id, shelterId: context.shelter.id, requestId: context.request.id, ownerSub: "test-owner", volunteerLabel: "test-owner", idempotencyKey: key, lines: [{ itemType: "blankets", quantity: 3 }] }, table);
    const ca = await claim(tables[0], a), cb = await claim(tables[1], b);
    expect(ca.claim.id).not.toBe(cb.claim.id);
    await expect(transitionClaimStatus({ claimId: ca.claim.id, targetStatus: "PICKED_UP", actor: "test-owner", ownerSub: "test-owner" }, tables[1])).rejects.toThrow(/NOT_FOUND/);
    await transitionClaimStatus({ claimId: ca.claim.id, targetStatus: "PICKED_UP", actor: "test-owner", ownerSub: "test-owner" }, tables[0]);
    await expect(recordPartialReceipt({ claimId: ca.claim.id, operationId: randomUUID(), actor: "test-owner", lines: [{ itemType: "blankets", quantity: 1 }] }, tables[1])).rejects.toThrow(/CONFLICT/);
    await expect(reconcileClaim({ claimId: ca.claim.id, operationId: randomUUID(), actor: "test-owner", lines: [{ itemType: "blankets", returned: 3, lost: 0 }] }, tables[1])).rejects.toThrow(/CONFLICT/);
    expect((await listLiveDashboardData(tables[0])).shelters.map(x => x.id)).toEqual([a.shelter.id]);
    expect((await listLiveDashboardData(tables[1])).shelters.map(x => x.id)).toEqual([b.shelter.id]);
  } catch (error) {
    testFailed = true;
    throw error;
  } finally {
    const cleanup = await Promise.allSettled(created.map(async (table) => {
      await client.send(new DeleteTableCommand({ TableName: table }));
      await waitUntilTableNotExists({ client, maxWaitTime: 90 }, { TableName: table });
    }));
    const failedTables = cleanup.flatMap((result, index) => result.status === "rejected" ? [created[index]] : []);
    client.destroy();
    if (failedTables.length) {
      console.error(`Temporary test tables require cleanup: ${failedTables.join(", ")}`);
      if (!testFailed) throw new Error("Temporary table cleanup failed");
    }
  }
}, 300000);
