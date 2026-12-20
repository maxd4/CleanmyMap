import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ access: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.access }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }));
import { DELETE, GET, PATCH, POST } from "./route";
import { calculatePersonalAiDeclaration, parsePersonalAiDeclaration } from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { personalAiSnapshotIdentity } from "@/lib/environmental-impact-estimator/personal-ai-snapshot-identity";

const org = "00000000-0000-4000-8000-000000000001";
const id = "00000000-0000-4000-8000-000000000002";
const declaration = {
  provider: "MANUAL", source: "MANUAL", sourceVersion: null, provenance: "USER_DECLARED", granularity: "UNKNOWN",
  periodStartUtc: "2026-01-01T00:00:00.000Z", periodEndUtc: "2026-02-01T00:00:00.000Z",
  modelRaw: null, modelCanonical: null, operator: null, execution: "CLOUD", inferenceRegion: null, access: "API", requestCount: null,
  tokens: { inputTotal: null, inputUncached: null, cacheRead: null, cacheWrite: null, outputVisible: null, outputReasoning: null, outputTotal: null, reasoningRelation: "UNKNOWN" },
  modality: { images: null, audioMinutes: null, videoSeconds: null },
  energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null },
};
async function body() {
  const snapshot = calculatePersonalAiDeclaration(parsePersonalAiDeclaration(declaration)).snapshot;
  return { requestId: id, declaration, snapshotIdentity: await personalAiSnapshotIdentity(snapshot), personal: false, organizations: [org] };
}
function request(value: unknown) {
  return new Request("http://localhost/api/personal-ai/scoped", { method: "POST", body: JSON.stringify(value) });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ ok: true, userId: "owner" });
  mocks.rpc.mockResolvedValue({ data: id, error: null });
});

