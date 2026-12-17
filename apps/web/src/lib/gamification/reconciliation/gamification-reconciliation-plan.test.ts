import { describe, expect, it } from "vitest";
import {
  buildEconomyPolicyComparison,
  buildEconomyTransitionDryRun,
  buildGamificationReconciliationPlan,
  summarizeEconomyComparisonAggregate,
} from "./gamification-reconciliation-plan";
import { buildGamificationReconciliationReceipt } from "./gamification-reconciliation-receipt";
import { buildGamificationProfileUpdate } from "./gamification-reconciliation";
import {
  computeExpectedGamificationState,
  type GamificationFacts,
} from "../progression/gamification-reconstruction";
import { facts, rules } from "../__tests__/reconciliation-fixtures";

function persisted(version: string, xpAwarded: number) {
  return [{
    id: 1,
    event_type: "action_declare_validation" as const,
    source_table: "actions",
    source_id: "action-1",
    status_phase: "validated" as const,
    weight: 1,
    xp_base: xpAwarded,
    xp_awarded: xpAwarded,
    occurred_on: "2026-09-28",
    metadata: {
      gamificationEngine: "CURRENT_RECONCILABLE",
      rulesVersion: version,
      mechanicId: "mechanic-a",
      milestoneId: "milestone-a",
      badgeId: "badge-a",
      logicalId: "user-1:mechanic-a:actions:action-1::validated",
    },
  }];
}

