import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCompleteGamificationRowsByIds } from "./gamification-evidence-pagination";
import { assessActionMilestones, type ActionMilestoneId } from "./action-milestones";
import { computeActionBalanceSummary } from "./action-balance-calculation";
import { computeMonthlyRegularityAwards } from "./monthly-regularity";
import { sourceFact, dateOf } from "./gamification-fact-builders";
import type { GamificationSourceFact } from "./gamification-reconstruction";
import type { ActionRow } from "./progression-types";
import type { ProofKind, QualifiedProof } from "./engagement-expansion-policy";
import {
  computeActionValidationAward,
  evaluateActionQualityScore,
} from "./progression-utils";
import { isActionRealAndVisible } from "./economy-related-action-evidence";

type ActionFactsResult = {
  facts: GamificationSourceFact[];
  validatedActions: ActionRow[];
  balance: ReturnType<typeof computeActionBalanceSummary>;
  regularityCount: number;
  engagementProofs: QualifiedProof[];
};

async function loadCanonicalOrganizerIds(
  supabase: SupabaseClient,
  actions: ActionRow[],
): Promise<Map<string, string[]>> {
  const rows = await loadCompleteGamificationRowsByIds<{ id: string; action_id: string; organizer_clerk_id: string }>(
    "canonical action organizers", actions.map((action) => action.id), (batch, from, to) =>
      supabase.from("action_organizers").select("id, action_id, organizer_clerk_id", { count: "exact" })
        .in("action_id", batch).order("id", { ascending: true }).range(from, to),
  );
  const organizers = new Map<string, Set<string>>();
  for (const row of rows) {
    const userId = row.organizer_clerk_id?.trim();
    if (!row.action_id || !userId) continue;
    const ids = organizers.get(row.action_id) ?? new Set<string>();
    ids.add(userId);
    organizers.set(row.action_id, ids);
  }
  return new Map(actions.map((action) => [action.id, [...(organizers.get(action.id) ?? [])]]));
}

function buildActionValidationFacts(
  userId: string,
  validatedActions: ActionRow[],
  canonicalOrganizerIds: Map<string, string[]>,
): GamificationSourceFact[] {
  const facts: GamificationSourceFact[] = [];
  for (const action of validatedActions) {
    const organizers = canonicalOrganizerIds.get(action.id) ?? [];
    if (!organizers.includes(userId)) continue;
    const quality = evaluateActionQualityScore(action);
    const award = computeActionValidationAward(1, quality.grade, organizers.length);
    facts.push(sourceFact({
      mechanicId: "organisation",
      eventType: "action_declare_validation",
      sourceTable: "actions",
      sourceId: action.id,
      occurredOn: dateOf(action),
      xpAwarded: award.xpAwarded,
      metadata: { qualityGrade: quality.grade, organizerCount: organizers.length },
    }));
  }

  const firstAction = validatedActions
    .filter((action) => (canonicalOrganizerIds.get(action.id) ?? []).includes(userId))
    .sort((left, right) => `${dateOf(left)}:${left.id}`.localeCompare(`${dateOf(right)}:${right.id}`))[0];
  if (firstAction) {
    facts.push(sourceFact({
      mechanicId: "premiere_trace_utile",
      eventType: "first_trace_utile",
      sourceTable: "actions",
      sourceId: firstAction.id,
      occurredOn: dateOf(firstAction),
      metadata: { actionId: firstAction.id },
    }));
  }
  return facts;
}

async function loadConfirmedParticipantIds(
  supabase: SupabaseClient,
  validatedActions: ActionRow[],
): Promise<Map<string, string[]>> {
  const confirmedParticipantIdsByAction = new Map<string, string[]>();
  if (validatedActions.length === 0) return confirmedParticipantIdsByAction;
  const participantRows = await loadCompleteGamificationRowsByIds<{ id: string; action_id?: string; user_id?: string }>(
    "confirmed action participants", validatedActions.map((action) => action.id), (batch, from, to) =>
      supabase.from("action_participants")
        .select("id, action_id, user_id", { count: "exact" })
        .in("action_id", batch).eq("participation_status", "confirmed")
        .order("id", { ascending: true }).range(from, to),
  );
  for (const row of participantRows) {
    if (!row.action_id || !row.user_id) continue;
    const current = confirmedParticipantIdsByAction.get(row.action_id) ?? [];
    if (!current.includes(row.user_id)) current.push(row.user_id);
    confirmedParticipantIdsByAction.set(row.action_id, current);
  }
  return confirmedParticipantIdsByAction;
}

