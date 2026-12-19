import { beforeEach, describe, expect, it, vi } from "vitest";
import { getUserProgression } from "./progression-user";
import { buildEconomyFacts, ECONOMY_GLOBAL_FAMILIES, type EconomyProof } from "./economy-facts";
import { BASE_CURRENT_PROGRESSION_IDS, buildEconomyProgressionFacts } from "./gamification-catalog-progression-facts";
import { buildGamificationCatalog } from "./gamification-catalog";

const mocks = vi.hoisted(() => ({
  stats: vi.fn(), rows: vi.fn(), annualRows: vi.fn(), ranking: vi.fn(), annual: vi.fn(),
  catalog: vi.fn(), events: vi.fn(), rules: vi.fn(), terrain: vi.fn(), facts: vi.fn(), history: vi.fn(),
}));
vi.mock("../progression-data", () => ({
  loadUserProgressionStats: mocks.stats, loadActionRowsForUser: mocks.rows,
  loadApprovedActionRows: mocks.annualRows, loadActionRowsByIdsForPersonalHistory: mocks.history,
  actionQualityScoreFromRow: () => 80, isSpontaneousActionNotes: () => false,
}));
vi.mock("./annual-reset", () => ({
  getYearToDateStartDate: () => "2026-01-01", getUserAnnualImpact: mocks.annual,
  getCurrentMonthlyMilestone: () => ({ id: "monthly" }),
}));
vi.mock("./gamification-catalog-loader", () => ({ loadGamificationCatalog: mocks.catalog, loadGamificationRulesMigrationState: mocks.rules }));
vi.mock("./gamification-summary-loader", () => ({ loadGamificationLedgerEvents: mocks.events }));
vi.mock("./progression-ranking", () => ({ buildIndividualLeaderboardForUser: mocks.ranking }));
vi.mock("./terrain-specialization-evidence", () => ({ loadTerrainSpecializationEvidence: mocks.terrain }));
vi.mock("./gamification-facts-loader", () => ({ loadCurrentGamificationFacts: mocks.facts }));

const proof = (family: EconomyProof["family"], actionId: string, occurredOn: string): EconomyProof => ({
  ownerId: "user", family, sourceId: `${family}:${actionId}`, actionId, occurredOn,
  ...(family === "organisation" ? { organizerCount: 2 } : {}),
});
const economy = buildEconomyFacts("user", {
  ownerId: "user", completeFamilies: ECONOMY_GLOBAL_FAMILIES.filter((family) => family !== "learning" && family !== "moderation"),
  disabledFamilies: ["learning", "moderation"],
  proofs: [proof("participation", "a", "2026-01-10"), proof("organisation", "a", "2026-01-10"), proof("participation", "b", "2026-02-02")],
});
const stats = { totalActions: 0, approvedActions: 0, validatedActions: 0, verifiedContributions: 0,
  verifiedContributionFamilies: [], qualityAverage: 0, validationRatio: 0, diversityTypes: 0,
  collectiveEvents: 0, totalKg: 0, wasteKnownActions: 0, wasteCoverageRate: 0, totalButts: 0 };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.stats.mockResolvedValue(stats);
  mocks.rows.mockResolvedValue([]);
  mocks.annualRows.mockResolvedValue([]);
  mocks.ranking.mockResolvedValue({ item: { rank: 2 }, total: 4 });
  mocks.annual.mockResolvedValue({ wasteKg: 0, validatedActions: 0, wasteKnownActions: 0, wasteCoverageRate: 0 });
  mocks.events.mockResolvedValue([
    { event_type: "economy_base_credit", status_phase: "validated", xp_awarded: 2, source_id: "a", source_table: "economy_proofs" },
    { event_type: "economy_tier_unlock", status_phase: "pending", xp_awarded: 0.5, source_id: "b", source_table: "economy_proofs" },
    { event_type: "economy_base_credit", status_phase: "rejected", xp_awarded: 10, source_id: "c", source_table: "economy_proofs" },
  ]);
  mocks.rules.mockResolvedValue({ currentAppliedRulesRevision: 20, lastAcknowledgedRulesRevision: 19 });
  mocks.terrain.mockResolvedValue([]);
  mocks.facts.mockResolvedValue({ economyV3: economy, engagementCollections: [] });
  mocks.history.mockResolvedValue([]);
  mocks.catalog.mockImplementation(async (_client, _user, options) => {
    const projection = await options.economyV3;
    return buildGamificationCatalog({ applicableProgressionIds: BASE_CURRENT_PROGRESSION_IDS, applicableMilestoneIds: [], milestones: {}, progressions: { ...buildEconomyProgressionFacts(projection), learning: { currentValue: 0, started: false, tiers: [] } } });
  });
});

