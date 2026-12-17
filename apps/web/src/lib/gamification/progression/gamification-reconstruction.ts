import type { GamificationRulesV1, GamificationRule } from "./gamification-rules";
import type { ProgressionStatusPhase } from "./progression-types";

export type GamificationSourceFact = {
  mechanicId: string;
  eventType?: string | null;
  sourceTable: string;
  sourceId: string;
  /** Canonical evidence date, or the facts loader's documented deterministic fallback. */
  occurredOn: string;
  statusPhase?: ProgressionStatusPhase;
  threshold?: number | null;
  xpAwarded?: number;
  eligible?: boolean;
  badgeId?: string | null;
  metadata?: Record<string, unknown>;
};

export type GamificationFacts = {
  userId: string;
  sourceFacts: readonly GamificationSourceFact[];
  progressionCounters?: Readonly<Record<string, number>>;
  /** Applicable CURRENT mechanics, including mechanics with no source fact yet. */
  applicableMechanicIds?: readonly string[];
  /** Mechanics whose evidence is intentionally unavailable; persisted rights must remain untouched. */
  preservedMechanicIds?: readonly string[];
  engagementCollections?: readonly { id: string; label: string; count: number; currentTier: number; nextTier: number }[];
  economyV3?: {
    policyVersion: string;
    facts: readonly {
      mechanicId: string;
      eventType: "economy_base_credit" | "economy_tier_unlock";
      sourceTable: "economy_proofs";
      sourceId: string;
      occurredOn: string;
      xpAwarded: number;
      threshold?: number;
      metadata: Record<string, unknown>;
    }[];
    progressions: readonly {
      family: string;
      count: number;
      current: number;
      next: number;
      grade: number;
      gradeRank: number;
      gradesReached: readonly number[];
      nextGrade: number;
      reached: readonly number[];
    }[];
  };
};

export type ExpectedGamificationEvent = {
  logicalId: string;
  userId: string;
  mechanicId: string;
  eventType: string;
  category: "XP_PROGRESSION" | "XP_MILESTONE" | "BADGE_ONLY";
  progressionId: string | null;
  milestoneId: string | null;
  sourceTable: string;
  sourceId: string;
  statusPhase: ProgressionStatusPhase;
  weight: number;
  xpBase: number;
  xpAwarded: number;
  occurredOn: string;
  threshold: number | null;
  metadata: Record<string, unknown>;
};

export type ExpectedGamificationState = {
  userId: string;
  rulesVersion: string;
  rulesRevision: number;
  events: ExpectedGamificationEvent[];
  expectedMilestones: ExpectedGamificationEvent[];
  expectedBadges: string[];
  progressionCounters: Record<string, number>;
  applicableMechanicIds: string[];
  preservedMechanicIds: string[];
};

