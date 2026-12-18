import { randomUUID } from "node:crypto";
import { DeleteCommand, GetCommand } from "@aws-sdk/lib-dynamodb";
import { expect, it } from "vitest";
import { getDynamoDocClient, getTableName } from "./client";
import { addInventoryStock, createAtomicClaim, createCollectionPoint, createShelter, createShelterRequest, proposeRequestItemChange, transitionClaimStatus } from "./repository";
import { recordPartialReceipt } from "./partial-receipts";
import { reconcileClaim } from "./reconcile";

it("persists partial receipts without double counting using DynamoDB", async () => {
  const table = getTableName(), doc = getDynamoDocClient(), keys: Array<{PK:string; SK:string}> = [];
  const track = (PK: string, SK: string) => keys.push({ PK, SK });
  const first = randomUUID(), second = randomUUID(), idem = randomUUID();
  try {
    const cp = await createCollectionPoint({ name: "Receipt test point", areaLabel: "Test" }, table); track(`COLLECTION_POINT#${cp.id}`, "METADATA");
    await addInventoryStock({ collectionPointId: cp.id, itemType: "blankets", quantityDelta: 20 }, table); track(`COLLECTION_POINT#${cp.id}`, "INVENTORY#blankets");
    const shelter = await createShelter({ name: "Receipt test shelter", areaLabel: "Test" }, table); track(`SHELTER#${shelter.id}`, "METADATA");
    const req = await createShelterRequest({ shelterId: shelter.id, priority: "normal", neededBy: "2026-12-20T12:00:00Z", timezone: "Asia/Kolkata", items: [{ itemType: "blankets", requested: 20 }] }, table); track(`REQUEST#${req.id}`, "METADATA"); track(`REQUEST#${req.id}`, "ITEM#blankets");
    const claim = await createAtomicClaim({ collectionPointId: cp.id, shelterId: shelter.id, requestId: req.id, volunteerLabel: "Test", idempotencyKey: idem, lines: [{ itemType: "blankets", quantity: 20 }] }, table); track(`CLAIM#${claim.claim.id}`, "METADATA"); track(`IDEMPOTENCY#${idem}`, "METADATA");
    await transitionClaimStatus({ claimId: claim.claim.id, targetStatus: "PICKED_UP", actor: "Test" }, table);
    const input = { claimId: claim.claim.id, operationId: first, actor: "Test", lines: [{ itemType: "blankets" as const, quantity: 15 }], discrepancy: "Five remain" };
    track(`RECEIPT_OPERATION#${first}`, "METADATA"); track(`RECEIPT_OPERATION#${second}`, "METADATA");
    const concurrent = await Promise.allSettled([recordPartialReceipt(input, table), recordPartialReceipt(input, table)]);
    expect(concurrent.filter(result => result.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(concurrent.some(result => result.status === "fulfilled" && !result.value.replay)).toBe(true);
    expect(await recordPartialReceipt(input, table)).toMatchObject({ replay: true });
    await expect(transitionClaimStatus({ claimId: claim.claim.id, targetStatus: "DELIVERED", actor: "Test" }, table)).rejects.toThrow("CONFLICT");
    const after = await doc.send(new GetCommand({ TableName: table, Key: { PK: `COLLECTION_POINT#${cp.id}`, SK: "INVENTORY#blankets" }, ConsistentRead: true }));
    expect(after.Item).toMatchObject({ reserved: 5, delivered: 15, totalReceived: 20 });
    expect(await recordPartialReceipt({ ...input, operationId: second, lines: [{ itemType: "blankets", quantity: 5 }] }, table)).toMatchObject({ complete: true });
    const final = await doc.send(new GetCommand({ TableName: table, Key: { PK: `REQUEST#${req.id}`, SK: "ITEM#blankets" }, ConsistentRead: true }));
    expect(final.Item).toMatchObject({ reserved: 0, fulfilled: 20 });
    const finalClaim = await doc.send(new GetCommand({ TableName: table, Key: { PK: `CLAIM#${claim.claim.id}`, SK: "METADATA" }, ConsistentRead: true }));
    expect(finalClaim.Item?.statusHistory.at(-1).status).toBe("DELIVERED");
    expect(finalClaim.Item?.receiptHistory[0].discrepancy).toBe("Five remain");
  } finally {
    for (const key of keys) await doc.send(new DeleteCommand({ TableName: table, Key: key }));
  }
}, 120000);

it("reconciles returned and lost items after a partial delivery", async () => {
  const table = getTableName(), doc = getDynamoDocClient(), keys: Array<{PK:string; SK:string}> = [];
  const track = (PK: string, SK: string) => keys.push({ PK, SK });
  const idem = randomUUID(), receiptId = randomUUID(), op = randomUUID();
  try {
    const cp = await createCollectionPoint({name:"Reconcile test",areaLabel:"Test"}, table); track(`COLLECTION_POINT#${cp.id}`,"METADATA");
    await addInventoryStock({collectionPointId:cp.id,itemType:"blankets",quantityDelta:20},table); track(`COLLECTION_POINT#${cp.id}`,"INVENTORY#blankets");
    const sh = await createShelter({name:"Test shelter",areaLabel:"Test"},table); track(`SHELTER#${sh.id}`,"METADATA");
    const req = await createShelterRequest({shelterId:sh.id,priority:"normal",neededBy:"2026-12-20T12:00:00Z",timezone:"Asia/Kolkata",items:[{itemType:"blankets",requested:20}]},table); track(`REQUEST#${req.id}`,"METADATA"); track(`REQUEST#${req.id}`,"ITEM#blankets");
    const created = await createAtomicClaim({collectionPointId:cp.id,shelterId:sh.id,requestId:req.id,volunteerLabel:"Test",idempotencyKey:idem,lines:[{itemType:"blankets",quantity:20}]},table); track(`CLAIM#${created.claim.id}`,"METADATA"); track(`IDEMPOTENCY#${idem}`,"METADATA");
    await transitionClaimStatus({claimId:created.claim.id,targetStatus:"PICKED_UP",actor:"Test"},table);
    const change = await proposeRequestItemChange({requestId:req.id,itemType:"blankets",proposedRequested:17,actor:"Test"},table);
    expect(change.reviewRequired).toBe(true);
    track(`RECEIPT_OPERATION#${receiptId}`,"METADATA");
    await recordPartialReceipt({claimId:created.claim.id,operationId:receiptId,actor:"Test",lines:[{itemType:"blankets",quantity:15}]},table);
    track(`RECONCILE#${op}`,"METADATA");
    const input = {claimId:created.claim.id,operationId:op,actor:"Test",lines:[{itemType:"blankets" as const,returned:3,lost:2}]};
    const concurrent = await Promise.allSettled([reconcileClaim(input,table), reconcileClaim(input,table)]);
    expect(concurrent.some(result => result.status === "fulfilled" && !result.value.replay)).toBe(true);
    expect(await reconcileClaim(input,table)).toMatchObject({replay:true});
    const inventory = (await doc.send(new GetCommand({TableName:table,Key:{PK:`COLLECTION_POINT#${cp.id}`,SK:"INVENTORY#blankets"},ConsistentRead:true}))).Item;
    expect(inventory).toMatchObject({available:3,reserved:0,delivered:15,writtenOff:2,totalReceived:20});
    const demand = (await doc.send(new GetCommand({TableName:table,Key:{PK:`REQUEST#${req.id}`,SK:"ITEM#blankets"},ConsistentRead:true}))).Item;
    expect(demand).toMatchObject({reserved:0,fulfilled:15,outstanding:5});
    const resolved = await proposeRequestItemChange({requestId:req.id,itemType:"blankets",proposedRequested:17,actor:"Test"},table);
    expect(resolved.applied).toBe(true);
    const updatedDemand = (await doc.send(new GetCommand({TableName:table,Key:{PK:`REQUEST#${req.id}`,SK:"ITEM#blankets"},ConsistentRead:true}))).Item;
    expect(updatedDemand).toMatchObject({requested:17,reserved:0,fulfilled:15,outstanding:2});
    await expect(recordPartialReceipt({claimId:created.claim.id,operationId:randomUUID(),actor:"Test",lines:[{itemType:"blankets",quantity:1}]},table)).rejects.toThrow("picked up");
  } finally { for (const key of keys) await doc.send(new DeleteCommand({TableName:table,Key:key})); }
}, 120000);