describe("getUserProgression", () => {
  it("passes the canonical projection once and keeps validated, pending and rejected XP separate", async () => {
    const response = await getUserProgression({} as never, "user");
    expect(response).toMatchObject({ userId: "user", xpValidated: 2, xpPending: 0.5, xpTotal: 2.5,
      dynamicRanking: { rank: 2, total: 4, percentile: 75 } });
    expect(response.currentLevel).toBe(2);
    expect(response.summary.xpTotal).toBe(response.xpTotal);
    expect(await mocks.catalog.mock.calls[0]?.[2].economyV3).toBe(economy);
    expect(response.summary.progressions.find((row) => row.id === "participation")).toMatchObject({ currentValue: 2 });
    expect(response.summary.progressions.find((row) => row.id === "regularity")).toMatchObject({ currentValue: 2 });
    expect(mocks.facts).toHaveBeenCalledTimes(1);
    expect(mocks.rows).toHaveBeenCalledTimes(1);
    expect(mocks.rows).toHaveBeenCalledWith(expect.anything(), "user", { complete: true });
    expect(mocks.facts.mock.calls[0]?.[2].actionRows).toBe(mocks.stats.mock.calls[0]?.[2].actionRows);
    expect(mocks.stats.mock.calls[0]?.[2].events).toBe(mocks.catalog.mock.calls[0]?.[2].progressionEvents);
    expect(mocks.events).toHaveBeenCalledTimes(1);
    expect(mocks.rules).toHaveBeenCalledTimes(1);
    expect(mocks.history).toHaveBeenCalledWith(expect.anything(), []);
    expect(response.summary.progressions.some((row) => row.id === "moderation")).toBe(false);
    expect(response.badges).toContain(
      response.summary.progressions.find((row) => row.id === "participation")?.currentBadge?.label,
    );
  });

  it("handles empty sources and an unranked account", async () => {
    mocks.events.mockResolvedValue([]);
    mocks.ranking.mockResolvedValue({ item: null, total: 0 });
    const response = await getUserProgression({} as never, "user");
    expect(response).toMatchObject({ xpValidated: 0, xpPending: 0, dynamicRanking: { rank: null, total: 0, percentile: null } });
    expect(response.history.timeline).toEqual([]);
  });

  it("loads only missing attested history and combines timeline, map and ranking", async () => {
    const action = { id: "a", created_at: "2026-01-10T10:00:00Z", action_date: "2026-01-10",
      created_by_clerk_id: "other", actor_name: "Terrain", location_label: "Parc", status: "approved",
      latitude: 48, longitude: 2, waste_kg: 2, cigarette_butts: 0, volunteers_count: 2,
      duration_minutes: 30, notes: null };
    mocks.rows.mockResolvedValue([action]);
    mocks.terrain.mockResolvedValue([
      { actionId: "a", roleCode: "group_lead", actionDate: "2026-01-10" },
      { actionId: "b", roleCode: "glass_bag_lead", actionDate: "2026-02-10", specializationId: "glass_bag_lead" },
    ]);
    mocks.history.mockResolvedValue([{ ...action, id: "b", action_date: "2026-02-10" }]);
    const response = await getUserProgression({} as never, "user");
    expect(mocks.history).toHaveBeenCalledWith(expect.anything(), ["b"]);
    expect(response.history.timeline.map((row) => row.id)).toEqual(["b", "a"]);
    expect(response.history.mapPoints).toHaveLength(2);
    expect(response.history.timeline[0]?.validatedRoleCodes).toEqual(["glass_bag_lead"]);
    expect(mocks.facts).toHaveBeenCalledTimes(1);
  });

  it("propagates unavailable canonical evidence instead of manufacturing a catalog", async () => {
    mocks.facts.mockRejectedValue(new Error("evidence unavailable"));
    await expect(getUserProgression({} as never, "user")).rejects.toThrow("evidence unavailable");
  });
});
