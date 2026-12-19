import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assessLevelRequirements,
  computeCurrentLevel,
  computePotentialLevel,
  deriveBadges,
  xpRequired,
} from "./progression-formulas";
import { buildContributorRecognitionIndex } from "./contributor-recognition";
import {
  getCurrentMonthlyMilestone,
  getUserAnnualImpact,
  getYearToDateStartDate,
} from "./annual-reset";
import {
  actionQualityScoreFromRow,
  loadApprovedActionRows,
  loadActionRowsForUser,
  loadActionRowsByIdsForPersonalHistory,
  loadUserProgressionStats,
} from "../progression-data";
import {
  buildPersonalImpactMethodology,
  computePersonalImpactMetrics,
} from "./progression-impact";
import type {
  ActionRow,
  ActionTimelineRow,
  PersonalTimelineItem,
  UserProgressionResponse,
} from "./progression-types";
import { PERSONAL_BADGE_DEFINITIONS } from "./badge-catalog";
import { actionRowToDrawing, toInt, toNullableFloat } from "./progression-utils";
import { resolveEngagementStatus } from "./engagement-status";
import {
  loadGamificationCatalog,
  loadGamificationRulesMigrationState,
} from "./gamification-catalog-loader";
import { loadGamificationLedgerEvents } from "./gamification-summary-loader";
import { buildGamificationSummary } from "./gamification-summary";
import { CURRENT_GAMIFICATION_RULES_REVISION } from "./progression-types";
import { buildIndividualLeaderboardForUser } from "./progression-ranking";
import {
  buildTerrainSpecializationProgressions,
  TERRAIN_SPECIALIZATION_EVENT_TYPE,
} from "./terrain-specializations";
import { loadTerrainSpecializationEvidence } from "./terrain-specialization-evidence";
import { loadCurrentGamificationFacts } from "./gamification-facts-loader";

type ProgressionEvents = Awaited<ReturnType<typeof loadGamificationLedgerEvents>>;
type ProgressionStats = Awaited<ReturnType<typeof loadUserProgressionStats>>;
type ProgressionCatalog = Awaited<ReturnType<typeof loadGamificationCatalog>>;
type RulesMigrationState = Awaited<ReturnType<typeof loadGamificationRulesMigrationState>>;

type UserProgressionInputs = {
  stats: ProgressionStats;
  rows: ActionRow[];
  annualRows: ActionRow[];
  individualRanking: Awaited<ReturnType<typeof buildIndividualLeaderboardForUser>>;
  annualImpact: Awaited<ReturnType<typeof getUserAnnualImpact>>;
  catalog: ProgressionCatalog;
  progressionEvents: ProgressionEvents;
  rulesMigrationState: RulesMigrationState;
  terrainSpecializationEvidence: Awaited<ReturnType<typeof loadTerrainSpecializationEvidence>>;
  terrainSpecializationActionRows: ActionTimelineRow[];
  engagementCollections: NonNullable<Awaited<ReturnType<typeof loadCurrentGamificationFacts>>["engagementCollections"]>;
};

type LevelState = {
  xpTotal: number;
  xpValidated: number;
  xpPending: number;
  currentLevel: number;
  potentialLevel: number;
  nextLevel: UserProgressionResponse["nextLevel"];
  badges: UserProgressionResponse["badges"];
};

function buildTimelineItems(
  rows: readonly (ActionRow | ActionTimelineRow)[],
  validatedRolesByAction: ReadonlyMap<string, string[]>,
): PersonalTimelineItem[] {
  return rows.map((row) => {
    const quality = actionQualityScoreFromRow(row);
    return {
      id: row.id,
      actionDate: row.action_date || row.created_at.slice(0, 10),
      locationLabel: row.location_label,
      status: row.status,
      wasteKg:
        toNullableFloat(row.waste_kg) === null
          ? null
          : Math.round(toNullableFloat(row.waste_kg)! * 10) / 10,
      cigaretteButts: toInt(row.cigarette_butts, 0),
      volunteersCount: toInt(row.volunteers_count, 1),
      durationMinutes: toInt(row.duration_minutes, 0),
      qualityScore: quality,
      qualityGrade: quality >= 80 ? "A" : quality >= 60 ? "B" : "C",
      latitude: row.latitude,
      longitude: row.longitude,
      manualDrawing: actionRowToDrawing(row),
      validatedRoleCodes: validatedRolesByAction.get(row.id) ?? [],
    };
  });
}

