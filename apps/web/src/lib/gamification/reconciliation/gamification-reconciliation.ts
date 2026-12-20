import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCurrentGamificationFacts } from "../progression/gamification-facts-loader";
import { GAMIFICATION_RULES_V1, type GamificationRulesV1 } from "../progression/gamification-rules";
import { loadUserProgressionStats } from "../progression-data";
import { computePotentialLevel } from "../progression/progression-formulas";
import {
  computeExpectedGamificationState,
  type GamificationFacts,
} from "../progression/gamification-reconstruction";
import {
  buildGamificationReconciliationPlan,
  loadPersistedGamificationEvents,
  type GamificationReconciliationPlan,
  type GamificationReconciliationProfile,
  type PersistedGamificationEvent,
} from "./gamification-reconciliation-plan";
import {
  buildGamificationReconciliationReceipt,
  type GamificationReconciliationReasonCategory,
  type GamificationReconciliationReceipt,
} from "./gamification-reconciliation-receipt";
import {
  loadReconciliationProfile,
} from "./gamification-reconciliation-profile";
import { reconcileTerritorialLegendSnapshot } from "../territorial-legends/reconciliation";

export type GamificationReconciliationResult = {
  inserted: number;
  updated: number;
  removed: number;
  preservedLegacy: number;
  expectedEvents: number;
  expectedBadges: string[];
  plan: GamificationReconciliationPlan;
  receipt: GamificationReconciliationReceipt | null;
  /** True when the committed receipt still needs its idempotent daily notice. */
  dailyCelebrationPending: boolean;
};

class GamificationReconciliationConflictError extends Error {
  constructor() {
    super("La réconciliation XP a rencontré une révision concurrente et doit être rejouée.");
    this.name = "GamificationReconciliationConflictError";
  }
}

function persistedEventSnapshot(events: readonly PersistedGamificationEvent[]): Array<Record<string, unknown>> {
  return [...events]
    .sort((left, right) => Number(left.id) - Number(right.id))
    .map((event) => ({
      id: Number(event.id),
      event_type: event.event_type,
      source_table: event.source_table,
      source_id: event.source_id,
      status_phase: event.status_phase,
      weight: Number(event.weight),
      xp_base: Number(event.xp_base),
      xp_awarded: Number(event.xp_awarded),
      occurred_on: event.occurred_on,
      metadata: event.metadata ?? {},
    }));
}

function eventPayload(event: ReturnType<typeof computeExpectedGamificationState>["events"]) {
  return event.map((candidate) => ({
    event_type: candidate.eventType,
    source_table: candidate.sourceTable,
    source_id: candidate.sourceId,
    status_phase: candidate.statusPhase,
    weight: candidate.weight,
    xp_base: candidate.xpBase,
    xp_awarded: candidate.xpAwarded,
    occurred_on: candidate.occurredOn,
    metadata: candidate.metadata,
  }));
}

export function buildGamificationProfileUpdate(
  plan: GamificationReconciliationPlan,
): Record<string, number> {
  const totals = plan.finalProjection.xp;
  return {
    xp_total: totals.total,
    xp_pending: totals.pending,
    xp_validated: totals.validated,
    current_level: plan.levelAfter ?? 1,
    potential_level: computePotentialLevel(totals.validated),
    current_applied_rules_revision: plan.rulesRevisionAfter,
  };
}

function changedExpectedEvents(
  expected: ReturnType<typeof computeExpectedGamificationState>["events"],
  changes: GamificationReconciliationPlan["eventsToAdd"],
) {
  const ids = new Set(changes.map((change) => change.logicalId));
  return expected.filter((event) => ids.has(event.logicalId));
}

function buildReconciliationRpcInput(
  userId: string,
  persisted: readonly PersistedGamificationEvent[],
  plan: GamificationReconciliationPlan,
  receipt: GamificationReconciliationReceipt,
  profileBefore: GamificationReconciliationProfile | null,
  refreshProfile: boolean,
  persistReceipt: boolean,
) {
  const expectedByLogicalId = new Map(plan.expected.events.map((event) => [event.logicalId, event]));
  const updates = plan.eventsToUpdate.flatMap((change) => {
    const event = expectedByLogicalId.get(change.logicalId);
    if (!event || change.id === undefined) return [];
    return [{
      id: Number(change.id),
      event_type: event.eventType,
      source_table: event.sourceTable,
      source_id: event.sourceId,
      status_phase: event.statusPhase,
      weight: event.weight,
      xp_base: event.xpBase,
      xp_awarded: event.xpAwarded,
      occurred_on: event.occurredOn,
      metadata: event.metadata,
    }];
  });

  return {
    p_user_id: userId,
    p_expected_events: persistedEventSnapshot(persisted),
    p_events_to_add: eventPayload(changedExpectedEvents(plan.expected.events, plan.eventsToAdd)),
    p_events_to_update: updates,
    p_events_to_remove: plan.eventsToRemove
      .map((change) => Number(change.id))
      .filter((id) => Number.isSafeInteger(id)),
    p_expected_profile_updated_at: refreshProfile ? profileBefore?.updated_at ?? null : null,
    p_profile_update: refreshProfile ? buildGamificationProfileUpdate(plan) : null,
    p_receipt: persistReceipt && receipt.hasUserVisibleChanges ? receipt : null,
    // Proactive notices are emitted once per UTC day from the final receipt.
    // Keep level changes in the detailed receipt; do not create a second row.
    p_level_up: null,
  };
}

