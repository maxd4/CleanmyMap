import { describe, expect, it, vi } from "vitest";

const { getSupabaseServerClientMock, loadPublishedResultsMock, handleApiErrorMock } = vi.hoisted(() => ({
  getSupabaseServerClientMock: vi.fn(),
  loadPublishedResultsMock: vi.fn(),
  handleApiErrorMock: vi.fn(() => new Response(JSON.stringify({ error: "Internal error" }), { status: 500 })),
}));

vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));
vi.mock("@/lib/spogomi/public-service", () => ({ loadPublishedSpogomiEventResultsBySlug: loadPublishedResultsMock }));
vi.mock("@/lib/http/api-errors", () => ({ handleApiError: handleApiErrorMock }));

import { GET } from "./route";

describe("GET /api/spogomi/public/events/[eventSlug]", () => {
  it("returns the bounded projection and does not reintroduce hidden numeric fields", async () => {
    loadPublishedResultsMock.mockResolvedValue({
      visibility: "certified",
      sport: { status: "unavailable", entries: [{ teamNumber: 1, publicName: "Alpha", rank: null, status: "unavailable", eligible: true, reason: "Résultat non publié.", valueUnit: "points" }] },
      butts: { status: "unavailable", entries: [] },
    });
    const response = await GET(new Request("http://localhost/api/spogomi/public/events/paris"), { params: Promise.resolve({ eventSlug: "paris" }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body.results.sport.entries[0]).not.toHaveProperty("score");
    expect(body.results.sport.entries[0]).not.toHaveProperty("scoreResult");
  });

  it("returns 404 for an unpublished or missing event", async () => {
    loadPublishedResultsMock.mockResolvedValueOnce(null);
    const response = await GET(new Request("http://localhost/api/spogomi/public/events/absent"), { params: Promise.resolve({ eventSlug: "absent" }) });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: "Événement SPOGOMI introuvable." });
  });

  it("maps provider failures without exposing internal details", async () => {
    loadPublishedResultsMock.mockRejectedValueOnce(new Error("private provider detail"));
    const response = await GET(new Request("http://localhost/api/spogomi/public/events/paris"), { params: Promise.resolve({ eventSlug: "paris" }) });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("private provider detail");
    expect(handleApiErrorMock).toHaveBeenCalledWith(expect.any(Error), "spogomi.public.results");
  });
});
