import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { loadGamificationBadgesList, projectBadgeListGrades } from "./listing";
import { projectEconomyCounts } from "../progression/gamification-catalog-progression-facts";
import { projectEconomyVisualGrades } from "../progression/economy-badge-grades";
import { loadTerrainSpecializationEvidence } from "../progression/terrain-specialization-evidence";
import { loadGamificationLedgerEvents } from "../progression/gamification-summary-loader";
import { loadTerritorialLegendAwardProofs } from "../territorial-legends/award-facts";
import { campaignYearForCivilDate } from "../territorial-legends/campaign";

vi.mock("../progression/gamification-facts-loader", async () => {
  const { projectEconomyCounts } = await import("../progression/gamification-catalog-progression-facts");
  return {
    loadCurrentGamificationFacts: vi.fn(async () => ({
      economyV3: projectEconomyCounts({
        participation: 0, organisation: 0, exploration: 0, clean_zones: 0,
        cartography: 0, versatility: 0, product_feedback: 0,
      }, 0),
    })),
  };
});
vi.mock("../progression/terrain-specialization-evidence", async (importOriginal) => {
  const original = await importOriginal<typeof import("../progression/terrain-specialization-evidence")>();
  return { ...original, loadTerrainSpecializationEvidence: vi.fn(original.loadTerrainSpecializationEvidence) };
});
vi.mock("../progression/gamification-summary-loader", async (importOriginal) => {
  const original = await importOriginal<typeof import("../progression/gamification-summary-loader")>();
  return { ...original, loadGamificationLedgerEvents: vi.fn(original.loadGamificationLedgerEvents) };
});
vi.mock("../territorial-legends/award-facts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../territorial-legends/award-facts")>();
  return { ...original, loadTerritorialLegendAwardProofs: vi.fn(original.loadTerritorialLegendAwardProofs) };
});

function createEmptyQueryChain() {
  type EmptyQueryChain = {
    select: (columns: string) => EmptyQueryChain;
    eq: (field: string, value: string) => EmptyQueryChain;
    in: (field: string, values: string[]) => EmptyQueryChain;
    not: (field: string, operator: string, value: string | boolean) => EmptyQueryChain;
    limit: (value: number) => EmptyQueryChain;
    or: (expression: string) => EmptyQueryChain;
    maybeSingle: () => Promise<{ data: null; error: null }>;
    insert: (values: Record<string, unknown>) => Promise<{ data: null; error: null }>;
    then: (resolve: (value: { data: never[]; error: null }) => unknown) => Promise<unknown>;
  };

  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    not: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    or: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    insert: vi.fn(async () => ({ data: null, error: null })),
    then: (resolve: (value: { data: never[]; error: null }) => unknown) =>
      Promise.resolve(resolve({ data: [], error: null })),
  } as EmptyQueryChain;

  return chain;
}

function createDataQueryChain<T extends Record<string, unknown>>(
  data: T[],
  inserted: Array<Record<string, unknown>>,
) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    not: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    or: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    insert: vi.fn(async (values: Record<string, unknown>) => {
      inserted.push(values);
      return { data: null, error: null };
    }),
    then: (resolve: (value: { data: T[]; error: null }) => unknown) =>
      Promise.resolve(resolve({ data, error: null })),
  };

  return chain;
}