async function applyReconciliationTransaction(
  supabase: SupabaseClient,
  userId: string,
  persisted: readonly PersistedGamificationEvent[],
  plan: GamificationReconciliationPlan,
  receipt: GamificationReconciliationReceipt,
  profileBefore: GamificationReconciliationProfile | null,
  refreshProfile: boolean,
  persistReceipt: boolean,
): Promise<{ inserted: number; updated: number; removed: number }> {
  const response = await supabase.rpc("apply_gamification_reconciliation", {
    ...buildReconciliationRpcInput(
      userId,
      persisted,
      plan,
      receipt,
      profileBefore,
      refreshProfile,
      persistReceipt,
    ),
  });
  if (response.error) throw new Error(response.error.message);
  const result = response.data as { status?: string; inserted?: number; updated?: number; removed?: number } | null;
  if (result?.status === "conflict") throw new GamificationReconciliationConflictError();
  if (result?.status !== "applied") throw new Error("La RPC de réconciliation XP a renvoyé une réponse invalide.");
  return {
    inserted: Number(result.inserted ?? 0),
    updated: Number(result.updated ?? 0),
    removed: Number(result.removed ?? 0),
  };
}

async function prepareReconciliationAttempt(
  supabase: SupabaseClient,
  userId: string,
  rules: GamificationRulesV1,
  facts: GamificationFacts | undefined,
  refreshProfile: boolean,
  reasonCategory: GamificationReconciliationReasonCategory | undefined,
  reconciliationId: string | undefined,
  rebuildV3: boolean,
) {
  const canonicalFacts = facts ?? await loadCurrentGamificationFacts(supabase, userId, { readOnlyAuthorization: true });
  const expected = computeExpectedGamificationState(userId, canonicalFacts, rules);
  const [persisted, profileBefore, stats] = await Promise.all([
    loadPersistedGamificationEvents(supabase, userId),
    refreshProfile ? loadReconciliationProfile(supabase, userId) : Promise.resolve(null),
    refreshProfile ? loadUserProgressionStats(supabase, userId) : Promise.resolve(null),
  ]);
  const plan = buildGamificationReconciliationPlan({
    userId,
    rules,
    expected,
    persisted,
    profile: profileBefore,
    stats,
    ...(rebuildV3 ? { rebuildV3: canonicalFacts } : {}),
  });
  const receipt = buildGamificationReconciliationReceipt(plan, {
    reasonCategory,
    rules,
    ...(reconciliationId ? { reconciliationId } : {}),
  });
  return { canonicalFacts, expected, persisted, profileBefore, plan, receipt };
}

async function loadDailyCelebrationReceiptId(
  supabase: SupabaseClient,
  userId: string,
  reconciliationId: string,
): Promise<string> {
  const result = await supabase
    .from("app_notifications")
    .select("id")
    .eq("user_id", userId)
    .eq("type", "gamification_reconciliation")
    .eq("payload->>kind", "gamification_reconciliation_receipt")
    .eq("payload->>reconciliationId", reconciliationId)
    .limit(2);
  if (result.error) throw new Error(result.error.message);
  const rows = result.data ?? [];
  if (rows.length !== 1 || typeof rows[0]?.id !== "string") {
    throw new Error("Le reçu final de réconciliation est introuvable ou ambigu.");
  }
  return rows[0].id;
}

async function enqueueDailyCelebration(
  supabase: SupabaseClient,
  userId: string,
  receipt: GamificationReconciliationReceipt | null,
): Promise<void> {
  if (!receipt?.hasUserVisibleChanges || receipt.userId !== userId || receipt.reasonCategory !== "other") return;
  const receiptNotificationId = await loadDailyCelebrationReceiptId(supabase, userId, receipt.reconciliationId);
  const celebration = await supabase.rpc("enqueue_gamification_daily_celebration", {
    p_user_id: userId,
    p_receipt_notification_id: receiptNotificationId,
  });
  if (celebration.error) throw new Error(celebration.error.message);
}

