import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCompleteGamificationRows } from "./gamification-evidence-pagination";
import { getCurrentUserIdentity } from "@/lib/authz";
import { appendCounterFacts } from "./gamification-counter-facts";
import { loadCleanZoneFacts } from "./gamification-clean-zone-facts";
import { buildActionFacts } from "./gamification-action-facts";
import { loadCollectiveSpiritFacts } from "./collective-spirit-facts";
import { buildParticipationReferralFacts } from "./gamification-community-facts";
import { loadProductFeedbackFacts } from "./gamification-feedback-facts";
import { loadGeometryContributionFacts } from "./gamification-geometry-facts";
import { loadModerationFactsAndCases } from "./gamification-moderation-facts";
import { buildQuizFacts } from "./gamification-quiz-facts";
import {
  loadActionRowsForUser,
  loadCurrentValidatedActionIdsForUser,
} from "../progression-data";
import { loadGamificationUserCounters } from "./counters";
import { canViewModerationProgression } from "./moderation-progression";
import type {
  GamificationFacts,
  GamificationSourceFact,
} from "./gamification-reconstruction";
import type { ActionRow } from "./progression-types";
import { GAMIFICATION_REGISTRY } from "./gamification-registry";
import { loadSpogomiFirstRefereeFact } from "@/lib/spogomi/gamification-facts";
import {
  buildTerrainSpecializationFacts,
} from "./terrain-specializations";
import { loadTerrainSpecializationEvidence } from "./terrain-specialization-evidence";
import { loadTerritorialLegendAwardFacts } from "../territorial-legends/award-facts";
import { buildEngagementExpansion, PROOF_KINDS, type CompleteProofSnapshot, type QualifiedProof } from "./engagement-expansion-policy";
import { occurredOnFrom } from "./gamification-fact-timestamps";
import { ECONOMY_POLICY_VERSION } from "./economy-calibration";
import { buildEconomyFacts, ECONOMY_GLOBAL_FAMILIES, type EconomyProof } from "./economy-facts";
import { buildRelatedActionEconomyProofs, isRelatedActionEligible } from "./economy-related-action-evidence";

export type EconomyTransitionMode =
  | { mode: "legacy_v2" }
  | { mode: "prospective_v3"; boundaryOn: string };

const V2_REPLACED_EVENT_TYPES = new Set([
  "action_declare_validation",
  "participant_tier_unlock",
  "new_place_discovered",
  "new_place_milestone",
  "explorer_tier_unlock",
  "clean_zone_task",
  "action_monthly_regularity",
  "action_balance_cycle",
  "verified_geometry_contribution",
  "product_feedback_accepted",
  "moderation_tier_unlock",
]);

export function isValidCivilDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export { buildGeometryContributionFacts } from "./gamification-geometry-facts";

async function loadCurrentGamificationInputs(
  supabase: SupabaseClient,
  userId: string,
) {
  const [actions, counters, visitedResult, quizResult, participantResult, geometryContributionFacts, productFeedback, terrainSpecializationEvidence, territorialLegendAwardFacts] = await Promise.all([
    loadActionRowsForUser(supabase, userId, { complete: true }),
    loadGamificationUserCounters(supabase, userId),
    loadCompleteGamificationRows("user_visited_places", (from, to) =>
      supabase.from("user_visited_places").select("id, place_label, created_at", { count: "exact" }).eq("user_id", userId).order("id", { ascending: true }).range(from, to)),
    loadCompleteGamificationRows("quiz_type_progress", (from, to) =>
      supabase.from("quiz_type_progress").select("id, question_type, correct_count, updated_at", { count: "exact" }).eq("user_id", userId).order("id", { ascending: true }).range(from, to)),
    loadCompleteGamificationRows("action_participants", (from, to) =>
      supabase.from("action_participants").select("id, action_id, joined_at, updated_at, participation_source", { count: "exact" }).eq("user_id", userId).eq("participation_status", "confirmed").order("id", { ascending: true }).range(from, to)),
    loadGeometryContributionFacts(supabase, userId),
    loadProductFeedbackFacts(supabase, userId),
    loadTerrainSpecializationEvidence(supabase, userId, { complete: true }),
    loadTerritorialLegendAwardFacts(supabase, userId),
  ]);
  return {
    actions,
    counters,
    visitedResult,
    quizResult,
    participantResult,
    geometryContributionFacts,
    productFeedback,
    terrainSpecializationEvidence,
    territorialLegendAwardFacts,
  };
}