describe("gamification reconciliation plan", () => {
  it("previews a rule amount change without mutating the persisted event", () => {
    const currentRules = rules("v2", "XP_MILESTONE", 2);
    const expected = computeExpectedGamificationState("user-1", facts, currentRules);
    const plan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected,
      persisted: persisted("v1", 1),
    });

    expect(plan.rulesVersionBefore).toBe("v1");
    expect(plan.rulesVersionAfter).toBe("v2");
    expect(plan.xpBefore).toBe(1);
    expect(plan.xpExpected).toBe(2);
    expect(plan.xpDelta).toBe(1);
    expect(plan.eventsToUpdate).toHaveLength(1);
    expect(plan.eventsToAdd).toHaveLength(0);
    expect(plan.eventsToRemove).toHaveLength(0);
  });

  it("previews removal of CURRENT XP while retaining the legacy row", () => {
    const currentRules = rules("v4", "NON_GAMIFIED");
    const legacy = {
      id: 99,
      event_type: "sensitive_zone_milestone" as const,
      source_table: "sensitive_zone_progression",
      source_id: "legacy-1",
      status_phase: "validated" as const,
      weight: 1,
      xp_base: 4,
      xp_awarded: 4,
      occurred_on: "2025-01-01",
      metadata: {},
    };
    const plan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected: computeExpectedGamificationState("user-1", facts, currentRules),
      persisted: [...persisted("v3", 2), legacy],
    });

    expect(plan.xpBefore).toBe(6);
    expect(plan.xpExpected).toBe(4);
    expect(plan.xpDelta).toBe(-2);
    expect(plan.eventsToRemove).toHaveLength(1);
    expect(plan.legacyEventCountPreserved).toBe(1);
    expect(plan.badgesRemoved).toEqual(["badge-a"]);
    expect(plan.milestonesRemoved).toEqual(["milestone-a"]);
  });

  it("preserves persisted rights and revision for an unavailable evidence family", () => {
    const currentRules = rules("v2", "XP_MILESTONE", 2);
    const preservedFacts: GamificationFacts = {
      ...facts,
      preservedMechanicIds: ["mechanic-a"],
    };
    const plan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected: computeExpectedGamificationState("user-1", preservedFacts, currentRules),
      persisted: persisted("v1", 1),
      profile: { xp_total: 1, xp_validated: 1, current_level: 1, potential_level: 1, current_applied_rules_revision: 1 },
    });

    expect(plan.xpExpected).toBe(1);
    expect(plan.xpDelta).toBe(0);
    expect(plan.eventsToAdd).toEqual([]);
    expect(plan.eventsToUpdate).toEqual([]);
    expect(plan.eventsToRemove).toEqual([]);
    expect(plan.rulesRevisionAfter).toBe(1);
    expect(plan.badgesRemoved).toEqual([]);
    expect(plan.milestonesRemoved).toEqual([]);
  });

  it("keeps LEGACY and CURRENT preserved events disjoint when they share a mechanic", () => {
    const currentRules = rules("v2", "XP_MILESTONE", 2);
    const legacy = {
      ...persisted("legacy-v0", 4)[0]!,
      id: 99,
      source_table: "historical_progression",
      source_id: "old-credit",
      metadata: { mechanicId: "mechanic-a", badgeId: "legacy-badge" },
    };
    const plan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected: computeExpectedGamificationState("user-1", {
        ...facts,
        preservedMechanicIds: ["mechanic-a"],
      }, currentRules),
      persisted: [...persisted("v1", 3), legacy],
      profile: { xp_total: 7, xp_validated: 7, current_level: 1, potential_level: 1, current_applied_rules_revision: 1 },
    });

    expect(plan.finalProjection.legacyPreserved).toHaveLength(1);
    expect(plan.finalProjection.currentPreserved).toHaveLength(1);
    expect(plan.finalProjection.currentRebuilt).toEqual([]);
    expect(plan.finalProjection.xp).toEqual({ total: 7, pending: 0, validated: 7 });
    expect(plan.xpExpected).toBe(7);
    expect(plan.rulesRevisionAfter).toBe(1);
  });

  it("does not project badges or milestones from facts whose family is preserved without persisted proof", () => {
    const currentRules = rules("v2", "XP_MILESTONE", 2);
    const preservedFacts = { ...facts, preservedMechanicIds: ["mechanic-a"] };
    const plan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected: computeExpectedGamificationState("user-1", preservedFacts, currentRules),
      persisted: [],
      profile: { xp_total: 0, xp_validated: 0, current_level: 1, potential_level: 1, current_applied_rules_revision: 4 },
    });
    const receipt = buildGamificationReconciliationReceipt(plan, { rules: currentRules });

    expect(plan.expected.expectedBadges).toContain("badge-a");
    expect(plan.finalProjection.currentRebuilt).toEqual([]);
    expect(plan.finalProjection.badges).toEqual([]);
    expect(plan.finalProjection.milestones).toEqual([]);
    expect(plan.badgesAdded).toEqual([]);
    expect(plan.milestonesAdded).toEqual([]);
    expect(plan.rulesRevisionAfter).toBe(4);
    expect(receipt.badges.unlocked).toEqual([]);
    expect(receipt.milestones.unlocked).toEqual([]);
    expect(receipt.hasUserVisibleChanges).toBe(false);
  });

  it("retains positive CURRENT XP exactly once and produces an idempotent preserved projection", () => {
    const currentRules = rules("v2", "XP_MILESTONE", 2);
    const preservedFacts = { ...facts, preservedMechanicIds: ["mechanic-a"] };
    const expected = computeExpectedGamificationState("user-1", preservedFacts, currentRules);
    const current = persisted("v1", 3);
    const makePlan = () => buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected,
      persisted: current,
      profile: { xp_total: 3, xp_validated: 3, current_level: 1, potential_level: 1, current_applied_rules_revision: 1 },
    });
    const first = makePlan();
    const second = makePlan();
    const receipt = buildGamificationReconciliationReceipt(first, { rules: currentRules });

    expect(first.finalProjection.xp).toEqual({ total: 3, pending: 0, validated: 3 });
    expect(first.finalProjection.currentPreserved).toHaveLength(1);
    expect(first.finalProjection.currentRebuilt).toEqual([]);
    expect(first.xpDelta).toBe(0);
    expect(first.eventsToAdd).toEqual([]);
    expect(first.eventsToUpdate).toEqual([]);
    expect(first.eventsToRemove).toEqual([]);
    expect(first.finalProjection).toEqual(second.finalProjection);
    expect(receipt.xp).toMatchObject({ before: 3, after: 3, delta: 0 });
    expect(buildGamificationProfileUpdate(first)).toMatchObject({ xp_total: receipt.xp.after, xp_validated: receipt.xp.after });
    expect(receipt.badges.unlocked).toEqual([]);
    expect(receipt.hasUserVisibleChanges).toBe(false);
  });

  it("returns a zero diff for a user without facts or persisted events", () => {
    const currentRules = rules("v1", "XP_MILESTONE");
    const emptyFacts: GamificationFacts = { userId: "empty-user", sourceFacts: [] };
    const plan = buildGamificationReconciliationPlan({
      userId: "empty-user",
      rules: currentRules,
      expected: computeExpectedGamificationState("empty-user", emptyFacts, currentRules),
      persisted: [],
    });

    expect(plan.xpDelta).toBe(0);
    expect(plan.eventsToAdd).toEqual([]);
    expect(plan.eventsToUpdate).toEqual([]);
    expect(plan.eventsToRemove).toEqual([]);
    expect(plan.levelBefore).toBe(1);
    expect(plan.levelAfter).toBe(1);
  });

  it("adds missing CURRENT events and preserves a mixed legacy/current version inventory", () => {
    const currentRules = rules("v2", "XP_MILESTONE", 2);
    const expected = computeExpectedGamificationState("user-1", facts, currentRules);
    const plan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected,
      persisted: [
        ...persisted("v1", 1),
        {
          ...persisted("v0", 1)[0],
          id: 2,
          metadata: { rulesVersion: "v0", gamificationEngine: "CURRENT_RECONCILABLE", logicalId: "unrelated-current" },
        },
      ],
      profile: { xp_total: 2, xp_validated: 2, current_level: 1, potential_level: 1, current_applied_rules_revision: 1 },
      stats: null,
    });

    expect(plan.rulesVersionBefore).toBe("mixed");
    expect(plan.eventsToAdd).toHaveLength(0);
    expect(plan.eventsToRemove.map((event) => event.logicalId)).toContain("unrelated-current");
    expect(plan.levelBefore).toBe(1);
    expect(plan.levelAfter).toBe(1);
  });

  it("removes duplicate identities deterministically and exposes badge/milestone additions", () => {
    const currentRules = rules("v5", "XP_MILESTONE", 1);
    const expected = computeExpectedGamificationState("user-1", facts, currentRules);
    const existing = persisted("v5", 1)[0];
    const duplicate = { ...existing, id: 77 };
    const emptyPlan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected,
      persisted: [],
      stats: null,
    });
    expect(emptyPlan.eventsToAdd).toHaveLength(1);
    expect(emptyPlan.badgesAdded).toEqual(["badge-a"]);
    expect(emptyPlan.milestonesAdded).toEqual(["milestone-a"]);

    const duplicatePlan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected,
      persisted: [existing, duplicate],
      profile: null,
      stats: null,
    });
    expect(duplicatePlan.eventsToRemove).toHaveLength(1);
    expect(duplicatePlan.eventsToRemove[0]?.id).toBe(77);
  });

  it("handles opaque metadata, stale fields and nullable profile levels without losing CURRENT ownership", () => {
    const currentRules = rules("v6", "XP_MILESTONE", 1);
    const expected = computeExpectedGamificationState("user-1", facts, currentRules);
    const first = expected.events[0]!;
    const stale = {
      ...persisted("legacy-version", 0)[0],
      id: 5,
      event_type: first.eventType as "action_declare_validation",
      source_table: first.sourceTable,
      source_id: first.sourceId,
      occurred_on: "2020-01-01",
      xp_base: 0,
      xp_awarded: 0,
      metadata: {
        ...first.metadata,
        logicalId: first.logicalId,
        rulesVersion: undefined,
        badgeId: "badge-a",
        milestoneId: undefined,
      },
    };
    const legacyOpaque = {
      ...stale,
      id: 6,
      event_type: "sensitive_zone_milestone" as const,
      source_table: "sensitive_zone_progression",
      source_id: "legacy",
      metadata: ["opaque"],
    };
    const plan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected,
      persisted: [stale, legacyOpaque],
      profile: {
        xp_total: null,
        xp_validated: null,
        current_level: null,
        potential_level: null,
      },
    });

    expect(plan.rulesVersionBefore).toBe(null);
    expect(plan.eventsToUpdate).toHaveLength(1);
    expect(plan.eventsToUpdate[0]?.id).toBe(5);
    expect(plan.legacyEventCountPreserved).toBe(1);
    expect(plan.levelBefore).toBe(1);
    expect(plan.levelAfter).toBe(1);
    expect(plan.badgesRemoved).toEqual([]);
    expect(plan.milestonesRemoved).toEqual([]);
  });

  it("computes preserved, retracted, and updated historical events from finalProjection in buildEconomyTransitionDryRun", () => {
    const currentRules = rules("v3", "XP_MILESTONE", 2);
    const unchangedExpected = computeExpectedGamificationState("user-1", facts, currentRules).events[0]!;
    const persistedEvents = [
      // Unchanged historical event (preserved)
      {
        id: 1,
        event_type: unchangedExpected.eventType as "action_declare_validation",
        source_table: unchangedExpected.sourceTable,
        source_id: unchangedExpected.sourceId,
        status_phase: unchangedExpected.statusPhase,
        weight: unchangedExpected.weight,
        xp_base: unchangedExpected.xpBase,
        xp_awarded: unchangedExpected.xpAwarded,
        occurred_on: unchangedExpected.occurredOn,
        metadata: unchangedExpected.metadata,
      },
      // Retracted historical event (removed because action-retracted is no longer in prospectiveFacts)
      {
        id: 2,
        event_type: "action_declare_validation" as const,
        source_table: "actions",
        source_id: "action-retracted",
        status_phase: "validated" as const,
        weight: 1,
        xp_base: 2,
        xp_awarded: 2,
        occurred_on: "2026-10-05",
        metadata: {
          gamificationEngine: "CURRENT_RECONCILABLE",
          rulesVersion: "v3",
          mechanicId: "mechanic-a",
          logicalId: "user-1:mechanic-a:actions:action-retracted::validated",
        },
      },
      // Updated historical event (date changed / amount changed)
      {
        id: 3,
        event_type: "action_declare_validation" as const,
        source_table: "actions",
        source_id: "action-updated",
        status_phase: "validated" as const,
        weight: 1,
        xp_base: 1,
        xp_awarded: 1,
        occurred_on: "2026-10-10",
        metadata: {
          gamificationEngine: "CURRENT_RECONCILABLE",
          rulesVersion: "v2",
          mechanicId: "mechanic-a",
          logicalId: "user-1:mechanic-a:actions:action-updated::validated",
        },
      },
    ];

    const prospectiveFacts: GamificationFacts = {
      userId: "user-1",
      sourceFacts: [
        ...facts.sourceFacts,
        {
          mechanicId: "mechanic-a",
          eventType: "action_declare_validation",
          sourceTable: "actions",
          sourceId: "action-updated",
          occurredOn: "2026-10-12",
          statusPhase: "validated",
        },
      ],
    };

    const dryRun = buildEconomyTransitionDryRun({
      userId: "user-1",
      boundaryOn: "2026-12-01",
      policyVersion: "engagement-economy-v3",
      rules: currentRules,
      prospectiveFacts,
      persisted: persistedEvents,
    });

    expect(dryRun.mutated).toBe(false);
    expect(dryRun.eventsPreservedCount).toBe(1);
    expect(dryRun.eventsRetractedBeforeBoundaryCount).toBe(1);
    expect(dryRun.eventsUpdatedBeforeBoundaryCount).toBe(1);
    expect(dryRun.eventsRemoved.map((e) => e.id)).toEqual([2]);
    expect(dryRun.eventsUpdated.map((e) => e.id)).toEqual([3]);

    const v2Plan = buildGamificationReconciliationPlan({
      userId: "user-1",
      rules: currentRules,
      expected: computeExpectedGamificationState("user-1", facts, currentRules),
      persisted: persistedEvents,
    });
    const comparison = buildEconomyPolicyComparison({ v2Plan, v3DryRun: dryRun });
    expect(comparison.v3.eventsPreservedCount).toBe(1);
    expect(comparison.v3.eventsRetractedBeforeBoundaryCount).toBe(1);
    expect(comparison.v3.eventsUpdatedBeforeBoundaryCount).toBe(1);
    expect(comparison.deltaV2ToV3.xpDelta).toBe(dryRun.xpAfter - v2Plan.xpExpected);

    const aggregate = summarizeEconomyComparisonAggregate([comparison], 0);
    expect(aggregate.accountsInspected).toBe(1);
    expect(aggregate.totalEventsPreservedBeforeBoundary).toBe(1);
    expect(aggregate.totalEventsRetractedBeforeBoundary).toBe(1);
    expect(aggregate.totalEventsUpdatedBeforeBoundary).toBe(1);
    expect(aggregate.mutated).toBe(false);
    expect(JSON.stringify(aggregate)).not.toContain("user-1");
  });
});
