import { beforeEach, describe, expect, it, vi } from "vitest";
import { getInfiniteBadgeTotals } from "./infinite-badges-server";

const mocks = vi.hoisted(() => ({
  identity: vi.fn(), facts: vi.fn(), events: vi.fn(), sensitive: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({}) }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: mocks.identity }));
vi.mock("./gamification-facts-loader", () => ({ loadCurrentGamificationFacts: mocks.facts }));
vi.mock("./gamification-summary-loader", () => ({ loadGamificationLedgerEvents: mocks.events }));
vi.mock("./sensitive-zone-badge", () => ({ loadSensitiveZoneApaisementSummary: mocks.sensitive }));
vi.mock("./moderation-progression", () => ({
  canViewModerationProgression: (identity: { userId: string } | null, id: string) => identity?.userId === id,
  buildModerationProgressionState: (count: number) => ({ currentValue: count }),
}));

describe("profile badge totals", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.identity.mockResolvedValue(null);
    mocks.facts.mockResolvedValue({ economyV3: { progressions: [
      { family: "exploration", count: 8 }, { family: "organisation", count: 3 },
      { family: "regularity", count: 2 }, { family: "moderation", count: 4 },
    ] } });
    mocks.events.mockResolvedValue([]);
    mocks.sensitive.mockResolvedValue(null);
  });

  it("uses qualified counts and excludes moderation for another viewer", async () => {
    const result = await getInfiniteBadgeTotals("target");
    expect(result).toMatchObject({ newPlaces: 8, organisationCount: 3, regularityCount: 2,
      participationCount: 0, moderationProgression: null });
    expect(mocks.facts).toHaveBeenCalledWith({}, "target", { readOnlyAuthorization: true, includeModeration: false });
  });

  it("includes authorized moderation and tolerates unavailable sensitive-zone display", async () => {
    mocks.identity.mockResolvedValue({ userId: "target" });
    mocks.sensitive.mockRejectedValue(new Error("unavailable"));
    expect(await getInfiniteBadgeTotals("target")).toMatchObject({
      moderationProgression: { currentValue: 4 }, sensitiveZoneApaisement: null,
    });
  });

  it("fails closed when the canonical projection is missing", async () => {
    mocks.facts.mockResolvedValue({});
    await expect(getInfiniteBadgeTotals("target")).rejects.toThrow("Missing canonical economy projection");
  });
});
