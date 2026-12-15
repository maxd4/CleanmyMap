import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ access: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.access }));
vi.mock("@/lib/auth/action-request-access", () => ({ requireActionRequestAccess: mocks.access }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));

import { PUT as setContributors } from "./collection-contributors/route";
import { GET as getChoice, PUT as setChoice } from "./participation-structure/route";

const actionId = "00000000-0000-4000-8000-000000000010";
const key = "00000000-0000-4000-8000-000000000001";
const context = { params: Promise.resolve({ actionId }) };
function request(body: unknown) {
  return new Request("https://example.test", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ ok: true, userId: "verified-user" });
  mocks.rpc.mockResolvedValue({ data: { revision: 1 }, error: null });
});

describe("collection and participation authorization", () => {
  it("rejects unauthenticated requests before accessing the database", async () => {
    mocks.access.mockResolvedValue({ ok: false });
    expect((await setContributors(request({ keys: [key], expectedKeys: null }), context)).status).toBe(401);
    expect((await getChoice(new Request("https://example.test"), context)).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("uses the verified actor and rejects arbitrary identity fields", async () => {
    expect((await setChoice(request({ key, revision: 0, userId: "other" }), context)).status).toBe(400);
    expect((await setChoice(request({ key, revision: 0 }), context)).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("action_participation_structure_choice", {
      p_action_id: actionId, p_actor: "verified-user", p_set: true, p_key: key, p_expected_revision: 0,
    });
  });

  it("maps transactional authorization and revision failures", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { code: "42501" } }).mockResolvedValueOnce({ error: { code: "PT409" } });
    expect((await setContributors(request({ keys: [key], expectedKeys: null }), context)).status).toBe(403);
    expect((await setChoice(request({ key: null, revision: 2 }), context)).status).toBe(409);
    expect(mocks.rpc.mock.calls[0]?.[1]).toMatchObject({ p_action_id: actionId, p_actor: "verified-user", p_keys: [key], p_expected: null });
  });
});