async function loadCurrentGamificationFacts(
  supabase: SupabaseClient,
  userId: string,
  options: { readOnlyAuthorization?: boolean; economyTransition?: EconomyTransitionMode } = {},
): Promise<GamificationFacts> {
  if (options.economyTransition?.mode === "prospective_v3" && !isValidCivilDate(options.economyTransition.boundaryOn)) {
    throw new Error("Invalid economy prospective transition boundary date");
  }
  const {
    actions,
    counters,
    visitedResult,
    quizResult,
    participantResult,
    geometryContributionFacts,
    productFeedback,
    terrainSpecializationEvidence,
    territorialLegendAwardFacts,
  } = await loadCurrentGamificationInputs(supabase, userId);

  const identity = options.readOnlyAuthorization
    ? await getCurrentUserIdentity({ userId, readOnly: true, strict: true }).catch(() => null)
    : await getCurrentUserIdentity({ userId }).catch(() => null);
  const moderationApplicable = canViewModerationProgression(identity, userId);
  const { facts, actionState, quizState, engagementCollections, economyV3 } =
    await buildCurrentGamificationFactState(supabase, userId, {
      actions,
      counters,
      visitedResult,
      quizResult,
      participantResult,
      geometryContributionFacts,
      productFeedback,
      terrainSpecializationEvidence,
      territorialLegendAwardFacts,
    }, moderationApplicable, options.economyTransition);
  let collectivePreserved: string[] = [];
  if (participantResult.length > 0) {
    try {
      facts.push(...await loadCollectiveSpiritFacts(supabase, userId));
    } catch {
      // An unavailable evidence source cannot invalidate an existing award.
      collectivePreserved = ["esprit_collectif"];
    }
  }
  const applicableMechanicIds = [...new Set(
    GAMIFICATION_REGISTRY
      .filter((mechanic) => mechanic.category !== "NON_GAMIFIED")
      .filter((mechanic) => mechanic.visibility !== "authorized_moderation" || moderationApplicable)
      .map((mechanic) => mechanic.id),
  )].sort((left, right) => left < right ? -1 : left > right ? 1 : 0);

  return {
    userId,
    sourceFacts: facts,
    progressionCounters: {
      participation: counters.participationCount,
      exploration: counters.visitedPlacesCount,
      clean_zones: facts.filter((fact) => fact.mechanicId === "clean_zones").length,
      organisation: actionState.validatedActions.length,
      regularity: actionState.regularityCount,
      versatility: actionState.balance.balancedCycles,
      learning: quizState.totalCorrectAnswers,
      cartography: geometryContributionFacts.length,
      product_feedback: productFeedback.count,
    },
    applicableMechanicIds,
    preservedMechanicIds: [
      "learning",
      ...(moderationApplicable ? [] : ["moderation"]),
      ...collectivePreserved,
    ],
    engagementCollections,
    economyV3,
  };
}

async function loadMissingRelatedActions(
  supabase: SupabaseClient,
  existingActions: readonly ActionRow[],
  participants: readonly { action_id?: string }[],
  geometryFacts: readonly GamificationSourceFact[],
): Promise<ActionRow[]> {
  const knownIds = new Set(existingActions.map((action) => action.id));
  const missingIds = [...new Set([
    ...participants.map((row) => row.action_id).filter((id): id is string => typeof id === "string" && !knownIds.has(id)),
    ...geometryFacts.map((fact) => fact.metadata?.actionId).filter((id): id is string => typeof id === "string" && !knownIds.has(id)),
  ])];
  if (missingIds.length === 0) return [...existingActions];
  const loaded: ActionRow[] = [...existingActions];
  for (let offset = 0; offset < missingIds.length; offset += 200) {
    const batch = missingIds.slice(offset, offset + 200);
    const result = await supabase
      .from("actions")
      .select("id, action_date, created_at, status, action_phase, data_provenance, moderation_visibility")
      .in("id", batch);
    if (result.error) throw new Error(result.error.message);
    for (const row of (result.data ?? []) as ActionRow[]) loaded.push(row);
  }
  return loaded;
}

