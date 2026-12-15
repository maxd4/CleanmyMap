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
import { loadModerationFacts } from "./gamification-moderation-facts";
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
  options: { readOnlyAuthorization?: boolean } = {},
): Promise<GamificationFacts> {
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
  const { facts, actionState, quizState, engagementCollections } =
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
    }, moderationApplicable);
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
  };
}

async function buildCurrentGamificationFactState(
  supabase: SupabaseClient,
  userId: string,
  inputs: Awaited<ReturnType<typeof loadCurrentGamificationInputs>>,
  moderationApplicable: boolean,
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
  if (moderationApplicable) facts.push(...await loadModerationFacts(supabase, userId));
  const engagementProofs = buildEngagementProofSnapshot({
    userId,
    actionProofs: actionState.engagementProofs,
    actions: actionState.validatedActions,
    participantRows,
    geometryFacts: geometryContributionFacts,
    cleanZoneFacts,
    quizFacts: quizState.facts,
    referralFacts: communityFacts,
    feedbackProofs: productFeedback.engagementProofs.map((proof) => ({ ...proof, ownerId: userId })),
  });
  const expansion = buildEngagementExpansion(userId, engagementProofs);
  facts.push(...expansion.facts);
  return { facts, actionState, quizState, engagementCollections: expansion.collections };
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
  const realVisible = (actionId: unknown): actionId is string => {
    if (typeof actionId !== "string") return false;
    const action = actionsById.get(actionId);
    return action?.data_provenance === "real" && action.moderation_visibility !== "hidden";
  };
  const participants = (input.participantRows as Array<{ id?: string; action_id?: string; joined_at?: string; updated_at?: string }>)
    .flatMap((row) => row.action_id && realVisible(row.action_id)
      ? [{ ownerId: input.userId, kind: "participation" as const, sourceId: row.id ?? row.action_id, occurredOn: occurredOnFrom(row.joined_at ?? row.updated_at), actionId: row.action_id }]
      : []);
  const cartography = input.geometryFacts.flatMap((fact) => realVisible(fact.metadata?.actionId)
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
