import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), admin: vi.fn(), rate: vi.fn(), sync: vi.fn(), adopt: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth, requireAdminAccess: mocks.admin }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/environmental-impact-estimator/environmental-goals.server", async () => {
  const { z } = await import("zod");
  return {
    GoalError: class extends Error { constructor(public readonly status: number) { super("Environmental goal unavailable"); } },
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
  it("rejects client supplied ownership fields", async () => {
    const response = await POST(new Request("https://example.test/api/environmental-goals", { method: "POST",
      body: JSON.stringify({ operation: "publication", goalId: "00000000-0000-4000-8000-000000000001", version: 1, actor: "other" }) }));
    expect(response.status).toBe(400);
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
});
