import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), authorize: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/spogomi/route-auth", () => ({ loadAuthorizedSpogomiEvent: mocks.authorize }));
vi.mock("@/lib/spogomi/team-selection-service", () => ({ SpogomiTeamSelectionError: class extends Error {}, convertSpogomiTeamApplication: vi.fn(), decideSpogomiTeamApplication: vi.fn(), loadSpogomiTeamSelectionConfig: vi.fn(), updateSpogomiTeamSelectionConfig: vi.fn() }));
import { GET, PATCH } from "./route";

beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" }); });
describe("team application organizer review route authorization", () => {
  it("rejects queue reads and decisions before organizer access", async () => {
    const params = { params: Promise.resolve({ eventId: "11111111-1111-4111-8111-111111111111" }) };
    expect((await GET(new Request("https://example.test"), params))?.status).toBe(401);
    expect((await PATCH(new Request("https://example.test", { method: "PATCH", body: "{}" }), params))?.status).toBe(401);
    expect(mocks.authorize).not.toHaveBeenCalled();
  });
});
