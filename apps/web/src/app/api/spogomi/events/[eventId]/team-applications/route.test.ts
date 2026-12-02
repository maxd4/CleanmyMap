import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), supabase: vi.fn(), config: vi.fn(), submit: vi.fn(), withdraw: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/spogomi/team-selection-service", () => ({ SpogomiTeamSelectionError: class extends Error {}, loadSpogomiTeamSelectionConfig: mocks.config, submitSpogomiTeamApplication: mocks.submit, withdrawSpogomiTeamApplication: mocks.withdraw }));
import { DELETE, GET, POST } from "./route";

beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" }); });
describe("team application applicant route confidentiality", () => {
  it("rejects all applicant data mutations and reads before storage or database access", async () => {
    const params = { params: Promise.resolve({ eventId: "11111111-1111-4111-8111-111111111111" }) };
    expect((await GET(new Request("https://example.test"), params)).status).toBe(401);
    expect((await POST(new Request("https://example.test", { method: "POST" }), params)).status).toBe(401);
    expect((await DELETE(new Request("https://example.test", { method: "DELETE" }), params)).status).toBe(401);
    expect(mocks.supabase).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.withdraw).not.toHaveBeenCalled();
  });
});
