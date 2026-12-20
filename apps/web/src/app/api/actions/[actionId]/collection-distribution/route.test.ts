import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ access: vi.fn(), read: vi.fn(), write: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/actions/participation/collection-distribution-access", () => ({ requireCollectionDistributionAccess: mocks.access }));
vi.mock("@/lib/actions/participation/collection-distribution.server", () => ({
  CollectionDistributionError: class CollectionDistributionError extends Error { status = 403; },
  readCollectionDistribution: mocks.read, setCollectionDistribution: mocks.write,
}));
vi.mock("@/lib/gamification/progression/interstructure-cooperation", () => ({ assessInterstructureCooperation: () => null }));
vi.mock("@/lib/http/auth-responses", () => ({ unauthorizedJsonResponse: () => new Response(null, { status: 401 }) }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));

import { GET, PUT } from "./route";

const actionId = "00000000-0000-4000-8000-000000000001";
const participantId = "00000000-0000-4000-8000-000000000002";
const context = { params: Promise.resolve({ actionId }) };
const request = (query = "") => new Request(`https://example.test/api/actions/${actionId}/collection-distribution${query}`);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ ok: true, userId: "member" });
});

describe("collection distribution API boundary", () => {
  it("rejects unauthenticated and malformed requests before reading data", async () => {
    expect((await GET(request("?participantId=invalid"), context)).status).toBe(400);
    mocks.access.mockResolvedValue({ ok: false });
    expect((await GET(request(), context)).status).toBe(401);
    expect((await PUT(request(), context)).status).toBe(401);
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("returns only the authenticated participant's estimated breakdown and prevents caching", async () => {
    const own = { id: participantId, user_id: "member", participation_status: "confirmed", decision: "personal", organizationId: null, revision: 2 };
    const other = { ...own, id: actionId, user_id: "other" };
    mocks.read.mockResolvedValue({ revision: "a".repeat(32), source: { participants: [other, own] }, options: [],
      projection: { wasteKg: { historical: new Map([[participantId, 3], [actionId, 7]]), provenance: new Map([[participantId, "measured"]]) },
        butts: { historical: new Map(), provenance: new Map() } },
      massDistribution: { ["personal:" + participantId]: { "material:plastic": 3_000_000 }, ["personal:" + actionId]: { "material:glass": 7_000_000 } },
      historicalMassDistribution: null });
    const response = await GET(request(), context);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = await response.json();
    expect(body).toMatchObject({ wasteKg: 3, massBreakdown: { "material:plastic": 3_000_000 }, massQualification: "proportional_estimate" });
    expect(JSON.stringify(body)).not.toContain("material:glass");
    expect(mocks.read).toHaveBeenCalledWith(actionId, "member");
  });

  it("refuses an unauthorized audit without fetching the distribution", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "42501" } });
    expect((await GET(request(`?participantId=${participantId}`), context)).status).toBe(403);
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("read_collection_part_audit", { p_action: actionId, p_actor: "member", p_participant: participantId });
  });

  it("rejects a client-supplied actor in a decision", async () => {
    const body = { requestId: actionId, sourceRevision: "a".repeat(32), expectedRevision: 0,
      decision: "personal", organizationId: null, reason: null, actor: "other" };
    const response = await PUT(new Request(request(), { method: "PUT", body: JSON.stringify(body) }), context);
    expect(response.status).toBe(400);
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("returns authorized audit revisions without exposing the full distribution", async () => {
    mocks.rpc.mockResolvedValue({ data: [{ revision: 1 }, { revision: 3 }], error: null });
    mocks.read.mockResolvedValue({ revision: "a".repeat(32) });
    const response = await GET(request(`?participantId=${participantId}`), context);
    expect(await response.json()).toEqual({ sourceRevision: "a".repeat(32), expectedRevision: 3, audit: [{ revision: 1 }, { revision: 3 }] });
  });

  it("fails closed when participation is unconfirmed or the read fails", async () => {
    mocks.read.mockResolvedValueOnce({ source: { participants: [{ user_id: "member", participation_status: "pending" }] } })
      .mockRejectedValueOnce(new Error("unavailable"));
    expect((await GET(request(), context)).status).toBe(404);
    expect((await GET(request(), context)).status).toBe(503);
  });

  it("writes a valid decision using the authenticated actor", async () => {
    const command = { requestId: actionId, sourceRevision: "a".repeat(32), expectedRevision: 0,
      decision: "personal", organizationId: null, reason: null };
    mocks.write.mockResolvedValue({ revision: 1 });
    const response = await PUT(new Request(request(), { method: "PUT", body: JSON.stringify(command) }), context);
    expect(await response.json()).toEqual({ revision: 1 });
    expect(mocks.write).toHaveBeenCalledWith({ ...command, actionId, actor: "member" });
  });
});
