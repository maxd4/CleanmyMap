import { describe, expect, it, vi } from "vitest";
import { loadCurrentGamificationFacts } from "./gamification-facts-loader";
import { buildEconomyTransitionDryRun } from "../reconciliation/gamification-reconciliation-plan";
import { GAMIFICATION_RULES_V1 } from "./gamification-rules";
import { buildRelatedActionEconomyProofs } from "./economy-related-action-evidence";
import { buildEconomyFacts, ECONOMY_GLOBAL_FAMILIES } from "./economy-facts";

vi.mock("@/lib/actions/participation/organizers", () => ({
  loadCanonicalActionOrganizerIdsForAction: vi.fn(async (_supabase: unknown, actionId: string) =>
    actionId === "act-old" ? ["user-1"] : ["other-org"],
  ),
}));

vi.mock("@/lib/authz", () => ({
  getCurrentUserIdentity: vi.fn(async () => ({ userId: "user-1", role: "benevole", moderationAuthorized: false })),
}));

vi.mock("./moderation-progression", () => ({
  canViewModerationProgression: () => false,
}));

vi.mock("@/lib/spogomi/gamification-facts", () => ({
  loadSpogomiFirstRefereeFact: vi.fn(async () => null),
}));

vi.mock("../territorial-legends/award-facts", () => ({
  loadTerritorialLegendAwardFacts: vi.fn(async () => []),
}));

vi.mock("./terrain-specialization-evidence", () => ({
  loadTerrainSpecializationEvidence: vi.fn(async () => []),
}));

function makeSupabaseMock(tables: Record<string, unknown[]>) {
  const makeQuery = (table: string) => {
    let rows = [...(tables[table] ?? [])] as Record<string, unknown>[];
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        rows = rows.filter((r) => r[col] === val);
        return chain;
      },
      in: (col: string, vals: unknown[]) => {
        const set = new Set(vals);
        rows = rows.filter((r) => set.has(r[col]));
        return chain;
      },
      not: () => chain,
      is: () => chain,
      neq: () => chain,
      gte: () => chain,
      lte: () => chain,
      or: () => chain,
      order: () => chain,
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      single: async () => ({ data: rows[0] ?? null, error: null }),
      range: async (from: number, to: number) => ({
        data: rows.slice(from, to + 1),
        count: rows.length,
        error: null,
      }),
      then: (resolve: (val: unknown) => unknown) => resolve({ data: rows, count: rows.length, error: null }),
    };
    return chain;
  };
  return {
    from: (table: string) => makeQuery(table),
    rpc: async (name: string) => {
      if (name === "load_gamification_user_counters") {
        return {
          data: {
            participation_count: (tables.action_participants ?? []).length,
            visited_places_count: (tables.user_visited_places ?? []).length,
            quiz_total_correct_answers: 0,
            organized_actions_count: 1,
          },
          error: null,
        };
      }
      return { data: [], error: null };
    },
  } as never;
}