function safeAmount(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function sourceIdentity(fact: GamificationSourceFact, rule: GamificationRule): string {
  return [
    rule.mechanicId,
    fact.sourceTable,
    fact.sourceId,
    fact.threshold ?? "",
    fact.statusPhase ?? "validated",
  ].join(":");
}

function amountFor(rule: GamificationRule, fact: GamificationSourceFact): number {
  if (rule.awardPolicy.kind === "fixed") return safeAmount(rule.awardPolicy.amount);
  if (rule.awardPolicy.kind === "fact") return safeAmount(fact.xpAwarded);
  return 0;
}

function factMatchesRule(fact: GamificationSourceFact, rule: GamificationRule): boolean {
  if (rule.category === "NON_GAMIFIED" || rule.eventType === null) return false;
  if (fact.statusPhase !== undefined && fact.statusPhase !== "validated") return false;
  if (fact.mechanicId !== rule.mechanicId) return false;
  if (fact.eventType && fact.eventType !== rule.eventType) return false;
  return fact.eligible !== false;
}

function buildMetadata(
  rules: GamificationRulesV1,
  rule: GamificationRule,
  fact: GamificationSourceFact,
  logicalId: string,
): Record<string, unknown> {
  const specializationId = rule.mechanicId.startsWith("terrain_specialization:")
    ? rule.mechanicId.slice("terrain_specialization:".length)
    : null;
  return {
    ...(fact.metadata ?? {}),
    gamificationEngine: "CURRENT_RECONCILABLE",
    rulesVersion: rules.version,
    rulesRevision: rules.rulesRevision,
    mechanicId: rule.mechanicId,
    introducedInRulesRevision: rule.introducedInRulesRevision,
    progressionId: rule.progressionId,
    ...(specializationId ? { specializationId } : {}),
    milestoneId: rule.milestoneId,
    badgeId: rule.badgeId,
    sourceTable: fact.sourceTable,
    sourceId: fact.sourceId,
    awardKind: rule.category === "BADGE_ONLY" ? "BADGE_ONLY" : rule.category,
    threshold: fact.threshold ?? null,
    logicalId,
  };
}

function resolveApplicableMechanicIds(
  facts: GamificationFacts,
  rules: GamificationRulesV1,
): string[] {
  return [...new Set(
    facts.applicableMechanicIds ?? rules.mechanics
      .filter((rule) => rule.category !== "NON_GAMIFIED")
      .map((rule) => rule.mechanicId),
  )].sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
}

function indexFactsByMechanic(facts: readonly GamificationSourceFact[]): Map<string, GamificationSourceFact[]> {
  const indexed = new Map<string, GamificationSourceFact[]>();
  for (const fact of facts) {
    const existing = indexed.get(fact.mechanicId);
    if (existing) existing.push(fact);
    else indexed.set(fact.mechanicId, [fact]);
  }
  return indexed;
}

function buildExpectedEvent(
  userId: string,
  rules: GamificationRulesV1,
  rule: GamificationRule,
  fact: GamificationSourceFact,
): ExpectedGamificationEvent {
  const logicalId = `${userId}:${sourceIdentity(fact, rule)}`;
  const xpAwarded = amountFor(rule, fact);
  return {
    logicalId,
    userId,
    mechanicId: rule.mechanicId,
    eventType: rule.eventType!,
  category: rule.category as Exclude<GamificationRule["category"], "NON_GAMIFIED">,
    progressionId: rule.progressionId,
    milestoneId: rule.milestoneId,
    sourceTable: fact.sourceTable,
    sourceId: fact.sourceId,
    statusPhase: fact.statusPhase ?? "validated",
    weight: 1,
    xpBase: xpAwarded,
    xpAwarded,
    occurredOn: fact.occurredOn,
    threshold: fact.threshold ?? null,
    metadata: buildMetadata(rules, rule, fact, logicalId),
  };
}

function addRuleEvents(
  userId: string,
  rules: GamificationRulesV1,
  rule: GamificationRule,
  facts: readonly GamificationSourceFact[],
  events: Map<string, ExpectedGamificationEvent>,
  badges: Set<string>,
): void {
  for (const fact of facts) {
    if (!factMatchesRule(fact, rule)) continue;
    const event = buildExpectedEvent(userId, rules, rule, fact);
    events.set(event.logicalId, event);
    if (rule.badgeId) badges.add(rule.badgeId);
    if (fact.badgeId) badges.add(fact.badgeId);
  }
}

/**
 * Pure reconstruction. It reads only the supplied canonical facts and never
 * consults or mutates progression_events.
 */
export function computeExpectedGamificationState(
  userId: string,
  facts: GamificationFacts,
  rules: GamificationRulesV1,
): ExpectedGamificationState {
  if (facts.userId !== userId) {
    throw new Error("Gamification facts belong to another user");
  }

  const eventsByIdentity = new Map<string, ExpectedGamificationEvent>();
  const expectedBadges = new Set<string>();
  const progressionCounters: Record<string, number> = {
    ...(facts.progressionCounters ?? {}),
  };
  const applicableMechanicIds = resolveApplicableMechanicIds(facts, rules);
  const applicableMechanicSet = new Set(applicableMechanicIds);

  const factsByMechanic = indexFactsByMechanic(facts.sourceFacts);
  for (const rule of rules.mechanics) {
    if (rule.category === "NON_GAMIFIED" || !applicableMechanicSet.has(rule.mechanicId)) continue;
    addRuleEvents(userId, rules, rule, factsByMechanic.get(rule.mechanicId) ?? [], eventsByIdentity, expectedBadges);
  }

  const events = [...eventsByIdentity.values()].sort((left, right) =>
    left.logicalId.localeCompare(right.logicalId),
  );

  return {
    userId,
    rulesVersion: rules.version,
    rulesRevision: rules.rulesRevision,
    events,
    expectedMilestones: events.filter((event) =>
      event.category === "XP_MILESTONE" || event.category === "BADGE_ONLY",
    ),
    expectedBadges: [...expectedBadges].sort((left, right) => left < right ? -1 : left > right ? 1 : 0),
    progressionCounters,
    applicableMechanicIds,
    preservedMechanicIds: [...new Set(facts.preservedMechanicIds ?? [])].sort((a, b) => a.localeCompare(b)),
  };
}