describe("scoped personal AI reports", () => {
  it("denies anonymous writes before reading or writing a report", async () => {
    mocks.access.mockResolvedValue({ ok: false });
    expect((await POST(request(await body()))).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("rejects a changed scientific snapshot and duplicate organizations", async () => {
    const input = await body();
    expect((await POST(request({ ...input, snapshotIdentity: "0".repeat(64) }))).status).toBe(409);
    expect((await POST(request({ ...input, organizations: [org, org] }))).status).toBe(400);
    expect((await POST(request({ ...input, personal: true }))).status).toBe(400);
    expect((await POST(request({ ...input, organizations: [] }))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("saves a personal report without an organization destination", async () => {
    const input = { ...await body(), personal: true, organizations: [] };
    expect((await POST(request(input))).status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith("save_personal_ai_scoped", expect.objectContaining({
      p_actor: "owner", p_personal: true, p_organizations: [],
    }));
  });
  it("passes the verified owner and a single canonical snapshot to the atomic RPC", async () => {
    const input = await body();
    expect((await POST(request(input))).status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith("save_personal_ai_scoped", expect.objectContaining({
      p_actor: "owner", p_request_id: id, p_personal: false, p_organizations: [org],
      p_snapshot: expect.objectContaining({ version: expect.any(String) }),
    }));
  });
  it("preserves the displayed scenario and qualifications when a period is supplied on save", async () => {
    const draft = { ...declaration, periodStartUtc: null, periodEndUtc: null,
      tokens: { ...declaration.tokens, aggregateTotal: 1000 },
      scenarioSelection: { version: "personal-ai-scenario-selection-v1", usageProfileId: "U2",
        usageProfileQualification: "ASSUMPTION", pue: 1.15, pueQualification: "ASSUMPTION",
        nativeReasoningLevel: null, nativeReasoningQualification: null } };
    const displayed = calculatePersonalAiDeclaration(parsePersonalAiDeclaration(draft)).snapshot;
    const input = { ...await body(), declaration: { ...draft, periodStartUtc: declaration.periodStartUtc,
      periodEndUtc: declaration.periodEndUtc }, snapshotIdentity: await personalAiSnapshotIdentity(displayed) };
    expect((await POST(request(input))).status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith("save_personal_ai_scoped", expect.objectContaining({
      p_snapshot: expect.objectContaining({ version: displayed.version, physicalTotals: displayed.physicalTotals }),
    }));
  });
  it("reports revoked organization permissions and conflicting replays", async () => {
    const input = await body();
    mocks.rpc.mockResolvedValueOnce({ error: { code: "42501" } }).mockResolvedValueOnce({ error: { code: "23505" } });
    expect((await POST(request(input))).status).toBe(403);
    expect((await POST(request(input))).status).toBe(409);
  });
  it("requires ownership for revocation and lists only the authenticated owner's shares", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "42501" } });
    const result = await DELETE(new Request("http://localhost/api/personal-ai/scoped", {
      method: "DELETE", body: JSON.stringify({ declarationId: id, organizationId: org }),
    }));
    expect(result.status).toBe(403);
    expect(mocks.rpc).toHaveBeenCalledWith("revoke_personal_ai_share", { p_actor: "owner", p_declaration: id, p_org: org });
    await GET(new Request("http://localhost/api/personal-ai/scoped?mine=1"));
    expect(mocks.rpc).toHaveBeenCalledWith("list_personal_ai_shares", { p_actor: "owner" });
  });
  it("lists authorized destinations and rechecks authorization when reading an organization", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ id: org, name: "A", kind: "association" }], error: null });
    const result = await GET(new Request("http://localhost/api/personal-ai/scoped"));
    expect(await result.json()).toEqual({ organizations: [{ id: org, name: "A", kind: "association" }] });
    expect(mocks.rpc).toHaveBeenCalledWith("list_personal_ai_destinations", { p_actor: "owner" });
    mocks.rpc.mockResolvedValue({ error: { code: "42501" } });
    expect((await GET(new Request("http://localhost/api/personal-ai/scoped?organization=" + org))).status).toBe(403);
  });

  it("returns only the checked organization aggregate and rejects unauthorized reads", async () => {
    const footprint = { status: "DERIVED", carbonKg: 100, waterLiters: null };
    mocks.rpc.mockResolvedValueOnce({ data: footprint, error: null });
    const response = await GET(new Request("http://localhost/api/personal-ai/scoped?organization=" + org));
    expect(await response.json()).toEqual({ footprint });
    expect(mocks.rpc).toHaveBeenLastCalledWith("read_organization_ai_footprint", { p_actor: "owner", p_org: org });
  });

  it("passes the expected beneficiary to the owner-scoped reassignment RPC", async () => {
    const request = () => new Request("http://localhost/api/personal-ai/scoped", { method: "PATCH",
      body: JSON.stringify({ declarationId: id, expectedOrganizationId: org, organizationId: null, reason: "Correction" }) });
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    expect(await (await PATCH(request())).json()).toEqual({ changed: true });
    expect(mocks.rpc).toHaveBeenLastCalledWith("reassign_personal_ai_beneficiary", {
      p_actor: "owner", p_declaration: id, p_expected: org, p_org: null, p_reason: "Correction",
    });
    mocks.rpc.mockResolvedValueOnce({ error: { code: "PT409" } });
    expect((await PATCH(request())).status).toBe(409);
  });

  it("rejects malformed or unauthenticated reads and never exposes database errors", async () => {
    expect((await GET(new Request("http://localhost/api/personal-ai/scoped?organization=bad"))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({ error: { code: "XX000", message: "private details" } });
    for (const query of ["", "?mine=1", "?organization=" + org]) {
      const response = await GET(new Request("http://localhost/api/personal-ai/scoped" + query));
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain("private details");
    }
    mocks.access.mockResolvedValue({ ok: false });
    expect((await GET(new Request("http://localhost/api/personal-ai/scoped"))).status).toBe(401);
  });

  it("validates reassignment and revocation before invoking the owner RPC", async () => {
    const invalid = (method: string) => new Request("http://localhost/api/personal-ai/scoped", {
      method, body: JSON.stringify({ declarationId: id, reason: "" }),
    });
    expect((await PATCH(invalid("PATCH"))).status).toBe(400);
    expect((await DELETE(invalid("DELETE"))).status).toBe(400);
    mocks.access.mockResolvedValue({ ok: false });
    expect((await PATCH(invalid("PATCH"))).status).toBe(401);
    expect((await DELETE(invalid("DELETE"))).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
