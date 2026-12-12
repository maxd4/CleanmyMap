import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), client: vi.fn(), from: vi.fn(), select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), rpc: vi.fn(), parse: vi.fn(), calculate: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/supabase/clerk-rls", () => ({ requireSupabaseClerkRlsClient: mocks.client }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/environmental-impact-estimator/personal-ai-declaration-http", () => ({ parsePersonalAiNormalizedDeclaration: mocks.parse, calculatePersonalAiDeclaration: mocks.calculate }));
import { POST } from "./route";
const declarationId = "10000000-0000-4000-8000-000000000001";

describe("append-only private scientific revisions", () => {
  beforeEach(() => {
    vi.clearAllMocks(); mocks.auth.mockResolvedValue({ ok: true, userId: "owner-a" });
    mocks.maybeSingle.mockResolvedValue({ data: { declaration: { provider: "MANUAL" }, snapshot: { trace: "old" }, source_identity_hash: null, quick_scenario: null }, error: null });
    mocks.eq.mockReturnValue({ eq: mocks.eq, maybeSingle: mocks.maybeSingle });
    mocks.select.mockReturnValue({ eq: mocks.eq }); mocks.from.mockReturnValue({ select: mocks.select });
    mocks.client.mockResolvedValue({ from: mocks.from });
    mocks.parse.mockReturnValue({ provider: "MANUAL" });
    mocks.calculate.mockReturnValue({ methodologyVersion: "method-v2", factorVersion: "factor-v2", snapshot: { trace: "new" } });
    mocks.rpc.mockResolvedValue({ data: [{ id: "revision-1", owner_clerk_id: "owner-a" }], error: null });
  });

  it("recalculates server-side and appends against the exact prior snapshot", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: { declaration: { provider: "MANUAL" }, snapshot: { trace: "old" }, source_identity_hash: null, quick_scenario: null }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const response = await POST(new Request("https://example.test/revisions", { method: "POST", body: JSON.stringify({ idempotencyKey: "20000000-0000-4000-8000-000000000001" }) }), { params: Promise.resolve({ id: declarationId }) });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ item: { id: "revision-1" } });
    expect(JSON.stringify(body)).not.toContain("owner_clerk_id");
    expect(mocks.parse).toHaveBeenCalledWith({ provider: "MANUAL" });
    expect(mocks.rpc).toHaveBeenCalledWith("append_personal_ai_scientific_revision_for_owner", expect.objectContaining({
      p_owner_clerk_id: "owner-a", p_declaration_id: declarationId, p_expected_snapshot: { trace: "old" },
      p_methodology_version: "method-v2", p_factor_version: "factor-v2", p_revised_snapshot: { trace: "new" },
    }));
  });

  it("prevents recalculation of imported third-party snapshots", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: { declaration: {}, snapshot: {}, source_identity_hash: "a".repeat(64), quick_scenario: null }, error: null });
    const response = await POST(new Request("https://example.test/revisions", { method: "POST", body: JSON.stringify({ idempotencyKey: "20000000-0000-4000-8000-000000000001" }) }), { params: Promise.resolve({ id: declarationId }) });
    expect(response.status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("returns the persisted revision on an idempotent retry without recalculating it", async () => {
    const revision = { id: "revision-1", owner_clerk_id: "owner-a", revised_snapshot: { trace: "stable" } };
    mocks.maybeSingle.mockResolvedValueOnce({ data: { declaration: { provider: "MANUAL" }, snapshot: { trace: "old" }, source_identity_hash: null, quick_scenario: null }, error: null })
      .mockResolvedValueOnce({ data: revision, error: null });
    const response = await POST(new Request("https://example.test/revisions", { method: "POST", body: JSON.stringify({ idempotencyKey: "20000000-0000-4000-8000-000000000001" }) }), { params: Promise.resolve({ id: declarationId }) });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ item: { id: "revision-1", revised_snapshot: { trace: "stable" } } });
    expect(mocks.calculate).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects malformed declaration UUIDs before privileged access", async () => {
    const response = await POST(new Request("https://example.test/revisions", { method: "POST", body: JSON.stringify({ idempotencyKey: "20000000-0000-4000-8000-000000000001" }) }), { params: Promise.resolve({ id: "not-an-uuid" }) });
    expect(response.status).toBe(400);
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
