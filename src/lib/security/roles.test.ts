import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
const mocks = vi.hoisted(() => ({ create: vi.fn(), transition: vi.fn(), dashboard: vi.fn() }));
vi.mock("@/lib/db/repository", () => ({ createAtomicClaim: mocks.create, transitionClaimStatus: mocks.transition, listLiveDashboardData: mocks.dashboard }));
import { POST as createClaim } from "@/app/api/claims/route";
import { POST as transition } from "@/app/api/claims/[id]/transition/route";
import { GET as dashboard } from "@/app/api/dashboard/route";

describe("volunteer claim ownership", () => {
  let cookie: string;
  beforeEach(() => {
    const secret = "test-password-longer-than-24-characters";
    process.env.LOCAL_DEMO_PASSWORD = secret;
    const p = Buffer.from(JSON.stringify({ sub:"vol-1", role:"volunteer", sid:"session-1", exp:Math.floor(Date.now()/1000)+100 })).toString("base64url");
    cookie = `blanket_session=${p}.${createHmac("sha256", secret).update(p).digest("base64url")}`;
    vi.clearAllMocks();
  });
  it("binds claim ownership to session instead of supplied label", async () => {
    mocks.create.mockResolvedValue({ claim:{}, idempotentReplay:false });
    const req = new Request("http://localhost/api/claims", { method:"POST", headers:{cookie,"content-type":"application/json"}, body: JSON.stringify({collectionPointId:"cp-1",shelterId:"sh-1",requestId:"req-1",volunteerLabel:"someone-else",idempotencyKey:"abcdefgh",lines:[{itemType:"blankets",quantity:1}]}) });
    expect((await createClaim(req)).status).toBe(201);
    expect(mocks.create.mock.calls[0][0]).toMatchObject({ownerSub:"vol-1",volunteerLabel:"vol-1"});
  });
  it("passes session ownership into transition and hides others' claims", async () => {
    mocks.transition.mockResolvedValue({});
    const req = new Request("http://localhost/api/claims/c/transition", {method:"POST",headers:{cookie,"content-type":"application/json"},body:JSON.stringify({targetStatus:"PICKED_UP",actor:"another"})});
    expect((await transition(req,{params:Promise.resolve({id:"c"})})).status).toBe(200);
    expect(mocks.transition.mock.calls[0][0]).toMatchObject({ownerSub:"vol-1",actor:"vol-1"});
    mocks.dashboard.mockResolvedValue({claims:[{ownerSub:"vol-1"},{ownerSub:"vol-2"},{}],requests:[],shelters:[],collectionPoints:[],inventory:[]});
    const response = await dashboard(new Request("http://localhost/api/dashboard",{headers:{cookie}}));
    expect((await response.json()).claims).toEqual([{ownerSub:"vol-1"}]);
  });
  it("rejects a missing session", async () => {
    expect((await createClaim(new Request("http://localhost/api/claims",{method:"POST"}))).status).toBe(401);
  });
});