function buildActionMilestoneFacts(
  userId: string,
  validatedActions: ActionRow[],
  canonicalOrganizerIds: Map<string, string[]>,
  confirmedParticipantIdsByAction: Map<string, string[]>,
): { facts: GamificationSourceFact[]; engagementProofs: QualifiedProof[] } {
  const actionMilestoneFacts = new Map<string, GamificationSourceFact>();
  const engagementProofs: QualifiedProof[] = [];
  const canonicalActions = [...validatedActions].sort((left, right) =>
    `${dateOf(left)}:${left.id}`.localeCompare(`${dateOf(right)}:${right.id}`),
  );
  for (const action of canonicalActions) {
    if (!(canonicalOrganizerIds.get(action.id) ?? []).includes(userId)) continue;
    const engagementEligible = isActionRealAndVisible(action);
    const quality = evaluateActionQualityScore(action).grade;
    for (const assessment of assessActionMilestones({
      action,
      userId,
      canonicalOrganizerIds: canonicalOrganizerIds.get(action.id) ?? [],
      confirmedParticipantUserIds: confirmedParticipantIdsByAction.get(action.id) ?? [],
      validationQualityGrade: quality,
    })) {
      const proofKinds: Partial<Record<ActionMilestoneId, ProofKind>> = {
        mobilisateur: "mobilized",
        mesure_tracable: "measured",
        tri_documente: "sorted",
        formalites_preparees: "formalities",
        parcours_documente: "documented_route",
      };
      const proofKind = proofKinds[assessment.id];
      if (engagementEligible && assessment.qualified && proofKind) engagementProofs.push({
        ownerId: userId,
        kind: proofKind,
        sourceId: `action-milestone:${action.id}:${assessment.id}`,
        occurredOn: dateOf(action),
        actionId: action.id,
      });
      if (!assessment.qualified || actionMilestoneFacts.has(assessment.id)) continue;
      actionMilestoneFacts.set(assessment.id, sourceFact({
        mechanicId: assessment.id,
        eventType: assessment.eventType,
        sourceTable: "action_milestones",
        sourceId: `action-milestone:${assessment.id}`,
        occurredOn: dateOf(action),
        xpAwarded: assessment.xpAwarded,
        metadata: { actionId: action.id, milestoneId: assessment.id, qualityGrade: quality, reason: assessment.reason },
      }));
    }
  }
  return { facts: [...actionMilestoneFacts.values()], engagementProofs };
}

export async function buildActionFacts(
  supabase: SupabaseClient,
  userId: string,
  actions: ActionRow[],
  validatedActionIds: Set<string>,
): Promise<ActionFactsResult> {
  const validatedActions = actions.filter((action) => validatedActionIds.has(action.id));
  const canonicalOrganizerIds = await loadCanonicalOrganizerIds(supabase, validatedActions);
  const facts = buildActionValidationFacts(userId, validatedActions, canonicalOrganizerIds);
  const confirmedParticipantIdsByAction = await loadConfirmedParticipantIds(supabase, validatedActions);
  const milestones = buildActionMilestoneFacts(
    userId,
    validatedActions,
    canonicalOrganizerIds,
    confirmedParticipantIdsByAction,
  );
  facts.push(...milestones.facts);
  const regularityAwards = computeMonthlyRegularityAwards(actions);
  for (const award of regularityAwards) {
    facts.push(sourceFact({
      mechanicId: "regularity",
      eventType: "action_monthly_regularity",
      sourceTable: "actions",
      sourceId: award.sourceId,
      occurredOn: award.occurredOn,
      xpAwarded: award.xpAwarded,
      threshold: award.streak,
      metadata: { monthKey: award.monthKey, actionCount: award.actionCount, streak: award.streak },
    }));
  }
  const balance = computeActionBalanceSummary(actions, validatedActionIds);
  for (const award of balance.awards) {
    facts.push(sourceFact({
      mechanicId: "versatility",
      eventType: "action_balance_cycle",
      sourceTable: "actions",
      sourceId: award.sourceId,
      occurredOn: award.occurredOn,
      xpAwarded: award.xpAwarded,
      threshold: award.requiredPerType,
      metadata: { cycleIndex: award.cycleIndex, requiredPerType: award.requiredPerType },
    }));
  }
  const engagementProofs = [
    ...milestones.engagementProofs,
    ...facts.flatMap((fact) => {
      if (fact.mechanicId !== "organisation" || fact.sourceTable !== "actions") return [];
      const action = validatedActions.find((row) => row.id === fact.sourceId);
      return action && isActionRealAndVisible(action)
        ? [{ ownerId: userId, kind: "organization" as const, sourceId: action.id, occurredOn: fact.occurredOn, actionId: action.id, organizerCount: Number(fact.metadata?.organizerCount) }]
        : [];
    }),
  ];
  return { facts, validatedActions, balance, regularityCount: regularityAwards.length, engagementProofs };
}