async function loadUserProgressionInputs(
  supabase: SupabaseClient,
  userId: string,
): Promise<UserProgressionInputs> {
  const yearToDateStartDate = getYearToDateStartDate();
  const progressionEventsPromise = loadGamificationLedgerEvents(supabase, userId);
  const actionRowsPromise = loadActionRowsForUser(supabase, userId, { complete: true });
  const currentFactsPromise = loadCurrentGamificationFacts(supabase, userId, { actionRows: actionRowsPromise });
  const rulesMigrationStatePromise = loadGamificationRulesMigrationState(supabase, userId);
  const [stats, rows, annualRows, individualRanking, annualImpact, catalog, progressionEvents, rulesMigrationState, terrainSpecializationEvidence, currentFacts] = await Promise.all([
    loadUserProgressionStats(supabase, userId, { events: progressionEventsPromise, actionRows: actionRowsPromise }),
    actionRowsPromise,
    loadApprovedActionRows(supabase, 10000, yearToDateStartDate),
    buildIndividualLeaderboardForUser(supabase, userId, "level"),
    getUserAnnualImpact(supabase, userId),
    loadGamificationCatalog(supabase, userId, {
      progressionEvents: progressionEventsPromise,
      rulesMigrationState: rulesMigrationStatePromise,
      economyV3: currentFactsPromise.then((facts) => facts.economyV3),
    }),
    progressionEventsPromise,
    rulesMigrationStatePromise,
    loadTerrainSpecializationEvidence(supabase, userId),
    currentFactsPromise,
  ]);
  const existingActionIds = new Set(rows.map((row) => row.id));
  const missingTerrainActionIds = terrainSpecializationEvidence
    .map((evidence) => evidence.actionId)
    .filter((actionId) => !existingActionIds.has(actionId));
  const terrainSpecializationActionRows = await loadActionRowsByIdsForPersonalHistory(
    supabase,
    missingTerrainActionIds,
  );

  return {
    stats,
    rows,
    annualRows,
    individualRanking,
    annualImpact,
    catalog,
    progressionEvents,
    rulesMigrationState,
    terrainSpecializationEvidence,
    terrainSpecializationActionRows,
    engagementCollections: currentFacts.engagementCollections ?? [],
  };
}

function buildLevelState(events: ProgressionEvents, stats: ProgressionStats): LevelState {
  const xpTotal = events.filter((event) => event.status_phase === "validated" || event.status_phase === "pending")
    .reduce((total, event) => total + event.xp_awarded, 0);
  const xpValidated = events
    .filter((event) => event.status_phase === "validated")
    .reduce((total, event) => total + event.xp_awarded, 0);
  const xpPending = events
    .filter((event) => event.status_phase === "pending")
    .reduce((total, event) => total + event.xp_awarded, 0);
  const currentLevel = computeCurrentLevel(xpValidated, stats);
  const potentialLevel = computePotentialLevel(xpValidated);
  const level = currentLevel + 1;
  const required = xpRequired(level);
  const requirements = assessLevelRequirements(level, stats, xpValidated);

  return {
    xpTotal,
    xpValidated,
    xpPending,
    currentLevel,
    potentialLevel,
    nextLevel: {
      level,
      xpRequired: required,
      xpRemaining: Math.max(0, required - xpValidated),
      frozen: potentialLevel > currentLevel,
      requirements,
    },
    badges: deriveBadges({
      currentLevel,
      qualityAverage: stats.qualityAverage,
      validationRatio: stats.validationRatio,
      collectiveEvents: stats.collectiveEvents,
      totalKg: stats.totalKg,
      totalButts: stats.totalButts,
      wasteCoverageRate: stats.wasteCoverageRate,
    }),
  };
}

function buildProgressionSummary(
  inputs: UserProgressionInputs,
  level: LevelState,
): UserProgressionResponse["summary"] {
  return buildGamificationSummary({
    catalog: inputs.catalog,
    events: inputs.progressionEvents.filter((event) => event.status_phase === "validated" || event.status_phase === "pending"),
    currentLevel: level.currentLevel,
    potentialLevel: level.potentialLevel,
    nextLevel: level.nextLevel,
    rulesMigration: {
      currentAppliedRulesRevision:
        inputs.rulesMigrationState.currentAppliedRulesRevision ?? CURRENT_GAMIFICATION_RULES_REVISION,
      lastAcknowledgedRulesRevision: inputs.rulesMigrationState.lastAcknowledgedRulesRevision ?? 0,
    },
    terrainSpecializations: buildTerrainSpecializationProgressions(
      inputs.terrainSpecializationEvidence,
      inputs.progressionEvents
        .filter((event) => event.event_type === TERRAIN_SPECIALIZATION_EVENT_TYPE)
        .map((event) => ({
          specializationId: event.metadata && typeof event.metadata.specializationId === "string"
            ? event.metadata.specializationId
            : undefined,
          xp_awarded: event.xp_awarded,
        })),
    ),
    engagementCollections: inputs.engagementCollections,
  });
}

