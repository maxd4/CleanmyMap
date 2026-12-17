import { describe, expect, it, vi } from "vitest";
import { loadCurrentGamificationFacts } from "./gamification-facts-loader";
import { buildEconomyTransitionDryRun } from "../reconciliation/gamification-reconciliation-plan";
import { GAMIFICATION_RULES_V1 } from "./gamification-rules";
import { computeExpectedGamificationState } from "./gamification-reconstruction";
import { buildRelatedActionEconomyProofs } from "./economy-related-action-evidence";
import * as economyFactsModule from "./economy-facts";
import { buildEconomyFacts, ECONOMY_GLOBAL_FAMILIES } from "./economy-facts";
import { listQuizQuestionFormatIds } from "@/lib/learning/quiz/quiz-question-formats";

vi.mock("@/lib/actions/participation/organizers", () => ({
  loadCanonicalActionOrganizerIdsForAction: vi.fn(async (_supabase: unknown, actionId: string) =>
    actionId === "act-old" ? ["user-1"] : ["other-org"],
  ),
}));

vi.mock("@/lib/authz", () => ({
  getCurrentUserIdentity: vi.fn(async () => ({ userId: "user-1", role: "benevole", moderationAuthorized: false })),
}));

const canViewModerationMock = vi.fn(() => false);
vi.mock("./moderation-progression", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./moderation-progression")>();
  return {
    ...actual,
    canViewModerationProgression: () => canViewModerationMock(),
  };
});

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

  it("isolates prospective V3 calculation in legacy_v2 mode without masking active engine errors", async () => {
    const supabase = makeSupabaseMock(tables);
    const defaultFacts = await loadCurrentGamificationFacts(supabase, userId, { readOnlyAuthorization: true });

    expect(defaultFacts.economyV3).toBeUndefined();
    expect(defaultFacts.sourceFacts.some((f) => f.sourceTable === "economy_proofs")).toBe(false);
    expect(defaultFacts.preservedMechanicIds).toContain("learning");
    expect(defaultFacts.preservedMechanicIds).toContain("moderation");

    const spy = vi.spyOn(economyFactsModule, "buildEconomyFacts");
    try {
      const explicitLegacyFacts = await loadCurrentGamificationFacts(supabase, userId, {
        readOnlyAuthorization: true,
        economyTransition: { mode: "legacy_v2" },
      });
      expect(explicitLegacyFacts.economyV3).toBeUndefined();
      expect(spy).not.toHaveBeenCalled();

      const prospectiveFacts = await loadCurrentGamificationFacts(supabase, userId, {
        readOnlyAuthorization: true,
        economyTransition: { mode: "prospective_v3", boundaryOn: "2026-12-01" },
      });
      expect(prospectiveFacts.economyV3).toBeDefined();
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }

    // Active engine DB errors are never masked in legacy_v2 mode
    const failingActiveMock = {
      from: () => ({
        select: () => ({
          eq: () => ({
            order: () => ({
              range: async () => ({ data: null, count: 0, error: { message: "actions read failed" } }),
            }),
          }),
        }),
      }),
      rpc: async () => ({ data: null, error: { message: "counters read failed" } }),
    } as never;
    await expect(
      loadCurrentGamificationFacts(failingActiveMock, userId, { economyTransition: { mode: "legacy_v2" } }),
    ).rejects.toThrow();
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

    const expectedHistorical = computeExpectedGamificationState(userId, {
      userId,
      sourceFacts: prospectiveFacts.sourceFacts.filter((f) => f.sourceId === "act-old"),
    }, GAMIFICATION_RULES_V1).events[0]!;

    const persistedBefore = [
      {
        id: 1,
        event_type: expectedHistorical.eventType as "action_declare_validation",
        source_table: expectedHistorical.sourceTable,
        source_id: expectedHistorical.sourceId,
        status_phase: expectedHistorical.statusPhase,
        weight: expectedHistorical.weight,
        xp_base: expectedHistorical.xpBase,
        xp_awarded: expectedHistorical.xpAwarded,
        occurred_on: expectedHistorical.occurredOn,
        metadata: expectedHistorical.metadata,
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

  it("qualifies engagement proofs for non-organizer participant and external cartographer on someone else's action", async () => {
    const extTables = {
      ...tables,
      actions: [
        tables.actions[1]!, // act-new-other (owned/organized by other-org)
      ],
      action_organizers: [],
      action_participants: [
        { id: "part-ext-1", user_id: userId, action_id: "act-new-other", participation_status: "confirmed", joined_at: "2026-12-20T09:00:00Z", updated_at: "2026-12-20T12:00:00Z", participation_source: "manual" },
      ],
      action_geometry_contributions: [
        { id: "geo-ext-1", contributor_clerk_id: userId, action_id: "act-new-other", validation_state: "accepted", observed_at: "2026-12-20T11:30:00Z" },
      ],
      quiz_type_progress: listQuizQuestionFormatIds().map((question_type, idx) => ({
        id: `q-${idx + 1}`, user_id: userId, question_type, correct_count: 10, updated_at: "2026-12-20T12:00:00Z",
      })),
      trash_spotter_spots: [
        { id: "cz-1", user_id: userId, spot_type: "clean_place", status: "validated", latitude: 48.85, longitude: 2.35, notes: "Zone propre vérifiée", validated_at: "2026-12-10T12:00:00Z", cleaned_at: null },
      ],
    };

    const facts = await loadCurrentGamificationFacts(makeSupabaseMock(extTables), userId, {
      readOnlyAuthorization: true,
      economyTransition: { mode: "prospective_v3", boundaryOn: "2026-12-01" },
    });

    expect(facts.sourceFacts.some((f) => f.mechanicId === "engagement_milestone:terrain_cartographie")).toBe(true);
    expect(facts.sourceFacts.some((f) => f.mechanicId === "engagement_milestone:terrain_apprentissage")).toBe(true);
    expect(facts.sourceFacts.some((f) => f.mechanicId === "engagement_milestone:terrain_zones_propres")).toBe(true);
    expect(facts.economyV3?.facts.some((f) => f.mechanicId === "cartography" && f.sourceId === "cartography:base:act-new-other")).toBe(true);
  });

  it("excludes non-admissible related actions, deduplicates same-action proofs, retracts invalidated milestones, and fails on missing related actions", async () => {
    const nonAdmissibleVariants = [
      { status: "pending" },
      { action_phase: "pre_action" },
      { data_provenance: "demo" },
      { moderation_visibility: "hidden" },
    ];
    for (const override of nonAdmissibleVariants) {
      const badTables = {
        ...tables,
        actions: [{ ...tables.actions[1]!, ...override }],
        action_organizers: [],
        action_geometry_contributions: [
          { id: "geo-bad", contributor_clerk_id: userId, action_id: "act-new-other", validation_state: "accepted", observed_at: "2026-12-20T11:30:00Z" },
        ],
      };
      const facts = await loadCurrentGamificationFacts(makeSupabaseMock(badTables), userId, { readOnlyAuthorization: true });
      expect(facts.sourceFacts.some((f) => f.mechanicId === "engagement_milestone:terrain_cartographie")).toBe(false);
    }

    // Deduplication: two participation rows on the same external action produce a single terrain_cartographie milestone
    const dupTables = {
      ...tables,
      actions: [tables.actions[1]!],
      action_organizers: [],
      action_participants: [
        { id: "part-dup-1", user_id: userId, action_id: "act-new-other", participation_status: "confirmed", joined_at: "2026-12-20T09:00:00Z", updated_at: "2026-12-20T09:00:00Z", participation_source: "manual" },
        { id: "part-dup-2", user_id: userId, action_id: "act-new-other", participation_status: "confirmed", joined_at: "2026-12-20T10:00:00Z", updated_at: "2026-12-20T10:00:00Z", participation_source: "manual" },
      ],
      action_geometry_contributions: [
        { id: "geo-dup-1", contributor_clerk_id: userId, action_id: "act-new-other", validation_state: "accepted", observed_at: "2026-12-20T11:30:00Z" },
      ],
    };
    const dupFacts = await loadCurrentGamificationFacts(makeSupabaseMock(dupTables), userId, { readOnlyAuthorization: true });
    expect(dupFacts.sourceFacts.filter((f) => f.mechanicId === "engagement_milestone:terrain_cartographie")).toHaveLength(1);

    // Missing related action must throw in prospective_v3 rather than silently retract
    const missingTables = {
      ...tables,
      actions: [],
      action_organizers: [],
    };
    await expect(
      loadCurrentGamificationFacts(makeSupabaseMock(missingTables), userId, {
        economyTransition: { mode: "prospective_v3", boundaryOn: "2026-12-01" },
      }),
    ).rejects.toThrow("Missing related action");
  });

  it("handles collective spirit failure gracefully and awards contributeur_complet with mixed own and external proofs", async () => {
    const completeTables = {
      ...tables,
      action_geometry_contributions: [
        { id: "geo-ext-c", contributor_clerk_id: userId, action_id: "act-new-other", validation_state: "accepted", observed_at: "2026-12-20T11:30:00Z" },
      ],
      trash_spotter_spots: [
        { id: "cz-c", user_id: userId, spot_type: "clean_place", status: "validated", latitude: 48.85, longitude: 2.35, notes: "Zone propre vérifiée", validated_at: "2026-12-10T12:00:00Z", cleaned_at: null },
      ],
      quiz_type_progress: listQuizQuestionFormatIds().map((question_type, idx) => ({
        id: `qc-${idx}`, user_id: userId, question_type, correct_count: 10, updated_at: "2026-12-20T12:00:00Z",
      })),
      community_bug_reports: [
        { id: "fb-1", submitted_by_user_id: userId, report_type: "bug", qualification_status: "accepted", status: "resolved", created_at: "2026-12-20T12:00:00Z", qualification_decided_at: "2026-12-20T13:00:00Z" },
      ],
    };
    const baseMock = makeSupabaseMock(completeTables) as unknown as {
      from: (table: string) => unknown;
      rpc: (name: string, args?: unknown) => Promise<unknown>;
    };
    const failingCollectiveMock = {
      from: baseMock.from,
      rpc: async (name: string, args?: unknown) => {
        if (name === "list_collective_spirit_evidence") {
          return { data: null, error: { message: "collective unavailable" } };
        }
        return baseMock.rpc(name, args);
      },
    } as never;

    const facts = await loadCurrentGamificationFacts(failingCollectiveMock, userId, { readOnlyAuthorization: true });
    expect(facts.sourceFacts.some((f) => f.mechanicId === "engagement_milestone:contributeur_complet")).toBe(true);
    expect(facts.preservedMechanicIds).toContain("esprit_collectif");
  });

  it("builds moderationProofs from canonical resolved moderation cases when moderation is authorized", async () => {
    canViewModerationMock.mockReturnValue(true);
    try {
      const modTables = {
        ...tables,
        admin_operations_audit: [
          {
            id: 1,
            operation_id: "op-1",
            at: "2026-12-05T10:00:00Z",
            actor_user_id: userId,
            operation_type: "moderation",
            outcome: "success",
            target_id: "act-m-1",
            details: { entityType: "action", operation: "approve", previousValue: { status: "pending" }, targetStatus: "approved" },
          },
          {
            id: 2,
            operation_id: "op-2",
            at: "2026-12-06T10:00:00Z",
            actor_user_id: userId,
            operation_type: "moderation",
            outcome: "success",
            target_id: "act-m-2",
            details: { entityType: "action", operation: "correct_impact", reason: "Erreur de saisie confirmée" },
          },
          {
            id: 3,
            operation_id: "op-3",
            at: "2026-12-07T10:00:00Z",
            actor_user_id: userId,
            operation_type: "moderation",
            outcome: "success",
            target_id: "act-m-3",
            details: { operation: "admin_review_accept", decision: "accept", participantUserId: "other-user" },
          },
          {
            id: 4,
            operation_id: "op-4",
            at: "2026-12-08T10:00:00Z",
            actor_user_id: userId,
            operation_type: "moderation",
            outcome: "success",
            target_id: "spot-m-1",
            details: { entityType: "clean_place", previousValue: { status: "new" }, newValue: { status: "validated" } },
          },
        ],
      };
      const facts = await loadCurrentGamificationFacts(makeSupabaseMock(modTables), userId, {
        readOnlyAuthorization: true,
        economyTransition: { mode: "prospective_v3", boundaryOn: "2026-12-01" },
      });

      const modProgression = facts.economyV3?.progressions.find((p) => p.family === "moderation");
      expect(modProgression?.count).toBe(4);
      expect(modProgression?.reached).toContain(1);
      expect(facts.sourceFacts.some((f) => f.sourceTable === "economy_proofs" && f.mechanicId === "moderation" && f.eventType === "economy_tier_unlock")).toBe(true);
      expect(facts.sourceFacts.some((f) => f.eventType === "moderation_first_participation")).toBe(true);
      expect(facts.sourceFacts.some((f) => f.eventType === "moderation_first_impact_correction")).toBe(true);
      expect(facts.sourceFacts.some((f) => f.eventType === "moderation_multi_family")).toBe(true);
    } finally {
      canViewModerationMock.mockReturnValue(false);
    }
  });
});
