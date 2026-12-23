import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ auth: vi.fn(), admin: vi.fn(), rate: vi.fn(), sync: vi.fn(), adopt: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth, requireAdminAccess: mocks.admin }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/environmental-impact-estimator/environmental-goals.server", async () => {
  const actual = await vi.importActual<typeof import("@/lib/environmental-impact-estimator/environmental-goals.server")>(
    "@/lib/environmental-impact-estimator/environmental-goals.server");
  const { z } = await import("zod");
  return {
    goalDatabaseFailure: actual.goalDatabaseFailure,
    GoalError: actual.GoalError,
    syncGoalBalance: mocks.sync, adoptGoal: mocks.adopt,
    goalScope: z.discriminatedUnion("kind", [z.object({ kind: z.literal("personal") }).strict(),
      z.object({ kind: z.literal("organization"), id: z.string().uuid() }).strict()]),
    goalSource: z.object({ kind: z.enum(["declaration","report"]), id: z.string().uuid(), version: z.number().int().positive().nullable() }).strict(),
    goalCommand: z.object({ operation: z.enum(["allocate","revoke"]) }).passthrough(),
  };
});
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
import { GET, POST } from "./route";
beforeEach(() => { vi.resetAllMocks(); mocks.auth.mockResolvedValue({ ok: true, userId: "owner" }); mocks.rate.mockResolvedValue(null); });
describe("environmental goal boundary", () => {
  it("authenticates and validates contribution writes and private reads", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const command = { operation: "create", scope: { kind: "personal" }, requestId: id, reason: "Donation",
      snapshot: { kind: "funding", status: "declared", date: "2026-12-15", scope: "operational",
        project: "goodplanet", offerId: "goodplanet", currency: "EUR", committedMinor: 5000, paidMinor: 5000 } };
    const post = () => POST(new Request("https://example.test/api/environmental-goals", {
      method: "POST", body: JSON.stringify({ operation: "contribution", command }),
    }));
    mocks.rpc.mockResolvedValueOnce({ data: id, error: null });
    const saved = await post();
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ id });
    expect(saved.headers.get("cache-control")).toContain("no-store");
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    const denied = await GET(new Request("https://example.test/api/environmental-goals?view=contributions&organizationId=" + id));
    expect(denied.status).toBe(403);
    expect((await GET(new Request("https://example.test/api/environmental-goals?view=contribution-history&id=invalid"))).status).toBe(400);
    mocks.auth.mockResolvedValue({ ok: false });
    expect((await post()).status).toBe(401);
  });
  it("returns the committed balance on POST and GET when optional mass references fail", async () => {
    const actual = await vi.importActual<typeof import("@/lib/environmental-impact-estimator/environmental-goals.server")>(
      "@/lib/environmental-impact-estimator/environmental-goals.server");
    mocks.sync.mockImplementation(actual.syncGoalBalance);
    const id = "00000000-0000-4000-8000-000000000001";
    const allocation = { id, metric: "wasteKg", quantity: 0 };
    const positive = { ...allocation, quantity: 1_000_000 };
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name.startsWith("list_")) return { data: [], error: null };
      if (name === "sync_environmental_goal_balance") return { data: { goals: [{ targets: {}, allocations: [positive, { ...allocation, id: "00000000-0000-4000-8000-000000000002" }] }] }, error: null };
      return { data: null, error: { code: "42501" } };
    });
    const command = { operation: "allocate", goalId: id, metric: "wasteKg", quantity: "all", requestId: id, reason: "Reviewed" };
    const post = await POST(new Request("https://example.test/api/environmental-goals", { method: "POST",
      body: JSON.stringify({ operation: "mobilize", scope: { kind: "personal" }, command }) }));
    const get = await GET(new Request("https://example.test/api/environmental-goals"));
    for (const response of [post, get]) {
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(await response.json()).toMatchObject({ availableMasses: null, goals: [{ allocations: [
        { ...positive, massBreakdown: null, science: null }, { ...allocation, id: "00000000-0000-4000-8000-000000000002", massBreakdown: null, science: null },
      ] }] });
    }
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "sync_environmental_goal_balance")).toHaveLength(2);
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "sync_environmental_goal_balance")[0][1].command.requestId).toBe(id);
  });

  it("keeps primary authorization and revision failures as HTTP errors", async () => {
    const actual = await vi.importActual<typeof import("@/lib/environmental-impact-estimator/environmental-goals.server")>(
      "@/lib/environmental-impact-estimator/environmental-goals.server");
    mocks.sync.mockImplementation(actual.syncGoalBalance);
    const id = "00000000-0000-4000-8000-000000000001";
    for (const [code, status] of [["42501", 403], ["PT409", 409]] as const) {
      mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
        ? { data: [], error: null } : { data: null, error: { code } });
      const response = await POST(new Request("https://example.test/api/environmental-goals", { method: "POST", body: JSON.stringify({
        operation: "mobilize", scope: { kind: "personal" }, command: { operation: "revoke", goalId: id,
          metric: "butts", quantity: 1, requestId: id, reason: "Correction" },
      }) }));
      expect(response.status).toBe(status);
    }
  });

  it("rejects anonymous access before reading or writing", async () => {
    mocks.auth.mockResolvedValue({ ok: false });
    expect((await GET(new Request("https://example.test/api/environmental-goals"))).status).toBe(401);
    expect((await POST(new Request("https://example.test/api/environmental-goals", { method: "POST" }))).status).toBe(401);
    expect(mocks.sync).not.toHaveBeenCalled();
  });
  it("uses the verified actor and rejects an invalid organization", async () => {
    mocks.sync.mockResolvedValue({ goals: [], sources: [], legacy: [] });
    expect((await GET(new Request("https://example.test/api/environmental-goals"))).headers.get("cache-control")).toContain("no-store");
    expect(mocks.sync).toHaveBeenCalledWith({ kind: "personal" }, "owner");
    expect((await GET(new Request("https://example.test/api/environmental-goals?organizationId=invalid"))).status).toBe(400);
  });
  it("returns reconciled source states without caching and fails closed on a refresh error", async () => {
    const snapshot = { goals: [], legacy: [], sources: [
      { metric: "wasteKg", quantity: 0, state: "ineligible" },
      { metric: "butts", quantity: null, state: "active" },
    ] };
    mocks.sync.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error("unavailable"));
    const request = () => new Request("https://example.test/api/environmental-goals");
    const response = await GET(request());
    expect(await response.json()).toEqual(snapshot);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect((await GET(request())).status).toBe(503);
  });
  it("rejects client supplied ownership fields", async () => {
    const response = await POST(new Request("https://example.test/api/environmental-goals", { method: "POST",
      body: JSON.stringify({ operation: "publication", goalId: "00000000-0000-4000-8000-000000000001", version: 1, actor: "other" }) }));
    expect(response.status).toBe(400);
  });
  it("uses the authenticated actor for mobilization and publication", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const post = (body: unknown) => POST(new Request("https://example.test/api/environmental-goals", {
      method: "POST", body: JSON.stringify(body),
    }));
    const command = { operation: "allocate", goalId: id, metric: "butts", quantity: "all", requestId: id, reason: "Reviewed" };
    mocks.sync.mockResolvedValueOnce({ goals: [] });
    expect((await post({ operation: "mobilize", scope: { kind: "personal" }, command })).status).toBe(200);
    expect(mocks.sync).toHaveBeenCalledWith({ kind: "personal" }, "owner", command);
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { code: "22023" } });
    expect((await post({ operation: "publication", goalId: id, version: null })).status).toBe(200);
    expect(mocks.rpc).toHaveBeenLastCalledWith("set_environmental_goal_publication", { p_actor: "owner", p_goal: id, p_version: null });
    expect((await post({ operation: "publication", goalId: id, version: 1 })).status).toBe(400);
  });

  it("enforces rate limits before accessing the balance", async () => {
    mocks.rate.mockResolvedValueOnce(new Response(null, { status: 429 }));
    const response = await GET(new Request("https://example.test/api/environmental-goals"));
    expect(response.status).toBe(429);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("restricts audit reads and administrative corrections to the verified administrator", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    mocks.admin.mockResolvedValue({ ok: true, userId: "admin" });
    const audit = () => GET(new Request("https://example.test/api/environmental-goals?adminGoalId=" + id));
    expect((await GET(new Request("https://example.test/api/environmental-goals?adminGoalId=invalid"))).status).toBe(400);
    mocks.rpc.mockResolvedValueOnce({ data: { events: [] }, error: null })
      .mockResolvedValueOnce({ error: { code: "42501" } });
    expect(await (await audit()).json()).toEqual({ events: [] });
    expect(mocks.rpc).toHaveBeenLastCalledWith("admin_environmental_goal_audit", { p_actor: "admin", p_goal: id });
    expect((await audit()).status).toBe(403);
    const post = () => POST(new Request("https://example.test/api/environmental-goals", { method: "POST",
      body: JSON.stringify({ operation: "admin_revoke", goalId: id, allocationId: id, quantity: 1, requestId: id, reason: "Correction" }) }));
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { code: "22023" } });
    expect((await post()).status).toBe(200);
    expect(mocks.rpc).toHaveBeenLastCalledWith("admin_revoke_environmental_allocation", expect.objectContaining({ p_actor: "admin", p_quantity: 1 }));
    expect((await post()).status).toBe(400);
  });
  it("requires administrative access to inspect or correct another goal", async () => {
    mocks.admin.mockResolvedValue({ ok: false, status: 403 });
    const id = "00000000-0000-4000-8000-000000000001";
    expect((await GET(new Request("https://example.test/api/environmental-goals?adminGoalId=" + id))).status).toBe(403);
    expect((await POST(new Request("https://example.test/api/environmental-goals", { method: "POST",
      body: JSON.stringify({ operation: "admin_revoke", goalId: id, allocationId: id, quantity: 1, requestId: id, reason: "Correction" }),
    }))).status).toBe(403);
  });

  it("maps resolve_legacy authorization and already-resolved conflicts to 403 and 409", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const orgId = "00000000-0000-4000-8000-000000000002";
    const req = () => new Request("https://example.test/api/environmental-goals", {
      method: "POST",
      body: JSON.stringify({ operation: "resolve_legacy", declarationId: id, organizationId: orgId, reason: "Arbitrage" }),
    });

    mocks.rpc.mockResolvedValueOnce({ error: { code: "42501" } });
    expect((await POST(req())).status).toBe(403);

    mocks.rpc.mockResolvedValueOnce({ error: { code: "PT409" } });
    expect((await POST(req())).status).toBe(409);

    mocks.rpc.mockResolvedValueOnce({ error: null });
    expect((await POST(req())).status).toBe(200);
  });

  it.each([
    [{ code: "42501" }, 403], [{ code: "22023" }, 400],
    [{ code: "PT409" }, 409], [{ code: "23505", message: "request_reused" }, 409],
    [{ code: "23505", message: "unexpected_unique_violation" }, 503],
    [{ code: "XX000" }, 503], [{ code: "40001" }, 503], [{}, 503],
  ])("maps SQL failure %j to HTTP %i for each write boundary", async (error, status) => {
    const id = "00000000-0000-4000-8000-000000000001";
    mocks.admin.mockResolvedValue({ ok: true, userId: "admin" });
    mocks.rpc.mockResolvedValue({ error });
    for (const body of [
      { operation: "publication", goalId: id, version: null },
      { operation: "resolve_legacy", declarationId: id, organizationId: null, reason: "Review" },
      { operation: "admin_revoke", goalId: id, allocationId: id, quantity: 1, requestId: id, reason: "Review" },
    ]) {
      const response = await POST(new Request("https://example.test/api/environmental-goals", {
        method: "POST", body: JSON.stringify(body),
      }));
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
  });
});
