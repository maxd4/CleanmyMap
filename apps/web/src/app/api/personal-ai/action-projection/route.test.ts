import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ access: vi.fn(), projection: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.access }));
vi.mock("@/lib/environmental-impact-estimator/personal-ai-action-projection.server", () => ({
  getOwnedPersonalAiActionProjection: mocks.projection,
}));
import { GET } from "./route";

beforeEach(() => vi.resetAllMocks());
describe("private AI action projection", () => {
  it("returns only the projection for the authenticated owner", async () => {
    mocks.access.mockResolvedValue({ ok: true, userId: "a" });
    mocks.projection.mockResolvedValue({ projection: { status: "UNKNOWN" }, revision: { snapshot: { secret: true } } });
    const response = await GET(new Request("https://example.test/api/personal-ai/action-projection?id=id"));
    expect(await response.json()).toEqual({ projection: { status: "UNKNOWN" } });
    expect(mocks.projection).toHaveBeenCalledWith("a", "id");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("rejects anonymous, inaccessible and failed reads", async () => {
    const request = new Request("https://example.test/api/personal-ai/action-projection?id=id");
    mocks.access.mockResolvedValueOnce({ ok: false });
    expect((await GET(request)).status).toBe(401);
    expect(mocks.projection).not.toHaveBeenCalled();
    mocks.access.mockResolvedValue({ ok: true, userId: "b" });
    mocks.projection.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("failure"));
    expect((await GET(request)).status).toBe(404);
    expect((await GET(request)).status).toBe(503);
  });
});
