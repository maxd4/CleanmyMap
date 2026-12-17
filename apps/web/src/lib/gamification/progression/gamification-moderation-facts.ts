import type { SupabaseClient } from "@supabase/supabase-js";
import { ECONOMY_MILESTONE_XP } from "./economy-calibration";
import { DETERMINISTIC_FALLBACK_OCCURRED_ON } from "./gamification-fact-timestamps";
import { sourceFact } from "./gamification-fact-builders";
import type { GamificationSourceFact } from "./gamification-reconstruction";
import { moderationAwardThresholds } from "./gem-progression";
import { loadResolvedModerationCasesForUser } from "./moderation-progression";

function buildModerationTierFacts(
  userId: string,
  cases: Awaited<ReturnType<typeof loadResolvedModerationCasesForUser>>,
): GamificationSourceFact[] {
  return moderationAwardThresholds(cases.length).map((threshold) => sourceFact({
    mechanicId: "moderation",
    eventType: "moderation_tier_unlock",
    sourceTable: "admin_operations_audit",
    sourceId: `${userId}:moderation-tier:${threshold}`,
    occurredOn: cases[threshold - 1]!.occurredOn,
    xpAwarded: 1,
    threshold,
  }));
}

function buildModerationOneShotFacts(
  userId: string,
  cases: Awaited<ReturnType<typeof loadResolvedModerationCasesForUser>>,
): GamificationSourceFact[] {
  const facts: GamificationSourceFact[] = [];
  const first = cases[0];
  if (first) {
    facts.push(sourceFact({
      mechanicId: "premiere_moderation",
      eventType: "moderation_first_case",
      sourceTable: "admin_operations_audit",
      sourceId: `${userId}:moderation-first-case`,
      occurredOn: first.occurredOn,
      xpAwarded: 0,
      metadata: { caseId: first.caseId },
    }));
  }
  const participation = cases.find((item) => item.family === "participation");
  if (participation) {
    facts.push(sourceFact({
      mechanicId: "premiere_validation_participation",
      eventType: "moderation_first_participation",
      sourceTable: "admin_operations_audit",
      sourceId: `${userId}:moderation-first-participation`,
      occurredOn: participation.occurredOn,
      xpAwarded: ECONOMY_MILESTONE_XP.premiere_validation_participation,
      metadata: { caseId: participation.caseId },
    }));
  }
  const impact = cases.find((item) => item.operation === "correct_impact");
  if (impact) {
    facts.push(sourceFact({
      mechanicId: "premiere_correction_impact_justifiee",
      eventType: "moderation_first_impact_correction",
      sourceTable: "admin_operations_audit",
      sourceId: `${userId}:moderation-first-impact-correction`,
      occurredOn: impact.occurredOn,
      xpAwarded: ECONOMY_MILESTONE_XP.premiere_correction_impact_justifiee,
      metadata: { caseId: impact.caseId },
    }));
  }
  const families = new Set(cases.map((item) => item.family));
  if (families.size === 3) {
    facts.push(sourceFact({
      mechanicId: "moderateur_polyvalent",
      eventType: "moderation_multi_family",
      sourceTable: "admin_operations_audit",
      sourceId: `${userId}:moderation-multi-family`,
      occurredOn: first?.occurredOn ?? DETERMINISTIC_FALLBACK_OCCURRED_ON,
      xpAwarded: ECONOMY_MILESTONE_XP.moderateur_polyvalent,
      metadata: { families: [...families] },
    }));
  }
  return facts;
}

export function buildModerationFacts(
  userId: string,
  cases: Awaited<ReturnType<typeof loadResolvedModerationCasesForUser>>,
): GamificationSourceFact[] {
  return [
    ...buildModerationTierFacts(userId, cases),
    ...buildModerationOneShotFacts(userId, cases),
  ];
}

export async function loadModerationFactsAndCases(
  supabase: SupabaseClient,
  userId: string,
): Promise<{
  facts: GamificationSourceFact[];
  cases: Awaited<ReturnType<typeof loadResolvedModerationCasesForUser>>;
}> {
  const cases = await loadResolvedModerationCasesForUser(supabase, userId);
  return {
    facts: buildModerationFacts(userId, cases),
    cases,
  };
}

export async function loadModerationFacts(
  supabase: SupabaseClient,
  userId: string,
): Promise<GamificationSourceFact[]> {
  const { facts } = await loadModerationFactsAndCases(supabase, userId);
  return facts;
}