async function buildCurrentGamificationFactState(
  supabase: SupabaseClient,
  userId: string,
  inputs: Awaited<ReturnType<typeof loadCurrentGamificationInputs>>,
  moderationApplicable: boolean,
  economyTransition?: EconomyTransitionMode,
) {
  const {
    actions,
    counters,
    visitedResult,
    quizResult,
    participantResult,
    geometryContributionFacts,
    productFeedback,
    terrainSpecializationEvidence,
    territorialLegendAwardFacts,
  } = inputs;
  const validatedActionIds = await loadCurrentValidatedActionIdsForUser(supabase, userId, {
    actionRows: actions,
  });
  const actionState = await buildActionFacts(supabase, userId, actions, validatedActionIds);
  const facts: GamificationSourceFact[] = [
    ...actionState.facts,
    ...geometryContributionFacts,
    ...productFeedback.facts,
    ...buildTerrainSpecializationFacts(userId, terrainSpecializationEvidence),
    ...territorialLegendAwardFacts,
  ];
  const spogomiFirstReferee = await loadSpogomiFirstRefereeFact(supabase, userId);
  if (spogomiFirstReferee) facts.push(spogomiFirstReferee);
  const participantRows = participantResult as unknown[];
  appendCounterFacts(facts, userId, counters, visitedResult as unknown[], participantRows);
  const cleanZoneFacts = await loadCleanZoneFacts(supabase, userId);
  facts.push(...cleanZoneFacts);
  const quizState = buildQuizFacts(quizResult);
  facts.push(...quizState.facts);
  const communityFacts = await buildParticipationReferralFacts(supabase, userId, participantRows);
  facts.push(...communityFacts);
  const moderationState = moderationApplicable
    ? await loadModerationFactsAndCases(supabase, userId)
    : { facts: [], cases: [] };
  const moderationFacts = moderationState.facts;
  facts.push(...moderationFacts);
  const participantEvidence = (participantRows as Array<{ id?: string; action_id?: string }>)
    .filter((row): row is { id: string; action_id: string } => typeof row.id === "string" && typeof row.action_id === "string");
  const allRelatedActions = await loadMissingRelatedActions(supabase, actions, participantEvidence, geometryContributionFacts);
  const engagementProofs = buildEngagementProofSnapshot({
    userId,
    actionProofs: actionState.engagementProofs,
    actions: allRelatedActions,
    participantRows,
    geometryFacts: geometryContributionFacts,
    cleanZoneFacts,
    quizFacts: quizState.facts,
    referralFacts: communityFacts,
    feedbackProofs: productFeedback.engagementProofs.map((proof) => ({ ...proof, ownerId: userId })),
  });
  const expansion = buildEngagementExpansion(userId, engagementProofs);
  facts.push(...expansion.facts);
  if (economyTransition?.mode !== "prospective_v3") {
    return { facts, actionState, quizState, engagementCollections: expansion.collections, economyV3: undefined };
  }

  const relatedEconomyProofs = buildRelatedActionEconomyProofs({
    userId,
    actions: allRelatedActions.map((action) => ({
      id: action.id,
      action_date: action.action_date,
      created_at: action.created_at,
      status: action.status,
      action_phase: action.action_phase ?? null,
      data_provenance: action.data_provenance ?? null,
      moderation_visibility: action.moderation_visibility ?? null,
    })),
    participants: participantEvidence,
    geometryFacts: geometryContributionFacts,
  });
  const visitedProofs: EconomyProof[] = (visitedResult as Array<{ id?: string; created_at?: string }>)
    .filter((row): row is { id: string; created_at?: string } => typeof row.id === "string")
    .map((row) => ({ ownerId: userId, family: "exploration", sourceId: row.id, occurredOn: occurredOnFrom(row.created_at) }));
  const cleanZoneProofs: EconomyProof[] = cleanZoneFacts.map((fact) => ({
    ownerId: userId, family: "clean_zones", sourceId: fact.sourceId, occurredOn: fact.occurredOn,
  }));
  const orgProofs: EconomyProof[] = actionState.engagementProofs
    .filter((proof) => proof.kind === "organization" && typeof proof.actionId === "string" && typeof proof.organizerCount === "number")
    .map((proof) => ({
      ownerId: userId, family: "organisation", sourceId: proof.sourceId, occurredOn: proof.occurredOn,
      actionId: proof.actionId, organizerCount: proof.organizerCount,
    }));
  const versatilityProofs: EconomyProof[] = actionState.balance.awards.map((award) => ({
    ownerId: userId, family: "versatility", sourceId: award.sourceId, occurredOn: award.occurredOn,
  }));
  const moderationProofs: EconomyProof[] = moderationState.cases.map((resolvedCase) => ({
    ownerId: userId,
    family: "moderation",
    sourceId: resolvedCase.caseId,
    occurredOn: resolvedCase.occurredOn,
  }));
  const feedbackProofs: EconomyProof[] = productFeedback.engagementProofs.map((proof) => ({
    ownerId: userId, family: "product_feedback", sourceId: proof.sourceId, occurredOn: proof.occurredOn,
  }));
  const economyResult = buildEconomyFacts(userId, {
    ownerId: userId,
    completeFamilies: ECONOMY_GLOBAL_FAMILIES.filter((family) => family !== "learning" && (moderationApplicable || family !== "moderation")),
    disabledFamilies: moderationApplicable ? ["learning"] : ["learning", "moderation"],
    proofs: [
      ...relatedEconomyProofs,
      ...orgProofs,
      ...visitedProofs,
      ...cleanZoneProofs,
      ...versatilityProofs,
      ...moderationProofs,
      ...feedbackProofs,
    ],
  });
  const economyV3 = { policyVersion: ECONOMY_POLICY_VERSION, ...economyResult };

  const effectiveFacts: GamificationSourceFact[] = [
    ...facts.filter((fact) => !fact.eventType || !V2_REPLACED_EVENT_TYPES.has(fact.eventType) || fact.occurredOn < economyTransition.boundaryOn),
    ...economyResult.facts
      .filter((fact) => fact.occurredOn >= economyTransition.boundaryOn)
      .map((fact): GamificationSourceFact => ({
        mechanicId: fact.mechanicId,
        eventType: fact.eventType,
        sourceTable: fact.sourceTable,
        sourceId: fact.sourceId,
        occurredOn: fact.occurredOn,
        statusPhase: fact.statusPhase,
        xpAwarded: fact.xpAwarded,
        threshold: fact.threshold,
        metadata: { ...fact.metadata, transitionBoundaryOn: economyTransition.boundaryOn },
      })),
  ];

  return { facts: effectiveFacts, actionState, quizState, engagementCollections: expansion.collections, economyV3 };
}