/** Retries only the daily notice for an existing owner-scoped receipt. */
export async function retryGamificationDailyCelebration(
  supabase: SupabaseClient,
  userId: string,
  reconciliationId: string,
): Promise<void> {
  if (!userId || !reconciliationId) throw new Error("Identité de reçu invalide.");
  const receiptNotificationId = await loadDailyCelebrationReceiptId(supabase, userId, reconciliationId);
  const celebration = await supabase.rpc("enqueue_gamification_daily_celebration", {
    p_user_id: userId,
    p_receipt_notification_id: receiptNotificationId,
  });
  if (celebration.error) throw new Error(celebration.error.message);
}

async function reconcileAffectedTerritorialUsers(
  supabase: SupabaseClient,
  affectedUserIds: readonly string[],
  currentUserId: string,
  rules: GamificationRulesV1,
): Promise<void> {
  for (const affectedUserId of affectedUserIds) {
    if (affectedUserId === currentUserId) continue;
    await reconcileUserGamification(supabase, affectedUserId, {
      rules,
      reasonCategory: "other",
      reconcileTerritorialLegends: false,
    });
  }
}

/** Rebuilds CURRENT derived events from canonical facts; LEGACY rows are untouched. */
export async function reconcileUserGamification(
  supabase: SupabaseClient,
  userId: string,
  options: {
    facts?: GamificationFacts;
    rules?: GamificationRulesV1;
    refreshProfile?: boolean;
    persistReceipt?: boolean;
    reasonCategory?: GamificationReconciliationReasonCategory;
    reconcileTerritorialLegends?: boolean;
    rebuildV3?: boolean;
    beforeApply?: (plan: GamificationReconciliationPlan) => Promise<boolean | void>;
  } = {},
): Promise<GamificationReconciliationResult> {
  const rules = options.rules ?? GAMIFICATION_RULES_V1;
  const territorialSnapshot = !options.rebuildV3 && !options.facts && options.reconcileTerritorialLegends !== false
    ? await reconcileTerritorialLegendSnapshot(supabase)
    : null;
  const refreshProfile = options.rebuildV3 || options.refreshProfile !== false;
  let stableReconciliationId: string | undefined;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const prepared = await prepareReconciliationAttempt(
      supabase,
      userId,
      rules,
      options.facts,
      refreshProfile,
      options.reasonCategory,
      stableReconciliationId,
      options.rebuildV3 === true,
    );
    const { persisted, profileBefore, plan, receipt } = prepared;
    stableReconciliationId ??= receipt.reconciliationId;
    const profileUpdate = buildGamificationProfileUpdate(plan);
    const profileChanged = !options.rebuildV3 || !profileBefore ||
      Object.entries(profileUpdate).some(([key, value]) => profileBefore[key as keyof typeof profileBefore] !== value);

    try {
      if (await options.beforeApply?.(plan) === false) {
        return {
          inserted: 0, updated: 0, removed: 0,
          preservedLegacy: plan.legacyEventCountPreserved,
          expectedEvents: plan.finalProjection.currentRebuilt.length,
          expectedBadges: plan.finalProjection.badges,
          plan, receipt: null, dailyCelebrationPending: false,
        };
      }
      const applied = await applyReconciliationTransaction(
        supabase,
        userId,
        persisted,
        plan,
        receipt,
        profileBefore,
        refreshProfile && profileChanged,
        !options.rebuildV3 && options.persistReceipt !== false,
      );

      if (territorialSnapshot) {
        await reconcileAffectedTerritorialUsers(supabase, territorialSnapshot.affectedUserIds, userId, rules);
      }

      let dailyCelebrationPending = false;
      if (!options.rebuildV3 && options.persistReceipt !== false && receipt.hasUserVisibleChanges) {
        try {
          await enqueueDailyCelebration(supabase, userId, receipt);
        } catch {
          // The reconciliation transaction has already committed. Keep its result
          // successful and expose the persisted receipt as the retry handle.
          dailyCelebrationPending = true;
        }
      }

      return {
        ...applied,
        preservedLegacy: plan.legacyEventCountPreserved,
        expectedEvents: plan.finalProjection.currentRebuilt.length,
        expectedBadges: plan.finalProjection.badges,
        plan,
        receipt: !options.rebuildV3 && options.persistReceipt !== false && receipt.hasUserVisibleChanges ? receipt : null,
        dailyCelebrationPending,
      };
    } catch (error) {
      if (!(error instanceof GamificationReconciliationConflictError) || attempt === 2) throw error;
    }
  }

  throw new Error("La réconciliation XP n'a pas pu converger après trois tentatives.");
}
