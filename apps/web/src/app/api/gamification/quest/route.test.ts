import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  supabase: vi.fn(),
  loadSummary: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/gamification/quest/quest-store", () => ({
  loadQuestSummaryForUser: mocks.loadSummary,
}));

import { GET } from "./route";

describe("GET /api/gamification/quest", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 without creating a privileged Supabase client when unauthenticated", async () => {
    mocks.auth.mockResolvedValue({ ok: false });
    const response = await GET();
    expect(response.status).toBe(401);
    expect(mocks.supabase).not.toHaveBeenCalled();
  });

  it("returns owner-scoped summary with private no-store header", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "user-1" });
    mocks.supabase.mockReturnValue({ fake: true });
    mocks.loadSummary.mockResolvedValue({
      totalItems: 10,
      discoveredCount: 1,
      keysBalance: 2,
      slots: [],
    });

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.supabase).toHaveBeenCalledWith(true);
    expect(mocks.loadSummary).toHaveBeenCalledTimes(1);
    const body = (await response.json()) as { quest: { discoveredCount: number } };
    expect(body.quest.discoveredCount).toBe(1);
  });
});
