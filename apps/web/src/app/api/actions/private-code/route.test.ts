import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPrivateAccessCode } from "@/lib/actions/private-access-code";

const mocks = vi.hoisted(() => ({ access: vi.fn(), loadAction: vi.fn(), from: vi.fn(), rpc: vi.fn(), verifyLimit: vi.fn() }));
vi.mock("@/lib/auth/action-request-access", () => ({ requireActionRequestAccess: mocks.access }));
vi.mock("@/lib/actions/store", () => ({ loadActionById: mocks.loadAction }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock("@/lib/rate-limit/server", () => ({ verifyRateLimit: mocks.verifyLimit, createServerRateLimitResponse: (allowed: boolean) => allowed ? null : new Response("limited", { status: 429 }) }));

const action = {
  id: "00000000-0000-4000-8000-000000000001", access_mode: "invite_link", action_phase: "pre_action", status: "pending",
  moderation_visibility: "visible", published_at: null, action_date: "2027-01-20", event_start_time: "09:00",
  location_label: "Lieu privé", organizer_name: "Association", preparation_data: { actionTitle: "Nettoyage privé", pointDeRendezVous: "Entrée nord", safetyInstructions: "private secret" },
};
let link: Record<string, unknown> | null;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  mocks.access.mockResolvedValue({ ok: true, userId: "user-second-account" });
  mocks.loadAction.mockResolvedValue(action);
  mocks.verifyLimit.mockResolvedValue({ allowed: true });
  mocks.rpc.mockResolvedValue({ data: [{ registration_id: "reg-1", registration_status: "confirmed" }], error: null });
  link = { action_id: action.id, access_code_expires_at: "2027-02-01T00:00:00.000Z", access_code_revoked_at: null };
  const chain = { select: vi.fn(() => chain), eq: vi.fn(() => chain), maybeSingle: vi.fn(async () => ({ data: link, error: null })) };
  mocks.from.mockReturnValue(chain);
});

function request(body: unknown) {
  return new Request("https://cleanmymap.example/api/actions/private-code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

describe("private access code route", () => {
  it("fails closed once the strict lookup limit is exhausted", async () => {
    mocks.verifyLimit.mockResolvedValue({ allowed: false, retryAfter: 300 });
    const { POST } = await import("./route");
    expect((await POST(request({ code: "ABCD2345" }))).status).toBe(429);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("returns only the minimal action projection for a valid code", async () => {
    const { POST } = await import("./route");
    const response = await POST(request({ code: "ABCD2345" }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.action).toMatchObject({ id: action.id, title: "Nettoyage privé" });
    expect(JSON.stringify(body)).not.toContain("private secret");
  });

  it.each([
    ["invalid", null],
    ["expired", { action_id: action.id, access_code_expires_at: "2026-01-01T00:00:00.000Z", access_code_revoked_at: null }],
    ["revoked", { action_id: action.id, access_code_expires_at: "2027-02-01T00:00:00.000Z", access_code_revoked_at: "2026-11-01T00:00:00.000Z" }],
  ])("rejects %s codes", async (_label, row) => {
    link = row;
    const { POST } = await import("./route");
    const response = await POST(request({ code: "ABCD2345" }));
    expect(response.status).toBe(404);
  });

  it("confirms a second authenticated account through the existing idempotent registration RPC", async () => {
    const { POST } = await import("./route");
    const response = await POST(request({ code: "ABCD2345", actionId: action.id, intent: "register" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ registrationStatus: "confirmed" });
    expect(mocks.rpc).toHaveBeenCalledWith("request_private_action_registration", {
      p_action_id: action.id, p_user_id: "user-second-account", p_token_hash: hashPrivateAccessCode("ABCD2345"),
    });
  });

  it("requires authentication before the registration intent", async () => {
    mocks.access.mockResolvedValue({ ok: false });
    const { POST } = await import("./route");
    expect((await POST(request({ code: "ABCD2345", actionId: action.id, intent: "register" }))).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
