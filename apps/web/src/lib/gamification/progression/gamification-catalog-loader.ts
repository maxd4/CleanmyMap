import type { SupabaseClient } from "@supabase/supabase-js";
import { getCurrentUserIdentity } from "@/lib/authz";
import { loadCurrentGamificationFacts } from "./gamification-facts-loader";
import { loadReferralSummary } from "../referrals/referrals";
import { loadQuizLearningProgression } from "./quiz-learning-progression";
import {
  canViewModerationProgression,
} from "./moderation-progression";
import { buildCurrentMilestones, type MilestoneEvent } from "./milestones";
import {
  buildGamificationCatalog,
  milestoneFactsFromStates,
  type GamificationCatalogItem,
} from "./gamification-catalog";
import type {
  CurrentInfiniteProgressionId,
  ProgressionEventType,
  ProgressionStatusPhase,
} from "./progression-types";
import {
  loadGamificationLedgerEvents,
  type GamificationLedgerEvent,
} from "./gamification-summary-loader";

import {
  BASE_CURRENT_PROGRESSION_IDS,
  buildEconomyProgressionFacts,
  buildLearningCatalogFact,
  type EconomyProgressionProjection,
} from "./gamification-catalog-progression-facts";

type CatalogProgressionEvent = MilestoneEvent & { source_table: string };

type GamificationCatalogOptions = {
  progressionEvents?: Promise<readonly GamificationLedgerEvent[]>;
  rulesMigrationState?: GamificationRulesMigrationState | Promise<GamificationRulesMigrationState>;
  economyV3?: Promise<EconomyProgressionProjection | undefined> | EconomyProgressionProjection;
};

type CatalogLoadedData = {
  learning: Awaited<ReturnType<typeof loadQuizLearningProgression>>;
  referral: Awaited<ReturnType<typeof loadReferralSummary>>;
  eventsResult: readonly GamificationLedgerEvent[];
  identity: Awaited<ReturnType<typeof getCurrentUserIdentity>>;
  rulesMigrationState: GamificationRulesMigrationState;
  economyV3: EconomyProgressionProjection;
};

export type GamificationRulesMigrationState = {
  currentAppliedRulesRevision: number | null;
  lastAcknowledgedRulesRevision: number | null;
};

function asMilestoneEvents(rows: unknown): CatalogProgressionEvent[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter((row): row is CatalogProgressionEvent => {
    if (!row || typeof row !== "object") return false;
    const value = row as Partial<CatalogProgressionEvent>;
    return (
      typeof value.event_type === "string" &&
      typeof value.status_phase === "string" &&
      typeof value.source_id === "string" &&
      typeof value.source_table === "string"
    );
  });
}

async function loadCatalogDependencies(
  supabase: SupabaseClient, userId: string, options?: GamificationCatalogOptions,
): Promise<CatalogLoadedData> {
  const [learning, referral, eventsResult, identity, rulesMigrationState, economyV3] = await Promise.all([
    loadQuizLearningProgression(supabase, userId),
    loadReferralSummary(supabase, userId),
    options?.progressionEvents ?? loadGamificationLedgerEvents(supabase, userId),
    getCurrentUserIdentity({ userId }).catch(() => null),
    options?.rulesMigrationState ?? loadGamificationRulesMigrationState(supabase, userId),
    options?.economyV3 ?? loadCurrentGamificationFacts(supabase, userId).then((facts) => facts.economyV3),
  ]);
  if (!economyV3) throw new Error("Missing canonical economy projection");
  return { learning, referral, eventsResult, identity, rulesMigrationState, economyV3 };
}

function buildCatalogBaseState(
  data: CatalogLoadedData,
  moderationApplicable: boolean,
) {
  const events = asMilestoneEvents(data.eventsResult).map((event) => ({
    event_type: event.event_type as ProgressionEventType,
    status_phase: event.status_phase as ProgressionStatusPhase,
    source_id: event.source_id,
    xp_awarded: Number(event.xp_awarded) || 0,
    occurred_on: event.occurred_on ?? null,
    metadata: event.metadata ?? null,
  }));
  const milestones = buildCurrentMilestones({
    completeActionsCount: data.economyV3.progressions.find((row) => row.family === "organisation")?.count ?? 0,
    events,
  });
  const economyProjection = moderationApplicable ? data.economyV3 : {
    progressions: data.economyV3.progressions.filter((row) => row.family !== "moderation"),
  };
  const progressionFacts: ReturnType<typeof buildEconomyProgressionFacts> = {
    ...buildEconomyProgressionFacts(economyProjection),
    learning: buildLearningCatalogFact(data.learning),
  };
  return { milestones, progressionFacts };
}

export async function loadGamificationRulesMigrationState(
  supabase: SupabaseClient,
  userId: string,
): Promise<GamificationRulesMigrationState> {
  const result = await supabase
    .from("progression_profiles")
    .select("current_applied_rules_revision, last_acknowledged_rules_revision")
    .eq("user_id", userId)
    .maybeSingle();
  if (result.error) throw new Error(result.error.message);
  const row = result.data as {
    current_applied_rules_revision?: number | null;
    last_acknowledged_rules_revision?: number | null;
  } | null;
  const current = Number(row?.current_applied_rules_revision);
  const acknowledged = Number(row?.last_acknowledged_rules_revision);
  const currentAppliedRulesRevision = Number.isFinite(current) && current >= 0
    ? Math.trunc(current)
    : 0;
  return {
    currentAppliedRulesRevision,
    lastAcknowledgedRulesRevision: Number.isFinite(acknowledged) && acknowledged >= 0
      ? Math.min(Math.trunc(acknowledged), currentAppliedRulesRevision)
      : 0,
  };
}

export async function loadGamificationCatalog(
  supabase: SupabaseClient,
  userId: string,
  options?: GamificationCatalogOptions,
): Promise<GamificationCatalogItem[]> {
  const loaded = await loadCatalogDependencies(supabase, userId, options);
  const { referral, identity, rulesMigrationState } = loaded;
  const moderationApplicable = canViewModerationProgression(identity, userId);
  const { milestones, progressionFacts } = buildCatalogBaseState(loaded, moderationApplicable);

  const applicableProgressionIds: readonly CurrentInfiniteProgressionId[] = moderationApplicable
    ? [...BASE_CURRENT_PROGRESSION_IDS, "moderation"]
    : BASE_CURRENT_PROGRESSION_IDS;
  const applicableMilestoneIds = moderationApplicable
    ? milestones.map((milestone) => milestone.id)
    : milestones
        .filter((milestone) => milestone.visibility !== "authorized_moderation")
        .map((milestone) => milestone.id);

  return buildGamificationCatalog({
    progressions: progressionFacts,
    milestones: milestoneFactsFromStates(milestones, referral),
    applicableProgressionIds,
    applicableMilestoneIds,
    currentAppliedRulesRevision: rulesMigrationState.currentAppliedRulesRevision,
    lastAcknowledgedRulesRevision: rulesMigrationState.lastAcknowledgedRulesRevision,
  });
}
