import { isCurrentActionValidated } from "./action-milestones";
import { computeActionBalanceSummary } from "./action-balance-calculation";
import { isActionRealAndVisible, isRelatedActionEligible } from "./economy-related-action-evidence";
import { collectTerrainMonths } from "./economy-facts";
import { dateOf } from "./gamification-fact-builders";
import { collectEligibleCleanZoneSources, type CleanZoneCanonicalRow } from "./clean-zones";
import {
  BASE_CURRENT_PROGRESSION_IDS,
  buildEconomyProgressionFacts,
  projectEconomyCounts,
  buildLearningCatalogFact,
} from "./gamification-catalog-progression-facts";
import { buildGamificationCatalog, milestoneFactsFromStates } from "./gamification-catalog";
import { countCurrentLeaderboardBadges, type CurrentLeaderboardBadgeCounts } from "./leaderboard-badges";
import { buildCurrentMilestones, type MilestoneEvent } from "./milestones";
import { CURRENT_MILESTONES } from "./current-milestones";
import { buildQuizLearningProgressionSummary, type QuizLearningProgressRow } from "./quiz-learning-progression";
import { gamificationEventRegistry } from "./gamification-registry";
import { buildProductFeedbackFacts } from "./gamification-feedback-facts";
import type { ActionRow, ProgressionEventType, ProgressionStatusPhase } from "./progression-types";

