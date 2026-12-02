import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(), rate: vi.fn(), supabase: vi.fn(), authorize: vi.fn(), submit: vi.fn(), decide: vi.fn(), validate: vi.fn(), verifyMedia: vi.fn(), upload: vi.fn(),
}));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/spogomi/route-auth", () => ({ loadAuthorizedSpogomiEvent: mocks.authorize }));
vi.mock("@/lib/spogomi/team-validation-service", () => ({ submitSpogomiTeamChallenge: mocks.submit, decideSpogomiTeamChallenge: mocks.decide, SpogomiTeamValidationError: class extends Error {} }));
vi.mock("@/lib/actions/media/media-upload-validation", () => ({ validateMediaUploadInput: mocks.validate }));
vi.mock("@/lib/actions/media/media-storage-verification", () => ({ verifyMediaStorageObject: mocks.verifyMedia }));
import { GET, PATCH, POST } from "./route";

beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" }); });

describe("team challenge route confidentiality", () => {
  it("rejects unauthenticated challenge submission before reading or storing a photo", async () => {
    const response = await POST(new Request("https://example.test", { method: "POST" }), { params: Promise.resolve({ eventId: "event", teamId: "team" }) });
    expect(response.status).toBe(401);
    expect(mocks.supabase).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("returns the already approved collective challenge without requiring or uploading another photo", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "member-1" });
    mocks.rate.mockResolvedValue(null);
    const makeQuery = (result: unknown) => {
      const query: Record<string, unknown> = {};
      for (const method of ["select", "eq", "limit", "not", "order"]) query[method] = vi.fn(() => query);
      query.maybeSingle = vi.fn(async () => result);
      return query;
    };
    const supabase = { from: vi.fn((table: string) => table === "spogomi_participants" ? makeQuery({ data: { id: "place-1" }, error: null }) : makeQuery({ data: { id: "submission-1", submission_revision: 1, source_application_id: "application-1" }, error: null })), storage: { from: vi.fn() } };
    mocks.supabase.mockReturnValue(supabase);
    const form = new FormData();
    form.set("divisionId", "11111111-1111-4111-8111-111111111111");
    const response = await POST(new Request("https://example.test", { method: "POST", body: form }), { params: Promise.resolve({ eventId: "22222222-2222-4222-8222-222222222222", teamId: "33333333-3333-4333-8333-333333333333" }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ submission: { submissionId: "submission-1", status: "approved", reusedCollectiveApplication: true } });
    expect(supabase.storage.from).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated challenge decisions before organizer access or persistence", async () => {
    const response = await PATCH(new Request("https://example.test", { method: "PATCH", body: "{}" }), { params: Promise.resolve({ eventId: "event", teamId: "team" }) });
    expect(response.status).toBe(401);
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(mocks.decide).not.toHaveBeenCalled();
  });
  it("does not expose private photo URLs without authenticated organizer access", async () => {
    const response = await GET(new Request("https://example.test?divisionId=division"), { params: Promise.resolve({ eventId: "event", teamId: "team" }) });
    expect(response.status).toBe(401);
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(mocks.supabase).not.toHaveBeenCalled();
  });
});
