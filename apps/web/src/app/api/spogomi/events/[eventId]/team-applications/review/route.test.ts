import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(), rate: vi.fn(), authorize: vi.fn(), loadConfig: vi.fn(), updateConfig: vi.fn(), decide: vi.fn(), convert: vi.fn(),
  SelectionError: class extends Error { constructor(message: string, readonly kind: "forbidden" | "conflict" | "unavailable" | "validation") { super(message); } },
}));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/spogomi/route-auth", () => ({ loadAuthorizedSpogomiEvent: mocks.authorize }));
vi.mock("@/lib/spogomi/team-selection-service", () => ({ SpogomiTeamSelectionError: mocks.SelectionError, convertSpogomiTeamApplication: mocks.convert, decideSpogomiTeamApplication: mocks.decide, loadSpogomiTeamSelectionConfig: mocks.loadConfig, updateSpogomiTeamSelectionConfig: mocks.updateConfig }));
import { GET, PATCH } from "./route";

const eventId = "11111111-1111-4111-8111-111111111111";
const params = () => ({ params: Promise.resolve({ eventId }) });
const patch = (body: unknown) => new Request("https://example.test", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const requireResponse = (response: Response | undefined): Response => {
  if (!response) throw new Error("Expected the route to return a response.");
  return response;
};

function query(result: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "order"]) chain[method] = vi.fn(() => chain);
  chain.then = (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ ok: true, userId: "reviewer-1" });
  mocks.rate.mockResolvedValue(null);
  mocks.loadConfig.mockResolvedValue({ enabled: true, questions: [] });
  const supabase = {
    from: vi.fn(() => query({ data: [], error: null })),
    storage: { from: vi.fn(() => ({ createSignedUrl: vi.fn(async () => ({ data: { signedUrl: "https://private.test/photo" }, error: null })) })) },
  };
  mocks.authorize.mockResolvedValue({ supabase, authorized: { ok: true } });
});
describe("team application organizer review route authorization", () => {
  it("rejects queue reads and decisions before organizer access", async () => {
    mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" });
    expect(requireResponse(await GET(new Request("https://example.test"), params())).status).toBe(401);
    expect(requireResponse(await PATCH(patch({}), params())).status).toBe(401);
    expect(mocks.authorize).not.toHaveBeenCalled();
  });

  it("loads private review projections with signed and expired photo states", async () => {
    const applicationRows = [
      { id: "app-1", division_id: "division-1", team_name: "Équipe test", challenge_photo_storage_path: "app-1/photo.jpg", challenge_photo_deleted_at: null },
      { id: "app-2", division_id: "division-1", team_name: "Équipe expirée", challenge_photo_storage_path: "app-2/photo.jpg", challenge_photo_deleted_at: "2027-01-01" },
    ];
    const supabase = { from: vi.fn((table: string) => query({ data: table === "spogomi_team_applications" ? applicationRows : [{ decision_revision: 1 }], error: null })), storage: { from: vi.fn(() => ({ createSignedUrl: vi.fn(async () => ({ data: { signedUrl: "https://private.test/photo" }, error: null })) })) } };
    mocks.authorize.mockResolvedValue({ supabase, authorized: { ok: true } });
    const response = requireResponse(await GET(new Request("https://example.test"), params()));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ config: { enabled: true }, applications: [{ id: "app-1", challengePhotoUrl: "https://private.test/photo", challengePhotoDeleted: false }, { id: "app-2", challengePhotoUrl: null, challengePhotoDeleted: true }] });
    expect(supabase.storage.from).toHaveBeenCalledTimes(1);
  });

  it("returns authorization denials, rate limits, and provider failures without leaking details", async () => {
    mocks.authorize.mockResolvedValue({ supabase: {}, authorized: { response: new Response("forbidden", { status: 403 }) } });
    expect(requireResponse(await GET(new Request("https://example.test"), params())).status).toBe(403);
    mocks.authorize.mockResolvedValue({ supabase: {}, authorized: { ok: true } });
    mocks.rate.mockResolvedValue(new Response("limited", { status: 429 }));
    expect(requireResponse(await PATCH(patch({ operation: "unknown" }), params())).status).toBe(429);
    mocks.rate.mockResolvedValue(null);
    const supabase = { from: vi.fn(() => query({ data: null, error: new Error("provider detail") })), storage: { from: vi.fn() } };
    mocks.authorize.mockResolvedValue({ supabase, authorized: { ok: true } });
    const response = requireResponse(await GET(new Request("https://example.test"), params()));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("provider detail");
  });

  it("validates and applies configure, decision, and conversion operations", async () => {
    mocks.authorize.mockResolvedValue({ supabase: {}, authorized: { ok: true } });
    expect(requireResponse(await PATCH(patch({ operation: "configure", enabled: true }), params())).status).toBe(422);
    expect(requireResponse(await PATCH(patch({ operation: "configure", enabled: true, maximumSelectedTeams: 0, expectedRevision: 1, questions: [] }), params())).status).toBe(422);
    expect(requireResponse(await PATCH(patch({ operation: "configure", enabled: true, maximumSelectedTeams: null, expectedRevision: 1, questions: [{ id: 1 }] }), params())).status).toBe(422);
    mocks.updateConfig.mockResolvedValue({ enabled: true, revision: 2 });
    expect(requireResponse(await PATCH(patch({ operation: "configure", enabled: true, maximumSelectedTeams: null, expectedRevision: 1, questions: [] }), params())).status).toBe(200);
    expect(mocks.updateConfig).toHaveBeenCalledWith({ supabase: {}, eventId, actorClerkId: "reviewer-1", expectedRevision: 1, enabled: true, maximumSelectedTeams: null, questions: [] });

    expect(requireResponse(await PATCH(patch({ operation: "decision", applicationId: "app-1", decision: "selected", reason: "ok", expectedRevision: 1 }), params())).status).toBe(422);
    expect(requireResponse(await PATCH(patch({ operation: "decision", applicationId: "app-1", decision: "selected", reason: "ok", expectedRevision: 1, teamChallengeDecision: "pending", teamChallengeReason: 2 }), params())).status).toBe(422);
    mocks.decide.mockResolvedValue({ status: "selected" });
    expect(requireResponse(await PATCH(patch({ operation: "decision", applicationId: "app-1", decision: "selected", reason: "ok", expectedRevision: 1, teamChallengeDecision: "pending", teamChallengeReason: null }), params())).status).toBe(200);

    expect(requireResponse(await PATCH(patch({ operation: "convert", applicationId: "app-1" }), params())).status).toBe(422);
    mocks.convert.mockResolvedValue({ teamId: "team-1" });
    expect(requireResponse(await PATCH(patch({ operation: "convert", applicationId: "app-1", expectedCompositionRevision: 3 }), params())).status).toBe(200);
    expect(requireResponse(await PATCH(patch({ operation: "unknown" }), params())).status).toBe(422);
  });

  it.each([["forbidden", 403], ["conflict", 409], ["unavailable", 404], ["validation", 422]] as const)("maps team selection service %s to %s", async (kind, status) => {
    mocks.authorize.mockResolvedValue({ supabase: {}, authorized: { ok: true } });
    mocks.loadConfig.mockRejectedValue(new mocks.SelectionError("safe service message", kind));
    const response = requireResponse(await GET(new Request("https://example.test"), params()));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: "safe service message" });
  });
});
