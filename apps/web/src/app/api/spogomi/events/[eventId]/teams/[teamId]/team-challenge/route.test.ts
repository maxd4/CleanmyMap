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