export type LeaderboardEventRow = {
  user_id?: string | null;
  event_type?: string | null;
  source_table?: string | null;
  source_id?: string | null;
  status_phase?: string | null;
  xp_awarded?: number | string | null;
  occurred_on?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type ParticipantRow = { user_id?: string | null; action_id?: string | null; participation_status?: string | null };
export type VisitedPlaceRow = { user_id?: string | null; place_label?: string | null };
export type FormRow = {
  action_id?: string | null;
  status?: string | null;
  validated_by_admin?: boolean | null;
  is_duplicate?: boolean | null;
  is_deleted?: boolean | null;
  is_test?: boolean | null;
};
export type CleanPlaceRow = CleanZoneCanonicalRow & { user_id?: string | null; spot_type?: string | null };
export type GeometryContributionRow = {
  contributor_clerk_id?: string | null;
  action_id?: string | null;
  validation_state?: string | null;
};
export type ProductFeedbackRow = {
  submitted_by_user_id?: string | null;
  id?: string | null;
  created_at?: string | null;
  qualification_decided_at?: string | null;
  qualification_status?: string | null;
  report_type?: string | null;
};

type BadgeCountContext = {
  eventsByUser: Map<string, LeaderboardEventRow[]>;
  participantsByUser: Map<string, ParticipantRow[]>;
  visitedByUser: Map<string, VisitedPlaceRow[]>;
  quizByUser: Map<string, QuizLearningProgressRow[]>;
  cleanPlacesByUser: Map<string, CleanPlaceRow[]>;
  rowsByUser: Map<string, ActionRow[]>;
  geometryContributionsByUser: Map<string, GeometryContributionRow[]>;
  feedbackByUser: Map<string, ProductFeedbackRow[]>;
  actionsById: ReadonlyMap<string, ActionRow>;
  organizedIdsByUser: ReadonlyMap<string, ReadonlySet<string>>;
};

function asMilestoneEvents(rows: readonly LeaderboardEventRow[]): MilestoneEvent[] {
  const registry = gamificationEventRegistry();
  return rows.flatMap((row) => {
    const eventType = row.event_type as ProgressionEventType | undefined;
    if (!eventType || !registry[eventType] || !row.source_id || !row.source_table || !row.status_phase) return [];
    if (registry[eventType].classification !== "milestone") return [];
    return [{
      event_type: eventType,
      status_phase: row.status_phase as ProgressionStatusPhase,
      source_id: row.source_id,
      xp_awarded: Number(row.xp_awarded) || 0,
      occurred_on: row.occurred_on ?? null,
      metadata: row.metadata ?? null,
    }];
  });
}

export function buildBadgeCounts(
  userIds: readonly string[],
  context: BadgeCountContext,
): Map<string, CurrentLeaderboardBadgeCounts> {
  const result = new Map<string, CurrentLeaderboardBadgeCounts>();

  for (const userId of userIds) {
    result.set(userId, buildUserBadgeCounts(userId, context));
  }
  return result;
}

function buildUserBadgeCounts(
  userId: string,
  context: BadgeCountContext,
): CurrentLeaderboardBadgeCounts {
  const rows = context.rowsByUser.get(userId) ?? [];
  const currentValidated = new Set(rows.filter(isCurrentActionValidated).map((row) => row.id));
  const cleanPlaces = (context.cleanPlacesByUser.get(userId) ?? []).filter((row) => row.spot_type === "clean_place");
  const cleanEvents = (context.eventsByUser.get(userId) ?? [])
    .filter((event) => event.event_type === "clean_zone_task" && event.source_table && event.source_id)
    .map((event) => ({ sourceTable: event.source_table!, sourceId: event.source_id! }));
  const cleanSources = collectEligibleCleanZoneSources({ cleanPlaces, progressionEvents: cleanEvents });
  const learning = buildQuizLearningProgressionSummary(context.quizByUser.get(userId) ?? []);
  const balance = computeActionBalanceSummary(rows, currentValidated);
  const organizedIds = context.organizedIdsByUser.get(userId) ?? new Set<string>();
  const organized = rows.filter((row) => organizedIds.has(row.id) && isCurrentActionValidated(row)
    && isActionRealAndVisible(row));
  const eligibleRelated = (id: string | null | undefined): id is string => {
    const action = id ? context.actionsById.get(id) : undefined;
    return Boolean(action && isRelatedActionEligible(action));
  };
  const cartographyCount = new Set(
    (context.geometryContributionsByUser.get(userId) ?? [])
      .filter((row) => row.validation_state === "accepted")
      .map((row) => row.action_id)
      .filter(eligibleRelated),
  ).size;
  const productFeedbackCount = buildProductFeedbackFacts(context.feedbackByUser.get(userId) ?? []).count;
  const participationCount = new Set(
    (context.participantsByUser.get(userId) ?? [])
      .filter((row) => row.participation_status === "confirmed")
      .map((row) => row.action_id)
      .filter(eligibleRelated),
  ).size;
  const terrainIds = new Set([
    ...organized.map((row) => row.id),
    ...(context.participantsByUser.get(userId) ?? []).filter((row) => row.participation_status === "confirmed")
      .map((row) => row.action_id).filter(eligibleRelated),
  ]);
  const activeMonths = collectTerrainMonths([...terrainIds].flatMap((id) => {
    const action = context.actionsById.get(id);
    return action ? [dateOf(action)] : [];
  }));
  const visitedPlacesCount = context.visitedByUser.get(userId)?.length ?? 0;
  const events = asMilestoneEvents(context.eventsByUser.get(userId) ?? []);
  const milestones = buildCurrentMilestones({ completeActionsCount: organized.length, events });
  const applicableMilestoneIds = CURRENT_MILESTONES
    .filter((milestone) => milestone.visibility !== "authorized_moderation" && milestone.visibility !== "not_exposed")
    .map((milestone) => milestone.id);
  const economyProjection = projectEconomyCounts(
    {
      participation: participationCount,
      organisation: organized.length,
      exploration: visitedPlacesCount,
      clean_zones: cleanSources.length,
      cartography: cartographyCount,
      versatility: balance.balancedCycles,
      product_feedback: productFeedbackCount,
    },
    activeMonths.size,
  );
  const catalog = buildGamificationCatalog({
    progressions: {
      ...buildEconomyProgressionFacts(economyProjection),
      learning: buildLearningCatalogFact(learning),
    },
    milestones: milestoneFactsFromStates(milestones, { invitedUsersCount: 0 }),
    applicableProgressionIds: BASE_CURRENT_PROGRESSION_IDS,
    applicableMilestoneIds,
  });
  return countCurrentLeaderboardBadges(catalog);
}