describe("gamification-facts-loader economy v3 wiring & prospective transition", () => {
  const userId = "user-1";
  const tables = {
    actions: [
      {
        id: "act-old",
        created_by: userId,
        created_by_clerk_id: userId,
        organizer_id: userId,
        action_date: "2026-10-10",
        created_at: "2026-10-10T10:00:00Z",
        status: "approved",
        action_phase: "post_action_complete",
        data_provenance: "real",
        moderation_visibility: "visible",
        context_type: "cleanwalk",
        record_type: "action",
      },
      {
        id: "act-new-other",
        created_by: "other-org",
        created_by_clerk_id: "other-org",
        organizer_id: "other-org",
        action_date: "2026-12-20",
        created_at: "2026-12-20T10:00:00Z",
        status: "approved",
        action_phase: "post_action_complete",
        data_provenance: "real",
        moderation_visibility: "visible",
        context_type: "cleanwalk",
        record_type: "action",
      },
    ],
    action_organizers: [
      { id: "org-1", action_id: "act-old", organizer_clerk_id: userId, user_id: userId, actor_user_id: userId, role: "organizer", is_active: true },
    ],
    action_participants: [
      { id: "part-1", user_id: userId, action_id: "act-new-other", participation_status: "confirmed", joined_at: "2026-12-20T09:00:00Z", updated_at: "2026-12-20T12:00:00Z", participation_source: "manual" },
    ],
    user_visited_places: [
      { id: "visit-1", user_id: userId, place_label: "Paris 11", created_at: "2026-12-21T10:00:00Z" },
    ],
    quiz_type_progress: [],
    action_geometry_contributions: [],
    community_bug_reports: [],
    clean_zones: [],
    referral_contributions: [],
    action_milestones: [],
  };

  it("wires buildEconomyFacts without activating v3 into sourceFacts by default", async () => {
    const supabase = makeSupabaseMock(tables);
    const facts = await loadCurrentGamificationFacts(supabase, userId, { readOnlyAuthorization: true });

    expect(facts.economyV3?.policyVersion).toBe("engagement-economy-v3");
    expect(facts.economyV3?.facts.some((f) => f.eventType === "economy_base_credit")).toBe(true);
    expect(facts.sourceFacts.some((f) => f.sourceTable === "economy_proofs")).toBe(false);
    expect(facts.preservedMechanicIds).toContain("learning");
    expect(facts.preservedMechanicIds).toContain("moderation");
  });

  it("applies prospective_v3 boundary without double-crediting historical V2 facts and builds a non-mutating dry-run", async () => {
    const supabase = makeSupabaseMock(tables);
    const boundaryOn = "2026-12-01";
    const prospectiveFacts = await loadCurrentGamificationFacts(supabase, userId, {
      readOnlyAuthorization: true,
      economyTransition: { mode: "prospective_v3", boundaryOn },
    });

    // Historical fact before 2026-12-01 stays V2, no economy_proofs duplicate for act-old
    expect(prospectiveFacts.sourceFacts.some((f) => f.sourceId === "act-old" && f.eventType === "action_declare_validation")).toBe(true);
    expect(prospectiveFacts.sourceFacts.some((f) => f.sourceId === "terrain:act-old")).toBe(false);

    // New fact on/after 2026-12-01 emits V3 economy_proofs without V2 explorer/regularity duplicates on/after boundary
    expect(prospectiveFacts.sourceFacts.some((f) => f.sourceTable === "economy_proofs" && f.sourceId === "terrain:act-new-other")).toBe(true);
    expect(prospectiveFacts.sourceFacts.some((f) => f.sourceTable === "economy_proofs" && f.sourceId === "exploration:base:visit-1")).toBe(true);
    expect(prospectiveFacts.sourceFacts.some((f) => f.eventType === "new_place_discovered" && f.occurredOn >= boundaryOn)).toBe(false);

    const persistedBefore = [
      {
        id: 1,
        event_type: "action_declare_validation" as const,
        source_table: "actions",
        source_id: "act-old",
        status_phase: "validated" as const,
        weight: 1,
        xp_base: 1,
        xp_awarded: 1,
        occurred_on: "2026-10-10",
        metadata: { mechanicId: "organisation", logicalId: `${userId}:organisation:actions:act-old::validated` },
      },
    ];

    const dryRun = buildEconomyTransitionDryRun({
      userId,
      boundaryOn,
      policyVersion: prospectiveFacts.economyV3!.policyVersion,
      rules: GAMIFICATION_RULES_V1,
      prospectiveFacts,
      persisted: persistedBefore,
      profile: { xp_total: 1, xp_validated: 1, current_level: 1, potential_level: 1 },
      stats: null,
    });

    expect(dryRun.mutated).toBe(false);
    expect(dryRun.eventsPreservedCount).toBe(1);
    expect(dryRun.eventsRemoved.some((e) => e.sourceId === "act-old")).toBe(false);
    expect(dryRun.eventsAdded.some((e) => e.sourceTable === "economy_proofs")).toBe(true);
    expect(dryRun.xpAfter).toBeGreaterThan(dryRun.xpBefore);
  });

  it("rejects invalid boundaryOn date and covers edge cases in related-action proofs and economy-facts", async () => {
    const supabase = makeSupabaseMock(tables);
    await expect(
      loadCurrentGamificationFacts(supabase, userId, {
        economyTransition: { mode: "prospective_v3", boundaryOn: "2026-02-30" },
      }),
    ).rejects.toThrow("Invalid economy prospective transition boundary date");

    expect(() =>
      buildRelatedActionEconomyProofs({
        userId,
        actions: [tables.actions[0]!, tables.actions[0]!],
        participants: [],
        geometryFacts: [],
      }),
    ).toThrow("Duplicate related action");

    expect(() =>
      buildRelatedActionEconomyProofs({
        userId,
        actions: [],
        participants: [{ id: "p1", action_id: "missing-act" }],
        geometryFacts: [],
      }),
    ).toThrow("Missing related action");

    expect(() =>
      buildEconomyFacts(userId, {
        ownerId: userId,
        completeFamilies: ECONOMY_GLOBAL_FAMILIES,
        disabledFamilies: [],
        proofs: [{ ownerId: userId, family: "organisation", sourceId: "a1", actionId: "a1", occurredOn: "2026-12-01", organizerCount: 0 }],
      }),
    ).toThrow("Invalid organizer proof");

    expect(() =>
      buildEconomyFacts(userId, {
        ownerId: userId,
        completeFamilies: ECONOMY_GLOBAL_FAMILIES,
        disabledFamilies: [],
        proofs: [
          { ownerId: userId, family: "participation", sourceId: "p1", actionId: "a1", occurredOn: "2026-12-01" },
          { ownerId: userId, family: "organisation", sourceId: "a1", actionId: "a1", occurredOn: "2026-12-02", organizerCount: 1 },
        ],
      }),
    ).toThrow("Conflicting terrain dates");
  });
});
