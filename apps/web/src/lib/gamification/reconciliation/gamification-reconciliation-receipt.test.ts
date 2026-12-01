import { describe, expect, it, vi } from "vitest";
import type { ExpectedGamificationState } from "../progression/gamification-reconstruction";
import type { GamificationReconciliationPlan } from "./gamification-reconciliation-plan";
import type { GamificationRulesV1 } from "../progression/gamification-rules";
import {
  buildGamificationReconciliationReceipt,
} from "./gamification-reconciliation-receipt";
import {
  loadPendingScientificImpactReceipt,
  persistGamificationReconciliationReceipt,
} from "./gamification-reconciliation-receipt-store";

function event(
  logicalId: string,
  xpAwarded: number,
  metadata: Record<string, unknown>,
) {
  return {
    logicalId,
    userId: "user-1",
    mechanicId: "mechanic-a",
    eventType: "action_declare_validation",
    category: "XP_PROGRESSION" as const,
    progressionId: typeof metadata.progressionId === "string" ? metadata.progressionId : null,
    milestoneId: null,
    sourceTable: "actions",
    sourceId: logicalId,
    statusPhase: "validated" as const,
    weight: 1,
    xpBase: xpAwarded,
    xpAwarded,
    occurredOn: "2026-09-28",
    threshold: typeof metadata.threshold === "number" ? metadata.threshold : null,
    metadata,
  };
}

function plan(overrides: Partial<GamificationReconciliationPlan> = {}): GamificationReconciliationPlan {
  const expectedEvent = event("user-1:expected", 2, {
    gamificationEngine: "CURRENT_RECONCILABLE",
    progressionId: "participation",
    badgeId: "badge-sapphire",
    threshold: 5,
    rulesVersion: "v2",
  });
  const currentEvent = {
    id: 10,
    event_type: expectedEvent.eventType as "action_declare_validation",
    source_table: expectedEvent.sourceTable,
    source_id: expectedEvent.sourceId,
    status_phase: expectedEvent.statusPhase,
    weight: 1,
    xp_base: 1,
    xp_awarded: 1,
    occurred_on: expectedEvent.occurredOn,
    metadata: {
      gamificationEngine: "CURRENT_RECONCILABLE",
      progressionId: "participation",
      badgeId: "badge-observer",
      threshold: 1,
      rulesVersion: "v1",
      logicalId: expectedEvent.logicalId,
    },
  };
  const persistedCurrent = {
    logicalId: expectedEvent.logicalId,
    sourceTable: expectedEvent.sourceTable,
    sourceId: expectedEvent.sourceId,
    eventType: expectedEvent.eventType,
    xpAwarded: 1,
    statusPhase: "validated" as const,
    metadata: currentEvent.metadata,
  };
  const rebuiltCurrent = {
    logicalId: expectedEvent.logicalId,
    sourceTable: expectedEvent.sourceTable,
    sourceId: expectedEvent.sourceId,
    eventType: expectedEvent.eventType,
    xpAwarded: 2,
    statusPhase: "validated" as const,
    metadata: expectedEvent.metadata,
  };
  return {
    userId: "user-1",
    rulesVersionBefore: "v1",
    rulesVersionAfter: "v2",
    rulesRevisionBefore: 1,
    rulesRevisionAfter: 2,
    xpBefore: 1,
    xpExpected: 2,
    xpDelta: 1,
    levelBefore: 1,
    levelAfter: 2,
    eventsToAdd: [],
    eventsToUpdate: [{
      id: 10,
      logicalId: expectedEvent.logicalId,
      sourceTable: expectedEvent.sourceTable,
      sourceId: expectedEvent.sourceId,
      eventType: expectedEvent.eventType,
      xpAwarded: 2,
      metadata: expectedEvent.metadata,
    }],
    eventsToRemove: [],
    badgesAdded: ["badge-sapphire"],
    badgesRemoved: ["badge-observer"],
    milestonesAdded: ["milestone-a"],
    milestonesRemoved: [],
    currentEventCountBefore: 1,
    legacyEventCountPreserved: 0,
    expected: {
      userId: "user-1",
      rulesVersion: "v2",
      rulesRevision: 2,
      events: [expectedEvent],
      expectedMilestones: [],
      expectedBadges: ["badge-sapphire"],
      progressionCounters: {},
      applicableMechanicIds: ["mechanic-a"],
      preservedMechanicIds: [],
    } satisfies ExpectedGamificationState,
    currentPersisted: [currentEvent],
    finalProjection: {
      legacyPreserved: [],
      currentPreserved: [],
      currentRebuilt: [rebuiltCurrent],
      eventsAfter: [rebuiltCurrent],
      eventsBefore: [persistedCurrent],
      xp: { total: 2, pending: 0, validated: 2 },
      badges: ["badge-sapphire"],
      milestones: ["milestone-a"],
    },
    ...overrides,
  };
}

