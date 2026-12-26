import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ access: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.access }));
vi.mock("@/lib/http/auth-responses", () => ({ unauthorizedJsonResponse: () => new Response(null, { status: 401 }) }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));

import { GET, PUT } from "./route";

const actionId = "00000000-0000-4000-8000-000000000001";
const context = { params: Promise.resolve({ actionId }) };
const request = (method: string, body?: unknown) => new Request("https://example.test/api/actions", {
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ ok: true, userId: "member" });
  mocks.rpc.mockResolvedValue({ data: { key: null, revision: 3 }, error: null });
});

describe("participation structure API boundary", () => {
  it("requires authentication before the RPC", async () => {
    mocks.access.mockResolvedValue({ ok: false });
    expect((await GET(request("GET"), context)).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects malformed action and choice values before the RPC", async () => {
    expect((await GET(request("GET"), { params: Promise.resolve({ actionId: "bad" }) })).status).toBe(400);
    expect((await PUT(request("PUT", { key: "bad", revision: -1 }), context)).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("uses the authenticated subject and preserves the successful choice response", async () => {
    const response = await PUT(request("PUT", { key: null, revision: 2 }), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ key: null, revision: 3 });
    expect(mocks.rpc).toHaveBeenCalledWith("action_participation_structure_choice", {
      p_action_id: actionId, p_actor: "member", p_set: true, p_key: null, p_expected_revision: 2,
    });
  });

  it.each([["PT409", 409], ["42501", 403], ["P0002", 404], ["other", 400]])(
    "maps RPC code %s to HTTP %i", async (code, status) => {
      mocks.rpc.mockResolvedValue({ data: null, error: { code } });
      expect((await GET(request("GET"), context)).status).toBe(status);
    },
  );
});
