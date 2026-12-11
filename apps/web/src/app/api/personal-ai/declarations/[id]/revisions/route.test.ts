import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), client: vi.fn(), from: vi.fn(), select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), rpc: vi.fn(), parse: vi.fn(), calculate: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/supabase/clerk-rls", () => ({ requireSupabaseClerkRlsClient: mocks.client }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/environmental-impact-estimator/personal-ai-declaration-http", () => ({ parsePersonalAiDeclaration: mocks.parse, calculatePersonalAiDeclaration: mocks.calculate }));
import { POST } from "./route";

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
    const response = await POST(new Request("https://example.test/revisions", { method: "POST", body: JSON.stringify({ idempotencyKey: "10000000-0000-4000-8000-000000000001" }) }), { params: Promise.resolve({ id: "declaration-1" }) });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ item: { id: "revision-1" } });
    expect(JSON.stringify(body)).not.toContain("owner_clerk_id");
    expect(mocks.rpc).toHaveBeenCalledWith("append_personal_ai_scientific_revision_for_owner", expect.objectContaining({
      p_owner_clerk_id: "owner-a", p_declaration_id: "declaration-1", p_expected_snapshot: { trace: "old" },
      p_methodology_version: "method-v2", p_factor_version: "factor-v2", p_revised_snapshot: { trace: "new" },
    }));
  });

  it("prevents recalculation of imported third-party snapshots", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: { declaration: {}, snapshot: {}, source_identity_hash: "a".repeat(64), quick_scenario: null }, error: null });
    const response = await POST(new Request("https://example.test/revisions", { method: "POST", body: JSON.stringify({ idempotencyKey: "10000000-0000-4000-8000-000000000001" }) }), { params: Promise.resolve({ id: "declaration-1" }) });
    expect(response.status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
