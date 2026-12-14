import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), client: vi.fn(), from: vi.fn(), select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/supabase/clerk-rls", () => ({ requireSupabaseClerkRlsClient: mocks.client }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }));
import { GET, PUT } from "./route";

describe("private personal AI budgets API", () => {
  beforeEach(() => {
    vi.clearAllMocks(); mocks.auth.mockResolvedValue({ ok: true, userId: "owner-a" });
    mocks.limit.mockResolvedValue({ data: [], error: null });
    mocks.order.mockReturnValue({ limit: mocks.limit }); mocks.eq.mockReturnValue({ order: mocks.order });
    mocks.select.mockReturnValue({ eq: mocks.eq }); mocks.from.mockReturnValue({ select: mocks.select });
    mocks.client.mockResolvedValue({ from: mocks.from });
    mocks.rpc.mockResolvedValue({ data: [{ id: "budget-a", owner_clerk_id: "owner-a", revision: 1 }], error: null });
  });

  it("scopes reads to the authenticated owner and disables caching", async () => {
    const response = await GET();
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.eq).toHaveBeenCalledWith("owner_clerk_id", "owner-a");
  });

  it("normalizes Postgres numeric strings before returning budget values", async () => {
    mocks.limit.mockResolvedValueOnce({ data: [{ id: "budget-a", owner_clerk_id: "owner-a", month_utc: "2026-03-01", metric: "COST", target: "12.50", alert_percent: "80.00" }], error: null });
    const response = await GET();
    const item = (await response.json()).items[0];
    expect(item.target).toBe(12.5);
    expect(item.alert_percent).toBe(80);
    expect(item).not.toHaveProperty("owner_clerk_id");
  });

  it("preserves a null target when the CAS row is a deletion tombstone", async () => {
    mocks.limit.mockResolvedValueOnce({ data: [{ id: "budget-a", owner_clerk_id: "owner-a", month_utc: "2026-03-01", metric: "TOKENS", target: null, alert_percent: "80.00", revision: 4 }], error: null });
    const response = await GET();
    expect((await response.json()).items[0]).toMatchObject({ target: null, revision: 4 });
  });

  it("keeps token and currency budgets independent and uses CAS revisions", async () => {
    const response = await PUT(new Request("https://example.test/api/personal-ai/budgets", { method: "PUT", body: JSON.stringify({
      monthUtc: "2026-03", metric: "COST", currency: "EUR", target: 0, alertEnabled: true, alertPercent: 80, expectedRevision: 0,
    }) }));
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("save_personal_ai_budget_for_owner", expect.objectContaining({
      p_owner_clerk_id: "owner-a", p_month_utc: "2026-03-01", p_metric: "COST", p_currency: "EUR", p_target: 0, p_expected_revision: 0,
    }));
  });

  it("rejects currency on token budgets and returns a conflict for stale revisions", async () => {
    const invalid = await PUT(new Request("https://example.test/api/personal-ai/budgets", { method: "PUT", body: JSON.stringify({
      monthUtc: "2026-03", metric: "TOKENS", currency: "EUR", target: 100, alertEnabled: false, alertPercent: 80, expectedRevision: 0,
    }) }));
    expect(invalid.status).toBe(400);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "PT409" } });
    const conflict = await PUT(new Request("https://example.test/api/personal-ai/budgets", { method: "PUT", body: JSON.stringify({
      monthUtc: "2026-03", metric: "TOKENS", currency: null, target: 100, alertEnabled: false, alertPercent: 80, expectedRevision: 4,
    }) }));
    expect(conflict.status).toBe(409);
  });

  it("does not map a PostgreSQL serialization failure to a business conflict", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "40001" } });
    const response = await PUT(new Request("https://example.test/api/personal-ai/budgets", { method: "PUT", body: JSON.stringify({
      monthUtc: "2026-03", metric: "TOKENS", currency: null, target: 100, alertEnabled: false, alertPercent: 80, expectedRevision: 4,
    }) }));
    expect(response.status).toBe(503);
    error.mockRestore();
  });

  it("removes a budget only with its current revision", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ id: "budget-a", owner_clerk_id: "owner-a", month_utc: "2026-03-01", metric: "TOKENS", target: null, alert_percent: 80, revision: 4 }], error: null });
    const response = await PUT(new Request("https://example.test/api/personal-ai/budgets", { method: "PUT", body: JSON.stringify({
      monthUtc: "2026-03", metric: "TOKENS", currency: null, target: null, alertEnabled: false, alertPercent: 80, expectedRevision: 3,
    }) }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ removed: true, item: { id: "budget-a", month_utc: "2026-03-01", metric: "TOKENS", target: null, alert_percent: 80, revision: 4 } });
    expect(mocks.rpc).toHaveBeenCalledWith("save_personal_ai_budget_for_owner", expect.objectContaining({ p_target: null, p_expected_revision: 3 }));
  });
});