function buildEngagementProofSnapshot(input: {
  userId: string;
  actionProofs: QualifiedProof[];
  actions: ActionRow[];
  participantRows: unknown[];
  geometryFacts: GamificationSourceFact[];
  cleanZoneFacts: GamificationSourceFact[];
  quizFacts: GamificationSourceFact[];
  referralFacts: GamificationSourceFact[];
  feedbackProofs: QualifiedProof[];
}): CompleteProofSnapshot {
  const actionsById = new Map(input.actions.map((action) => [action.id, action]));
  const eligibleAction = (actionId: unknown): actionId is string => {
    if (typeof actionId !== "string") return false;
    const action = actionsById.get(actionId);
    if (!action) throw new Error("Missing related action");
    return isRelatedActionEligible(action);
  };
  const participants = (input.participantRows as Array<{ id?: string; action_id?: string; joined_at?: string; updated_at?: string }>)
    .flatMap((row) => row.action_id && eligibleAction(row.action_id)
      ? [{ ownerId: input.userId, kind: "participation" as const, sourceId: row.id ?? row.action_id, occurredOn: occurredOnFrom(row.joined_at ?? row.updated_at), actionId: row.action_id }]
      : []);
  const cartography = input.geometryFacts.flatMap((fact) => eligibleAction(fact.metadata?.actionId)
    ? [{ ownerId: input.userId, kind: "cartography" as const, sourceId: fact.sourceId, occurredOn: fact.occurredOn, actionId: String(fact.metadata?.actionId) }]
    : []);
  const cleanZones = input.cleanZoneFacts.map((fact) => ({ ownerId: input.userId, kind: "clean_zone" as const, sourceId: fact.sourceId, occurredOn: fact.occurredOn }));
  const learning = input.quizFacts.filter((fact) => fact.sourceTable === "quiz_type_balance_progress" && (fact.threshold ?? 0) >= 10)
    .map((fact) => ({ ownerId: input.userId, kind: "learning_balance" as const, sourceId: fact.sourceId, occurredOn: fact.occurredOn }));
  const referrals = input.referralFacts.filter((fact) => fact.mechanicId === "parrainage_utile")
    .map((fact) => ({ ownerId: input.userId, kind: "referral" as const, sourceId: fact.sourceId, occurredOn: fact.occurredOn }));
  return {
    ownerId: input.userId,
    completeKinds: PROOF_KINDS,
    proofs: [...input.actionProofs, ...participants, ...cartography, ...cleanZones, ...learning, ...referrals, ...input.feedbackProofs],
  };
}

export { loadCurrentGamificationFacts };