function emptyPlan(): GamificationReconciliationPlan {
  const base = plan();
  return plan({
    xpBefore: 0,
    xpExpected: 0,
    xpDelta: 0,
    levelBefore: 1,
    levelAfter: 1,
    eventsToUpdate: [],
    currentPersisted: [],
    finalProjection: {
      legacyPreserved: [], currentPreserved: [], currentRebuilt: [], eventsAfter: [], eventsBefore: [],
      xp: { total: 0, pending: 0, validated: 0 }, badges: [], milestones: [],
    },
    expected: { ...base.expected, events: [], expectedBadges: [] },
    badgesAdded: [],
    badgesRemoved: [],
    milestonesAdded: [],
    milestonesRemoved: [],
  });
}

describe("GamificationReconciliationReceipt", () => {
  it("describes XP, level, progression, badge and milestone consequences", () => {
    const receipt = buildGamificationReconciliationReceipt(plan(), {
      occurredAt: "2026-09-28T10:00:00.000Z",
      reasonCategory: "rules_update",
    });

    expect(receipt).toMatchObject({
      userId: "user-1",
      previousRulesVersion: "v1",
      currentRulesVersion: "v2",
      occurredAt: "2026-09-28T10:00:00.000Z",
      xp: { before: 1, after: 2, delta: 1, gained: 1, removed: 0 },
      level: { before: 1, after: 2, changed: true, direction: "up" },
      eventChanges: { addedCount: 0, updatedCount: 1, removedCount: 0 },
      reasonCategory: "rules_update",
      hasUserVisibleChanges: true,
    });
    expect(receipt.progressions.changed[0]?.id).toBe("participation");
    expect(receipt.badges.unlocked).toEqual([{ id: "badge-sapphire", progressionId: "participation" }]);
    expect(receipt.badges.removed).toEqual([{ id: "badge-observer", progressionId: "participation" }]);
    expect(receipt.milestones.unlocked).toEqual([{ id: "milestone-a" }]);
  });

  it("reports an applicable new catalog mechanic even without XP or a badge", () => {
    const currentRules: GamificationRulesV1 = {
      version: "v2",
      rulesRevision: 2,
      mechanics: [{
        mechanicId: "mechanic-a",
        category: "XP_PROGRESSION",
        eventType: "action_declare_validation",
        progressionId: "participation",
        milestoneId: null,
        badgeId: null,
        sourceDomain: "actions",
        xpPolicy: { kind: "progression_paliers", rule: "common_current_scale" },
        awardPolicy: { kind: "none" },
        eligibility: { kind: "canonical_fact", factKey: "actions" },
        thresholds: [],
        introducedInRulesRevision: 2,
      }],
    };
    const base = plan({
      rulesRevisionBefore: 1,
      expected: {
        ...plan().expected,
        events: [],
        expectedMilestones: [],
        expectedBadges: [],
        applicableMechanicIds: ["mechanic-a"],
      },
      eventsToUpdate: [],
      eventsToRemove: [],
      xpExpected: 1,
      xpDelta: 0,
      badgesAdded: [],
      badgesRemoved: [],
      milestonesAdded: [],
      milestonesRemoved: [],
    });
    const receipt = buildGamificationReconciliationReceipt(base, { rules: currentRules });

    expect(receipt.catalogChanges).toEqual({
      newProgressionIds: ["participation"],
      newMilestoneIds: [],
      retiredMechanicIds: [],
    });
    expect(receipt.hasUserVisibleChanges).toBe(true);
  });

  it("marks XP removal and level down without inventing a positive delta", () => {
    const receipt = buildGamificationReconciliationReceipt(plan({
      xpBefore: 5,
      xpExpected: 2,
      xpDelta: -3,
      levelBefore: 3,
      levelAfter: 2,
      badgesAdded: [],
      badgesRemoved: ["badge-sapphire"],
      milestonesAdded: [],
      milestonesRemoved: ["milestone-a"],
    }));

    expect(receipt.xp).toMatchObject({ before: 5, after: 2, delta: -3, gained: 0, removed: 3 });
    expect(receipt.level.direction).toBe("down");
    expect(receipt.milestones.removed).toEqual([{ id: "milestone-a" }]);
  });

  it("does not request a user receipt for a zero-delta rebuild", () => {
    const empty = emptyPlan();
    const receipt = buildGamificationReconciliationReceipt(empty, { occurredAt: "2026-09-28T10:00:00.000Z" });
    expect(receipt.hasUserVisibleChanges).toBe(false);
  });

  it("persists only the owning user receipt and skips zero-delta inserts", async () => {
    const rows: Array<Record<string, unknown>> = [];
    const supabase = {
      from(table: string) {
        expect(table).toBe("app_notifications");
        return {
          insert(row: Record<string, unknown>) {
            rows.push(row);
            return Promise.resolve({ error: null });
          },
        };
      },
    } as never;
    const first = buildGamificationReconciliationReceipt(plan(), { occurredAt: "2026-09-28T10:00:00.000Z" });
    const second = buildGamificationReconciliationReceipt(plan({ userId: "user-2" }), { occurredAt: "2026-09-28T10:00:01.000Z" });

    await persistGamificationReconciliationReceipt(supabase, first);
    await persistGamificationReconciliationReceipt(supabase, second);
    await persistGamificationReconciliationReceipt(supabase, buildGamificationReconciliationReceipt(emptyPlan()));

    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.user_id)).toEqual(["user-1", "user-2"]);
  });

  it("finalizes a pending scientific intent instead of leaving a second receipt", async () => {
    const receipt = buildGamificationReconciliationReceipt(plan(), {
      reconciliationId: "scientific-impact-reconciliation|user-1|method-v2|fingerprint-1",
    });
    const scientificImpact = {
      methodVersion: "method-v2",
      sourceFingerprint: "fingerprint-1",
      eventsAdded: 1,
      eventsUpdated: 0,
      eventsRemoved: 0,
    };
    const finalReceipt = {
      ...receipt,
      scientificImpact,
      hasUserVisibleChanges: true,
    };
    const pendingPayload = {
      kind: "scientific_impact_reconciliation_pending",
      schemaVersion: 1,
      reconciliationId: receipt.reconciliationId,
      userId: "user-1",
      scientificImpact,
    };
    const updatedRows: Array<Record<string, unknown>> = [];
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      order: vi.fn(() => query),
      limit: vi.fn(async () => ({
        data: [{ id: "notification-1", payload: pendingPayload }],
        error: null,
      })),
    };
    const updateQuery = {
      eq: vi.fn(() => updateQuery),
      select: vi.fn(async () => ({
        data: [{ id: "notification-1" }],
        count: 1,
        error: null,
      })),
    };
    const supabase = {
      from: vi.fn(() => ({
        insert: vi.fn(async () => ({ error: { code: "23505", message: "duplicate" } })),
        select: vi.fn(() => query),
        update: vi.fn((row: Record<string, unknown>) => {
          updatedRows.push(row);
          return updateQuery;
        }),
      })),
    } as never;

    await persistGamificationReconciliationReceipt(supabase, finalReceipt);

    expect(updatedRows).toHaveLength(1);
    expect(updatedRows[0]?.payload).toMatchObject({
      kind: "gamification_reconciliation_receipt",
      reconciliationId: receipt.reconciliationId,
      receipt: { scientificImpact },
    });
    expect(updatedRows[0]).not.toHaveProperty("created_at");
    expect(updatedRows[0]).not.toHaveProperty("seen_at");
    expect(updatedRows[0]).not.toHaveProperty("acknowledged_at");
    expect(updateQuery.eq).toHaveBeenCalledWith(
      "payload->>kind",
      "scientific_impact_reconciliation_pending",
    );
  });

  it("reads a pending receipt under the legacy identity without rewriting its identity", async () => {
    const legacyId = "scientific-impact-reconciliation|user-1|method-v1|legacy-fingerprint";
    const requestedIds: string[] = [];
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn((field: string, value: string) => {
        if (field === "payload->>reconciliationId") requestedIds.push(value);
        return query;
      }),
      limit: vi.fn(async () => ({
        data: requestedIds.at(-1) === legacyId
          ? [{
              id: "notification-legacy",
              payload: {
                kind: "scientific_impact_reconciliation_pending",
                schemaVersion: 1,
                reconciliationId: legacyId,
                userId: "user-1",
                scientificImpact: {
                  methodVersion: "method-v1",
                  sourceFingerprint: "legacy-fingerprint",
                  eventsAdded: 1,
                  eventsUpdated: 0,
                  eventsRemoved: 0,
                },
              },
            }]
          : [],
        error: null,
      })),
    };
    const supabase = {
      from: vi.fn(() => ({ select: vi.fn(() => query) })),
    } as never;

    const result = await loadPendingScientificImpactReceipt(
      supabase,
      "user-1",
      "scientific-impact-reconciliation-v2|new-identity",
      [legacyId],
    );

    expect(result?.reconciliationId).toBe(legacyId);
    expect(requestedIds).toEqual([
      "scientific-impact-reconciliation-v2|new-identity",
      legacyId,
    ]);
  });

  it("re-reads a concurrent final winner when the conditional update affects zero rows", async () => {
    const receipt = buildGamificationReconciliationReceipt(plan(), {
      reconciliationId: "scientific-impact-reconciliation-v2|winner-race",
    });
    const scientificImpact = {
      methodVersion: "method-v2",
      sourceFingerprint: "fingerprint-race",
      eventsAdded: 1,
      eventsUpdated: 0,
      eventsRemoved: 0,
    };
    const finalReceipt = { ...receipt, scientificImpact, hasUserVisibleChanges: true };
    const pendingPayload = {
      kind: "scientific_impact_reconciliation_pending",
      schemaVersion: 1,
      reconciliationId: receipt.reconciliationId,
      userId: "user-1",
      scientificImpact,
    };
    const finalPayload = {
      kind: "gamification_reconciliation_receipt",
      schemaVersion: 2,
      reconciliationId: receipt.reconciliationId,
      receipt: finalReceipt,
    };
    let reads = 0;
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      limit: vi.fn(async () => ({
        data: [{ id: "notification-race", payload: reads++ === 0 ? pendingPayload : finalPayload }],
        error: null,
      })),
    };
    const updateQuery = {
      eq: vi.fn(() => updateQuery),
      select: vi.fn(async () => ({ data: [], count: 0, error: null })),
    };
    const supabase = {
      from: vi.fn(() => ({
        insert: vi.fn(async () => ({ error: { code: "23505", message: "duplicate" } })),
        select: vi.fn(() => query),
        update: vi.fn(() => updateQuery),
      })),
    } as never;

    await expect(persistGamificationReconciliationReceipt(supabase, finalReceipt)).resolves.toBeUndefined();
    expect(updateQuery.select).toHaveBeenCalledTimes(1);
  });

  it("refuses to finalize an incompatible pending scientific intent", async () => {
    const receipt = buildGamificationReconciliationReceipt(plan(), {
      reconciliationId: "scientific-impact-reconciliation-v2|incompatible",
    });
    const finalReceipt = {
      ...receipt,
      scientificImpact: {
        methodVersion: "method-v2",
        sourceFingerprint: "fingerprint-current",
        eventsAdded: 2,
        eventsUpdated: 0,
        eventsRemoved: 0,
      },
      hasUserVisibleChanges: true,
    };
    const pendingPayload = {
      kind: "scientific_impact_reconciliation_pending",
      schemaVersion: 1,
      reconciliationId: receipt.reconciliationId,
      userId: "user-1",
      scientificImpact: {
        methodVersion: "method-v2",
        sourceFingerprint: "fingerprint-old",
        eventsAdded: 1,
        eventsUpdated: 0,
        eventsRemoved: 0,
      },
    };
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      limit: vi.fn(async () => ({
        data: [{ id: "notification-incompatible", payload: pendingPayload }],
        error: null,
      })),
    };
    const update = vi.fn();
    const supabase = {
      from: vi.fn(() => ({
        insert: vi.fn(async () => ({ error: { code: "23505", message: "duplicate" } })),
        select: vi.fn(() => query),
        update,
      })),
    } as never;

    await expect(persistGamificationReconciliationReceipt(supabase, finalReceipt))
      .rejects.toThrow("ne correspond pas");
    expect(update).not.toHaveBeenCalled();
  });
});