describe("gamification badges listing", () => {
  it("uses the canonical qualified facts owner", () => {
    const source = readFileSync(new URL("./listing.ts", import.meta.url), "utf8");

    expect(source).toContain("loadCurrentGamificationFacts");
    expect(source).not.toContain('.from("user_points")');
    expect(source).not.toContain('.from("action_participants")');
    expect(source).not.toContain("loadValidatedCompleteActionCountForUser");
    expect(source).not.toContain("loadEligibleFormsCountFromActionRows");
  });

  it("loads the qualified badge list without writing rewards", async () => {
    const supabase = {
      rpc: vi.fn(async (name: string, params?: Record<string, unknown>) => {
        if (name === "load_gamification_user_counters") {
          expect(params).toEqual({ p_user_id: "user-1" });
          return {
            data: [
              {
                approved_actions_count: 0,
                complete_actions_count: 0,
                visited_places_count: 0,
                eligible_forms_count: 0,
                participation_count: 0,
              },
            ],
            error: null,
          };
        }
        if (name === "notify_gamification") {
          return { data: null, error: null };
        }
        throw new Error(`Unexpected rpc: ${name}`);
      }),
      from: vi.fn((table: string) => {
        if (
          table === "trash_spotter_spots" ||
          table === "spots" ||
          table === "progression_events" ||
          table === "quiz_type_progress" ||
          table === "action_role_attestations" ||
          table === "territorial_legend_award_proofs" ||
          table === "xp_audit"
        ) {
          return createEmptyQueryChain();
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    } as unknown as SupabaseClient;

    const payload = await loadGamificationBadgesList(supabase, "user-1");

    expect(payload).not.toHaveProperty("totalPoints");
    expect(payload.badgeCatalog.some((definition) => definition.id === "explorer")).toBe(true);
    expect(payload.badgeCatalog.find((definition) => definition.id === "explorer"))
      .toMatchObject({ family: "explorer", scale: "exploration", status: "CURRENT" });
    expect(payload.badges.some((badge) => badge.family === "organisation")).toBe(true);
    expect(payload.badges.some((badge) => badge.definitionId === "organisation" && badge.status === "CURRENT")).toBe(true);
    expect(payload.badges.filter((badge) => badge.family.startsWith("territorial_legend:"))).toHaveLength(5);
    expect(payload.badges.filter((badge) => badge.family.startsWith("territorial_legend:")).every((badge) => badge.unlocked === false)).toBe(true);
    expect(payload.badges.some((badge) => badge.id.startsWith("forms-"))).toBe(false);
    expect(payload.totalBadges).toBeGreaterThanOrEqual(0);
    expect(payload.quizProgressions).toHaveLength(1);
    expect(payload.quizProgressions[0]?.id).toBe("learning");
    expect(payload.quizProgressions.map((progression) => progression.id)).not.toEqual([
      "quiz-type-progress",
      "quiz-balance-progress",
    ]);
    expect(payload.learningProgression).toMatchObject({
      id: "learning",
      name: "Apprentissage",
      totalCorrectAnswers: 0,
      masteredQuestionTypes: 0,
      balancedCorrectAnswers: 0,
    });
    expect(supabase.from).not.toHaveBeenCalledWith("xp_audit");
  });

  it("uses the same qualified visual grades as the catalog for each family", () => {
    const projection = projectEconomyCounts({
      participation: 31, organisation: 8, exploration: 17, clean_zones: 4,
      cartography: 2, versatility: 3, product_feedback: 1,
    }, 6);
    const { badges, explorer } = projectBadgeListGrades(projection);
    const grades = projectEconomyVisualGrades("exploration", "exploration", 17);
    expect(explorer).toEqual({
      currentPlaces: 17,
      nextTier: { id: grades.next.id, title: grades.next.label, min: grades.next.threshold },
      zonesToNext: grades.next.threshold - 17,
    });
    expect(badges.find((badge) => badge.id === grades.current?.id)).toMatchObject({
      unlocked: true, progress: { current: 17, target: grades.current?.threshold },
    });
    expect(badges.find((badge) => badge.id === grades.next.id)?.unlocked).toBe(false);
    expect(badges.some((badge) => badge.family === "action-collective:legacy")).toBe(false);
  });

  it("renders attested terrain and current-season territorial awards", async () => {
    vi.mocked(loadTerrainSpecializationEvidence).mockResolvedValueOnce([{
      actionId: "action", actionDate: "2026-01-01", actionCreatedAt: "2026-01-01T10:00:00Z",
      specializationId: "organizer_primary", roleCode: "organizer_primary",
      attestationId: "attestation", attestationRevision: 1, provenance: "planned_assignment",
    }] as never);
    vi.mocked(loadGamificationLedgerEvents).mockResolvedValueOnce([{
      event_type: "terrain_specialization_tier_unlock", metadata: { specializationId: "organizer_primary" }, xp_awarded: 0.25,
    }] as never);
    const campaignYear = campaignYearForCivilDate(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date()));
    vi.mocked(loadTerritorialLegendAwardProofs).mockResolvedValueOnce([
      { level: "commune", campaignYear, awardKind: "longevity", thresholdDays: 30 },
      { level: "commune", campaignYear, awardKind: "season_end", thresholdDays: 180 },
    ] as never);
    const result = await loadGamificationBadgesList({
      from: () => createEmptyQueryChain(),
    } as unknown as SupabaseClient, "user");
    expect(result.badges.some((badge) => badge.family === "terrain-specialization:organizer_primary" && badge.unlocked)).toBe(true);
    expect(result.badges.find((badge) => badge.family === "territorial_legend:commune")).toMatchObject({
      unlocked: true, progress: { current: 30, target: 90 }, tooltip: expect.stringContaining("Fin de saison"),
    });
  });

  it("does not repair progression while reading a canonical place", async () => {
    const progressionInserts: Array<Record<string, unknown>> = [];
    const canonicalRow = {
      id: "canonical-id",
      status: "validated",
      latitude: 48.85,
      longitude: 2.35,
      notes: "Canonical place",
      validated_at: "2026-05-30T10:00:00.000Z",
    };
    const legacyRow = {
      id: "legacy-id",
      status: "validated",
      latitude: 48.850004,
      longitude: 2.350004,
      notes: "Legacy duplicate",
    };
    const supabase = {
      rpc: vi.fn(async (name: string) => {
        if (name === "load_gamification_user_counters") {
          return {
            data: [{
              approved_actions_count: 0,
              complete_actions_count: 0,
              visited_places_count: 0,
              eligible_forms_count: 0,
              participation_count: 0,
            }],
            error: null,
          };
        }
        if (name === "notify_gamification") {
          return { data: null, error: null };
        }
        throw new Error(`Unexpected rpc: ${name}`);
      }),
      from: vi.fn((table: string) => {
        if (table === "trash_spotter_spots") {
          return createDataQueryChain([canonicalRow], []);
        }
        if (table === "spots") {
          return createDataQueryChain([legacyRow], []);
        }
        if (table === "progression_events") {
          return createDataQueryChain([], progressionInserts);
        }
        if (table === "quiz_type_progress") {
          return createDataQueryChain([], []);
        }
        if (table === "action_role_attestations") {
          return createDataQueryChain([], []);
        }
        if (table === "territorial_legend_award_proofs") {
          return createDataQueryChain([], []);
        }
        if (table === "xp_audit") {
          return createDataQueryChain([], []);
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    } as unknown as SupabaseClient;

    await loadGamificationBadgesList(supabase, "user-1");

    expect(progressionInserts).toHaveLength(0);
  });
});