function buildDynamicRanking(
  ranking: UserProgressionInputs["individualRanking"],
): UserProgressionResponse["dynamicRanking"] {
  const rankItem = ranking.item;
  return {
    rank: rankItem?.rank ?? null,
    total: ranking.total,
    percentile:
      rankItem && ranking.total > 0
        ? Math.round((1 - (rankItem.rank - 1) / ranking.total) * 100)
        : null,
  };
}

export function buildPersonalHistory(
  rows: readonly ActionRow[],
  terrainSpecializationEvidence: UserProgressionInputs["terrainSpecializationEvidence"],
  terrainSpecializationActionRows: readonly ActionTimelineRow[] = [],
): UserProgressionResponse["history"] {
  const validatedRolesByAction = new Map<string, string[]>();
  for (const evidence of terrainSpecializationEvidence) {
    const roles = validatedRolesByAction.get(evidence.actionId) ?? [];
    if (!roles.includes(evidence.roleCode)) roles.push(evidence.roleCode);
    validatedRolesByAction.set(evidence.actionId, roles.sort((left, right) => left.localeCompare(right)));
  }
  const rowsById = new Map<string, ActionRow | ActionTimelineRow>();
  for (const row of rows) rowsById.set(row.id, row);
  for (const row of terrainSpecializationActionRows) {
    if (!rowsById.has(row.id)) rowsById.set(row.id, row);
  }
  const timelineRows = [...rowsById.values()].sort((left, right) => {
    const dateOrder = right.action_date.localeCompare(left.action_date);
    return dateOrder !== 0 ? dateOrder : right.id.localeCompare(left.id);
  });
  const timeline = buildTimelineItems(timelineRows, validatedRolesByAction).slice(0, 30);
  return {
    timeline,
    mapPoints: timeline.filter(
      (item) =>
        (item.latitude !== null && item.longitude !== null) || item.manualDrawing !== null,
    ),
  };
}

function buildRecognition(
  rows: ActionRow[],
  annualRows: ActionRow[],
  userId: string,
): Pick<UserProgressionResponse, "recognition" | "annualRecognition"> {
  return {
    recognition: {
      currentContributor: buildContributorRecognitionIndex(rows, userId).currentContributor,
    },
    annualRecognition: {
      currentContributor: buildContributorRecognitionIndex(annualRows, userId).currentContributor,
    },
  };
}

function buildUserProgressionResponse(
  userId: string,
  inputs: UserProgressionInputs,
): UserProgressionResponse {
  const level = buildLevelState(inputs.progressionEvents, inputs.stats);
  const recognition = buildRecognition(inputs.rows, inputs.annualRows, userId);
  return {
    userId,
    ...level,
    badgeCatalog: PERSONAL_BADGE_DEFINITIONS,
    summary: buildProgressionSummary(inputs, level),
    engagementStatus: resolveEngagementStatus(level.currentLevel),
    impact: computePersonalImpactMetrics(inputs.rows),
    impactMethodology: buildPersonalImpactMethodology(inputs.stats.qualityAverage),
    dynamicRanking: buildDynamicRanking(inputs.individualRanking),
    history: buildPersonalHistory(
      inputs.rows,
      inputs.terrainSpecializationEvidence,
      inputs.terrainSpecializationActionRows,
    ),
    monthlyMilestone: getCurrentMonthlyMilestone(
      inputs.annualImpact.wasteKg,
      inputs.annualImpact.wasteCoverageRate,
    ),
    ...recognition,
    yearToDateImpact: inputs.annualImpact,
  };
}

export async function getUserProgression(
  supabase: SupabaseClient,
  userId: string,
): Promise<UserProgressionResponse> {
  const inputs = await loadUserProgressionInputs(supabase, userId);
  return buildUserProgressionResponse(userId, inputs);
}
