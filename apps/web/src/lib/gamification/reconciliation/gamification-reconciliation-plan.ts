import type { SupabaseClient } from "@supabase/supabase-js";
import { isDeepStrictEqual } from "node:util";
import { loadCompleteGamificationRows } from "../progression/gamification-evidence-pagination";
import { computeCurrentLevel, computePotentialLevel } from "../progression/progression-formulas";
import { loadUserProgressionStats } from "../progression-data";
import { loadCurrentGamificationFacts, REPLACED_ECONOMY_EVENT_TYPES } from "../progression/gamification-facts-loader";
import { ECONOMY_POLICY_VERSION } from "../progression/economy-calibration";
import { GAMIFICATION_RULES_V1, type GamificationRulesV1 } from "../progression/gamification-rules";
import {
  computeExpectedGamificationState,
  type ExpectedGamificationEvent,
  type ExpectedGamificationState,
  type GamificationFacts,
} from "../progression/gamification-reconstruction";
import type { ProgressionEventType } from "../progression/progression-types";
import type { UserProgressionStats } from "../progression/progression-types";

export type PersistedGamificationEvent = {
  id: string | number;
  event_type: ProgressionEventType;
  source_table: string;
  source_id: string;
  status_phase: "pending" | "validated" | "rejected";
  weight: number;
  xp_base: number;
  xp_awarded: number;
  occurred_on: string;
  metadata: unknown;
};

export type GamificationReconciliationProfile = {
  xp_total: number | null;
  xp_pending?: number | null;
  xp_validated: number | null;
  current_level: number | null;
  potential_level: number | null;
  current_applied_rules_revision?: number | null;
  last_acknowledged_rules_revision?: number | null;
  updated_at?: string | null;
};

export type GamificationEventChange = {
  id?: string | number;
  logicalId: string;
  sourceTable: string;
  sourceId: string;
  eventType: string;
  xpAwarded: number;
  statusPhase?: "pending" | "validated" | "rejected";
  occurredOn?: string;
  rulesVersion?: string;
  metadata?: Record<string, unknown>;
};

type GamificationFinalProjection = {
  legacyPreserved: GamificationEventChange[];
  currentPreserved: GamificationEventChange[];
  currentRebuilt: GamificationEventChange[];
  eventsAfter: GamificationEventChange[];
  eventsBefore: GamificationEventChange[];
  xp: { total: number; pending: number; validated: number };
  badges: string[];
  milestones: string[];
};

export type GamificationReconciliationPlan = {
  userId: string;
  rulesVersionBefore: string | null | "mixed";
  rulesVersionAfter: string;
  rulesRevisionBefore: number | null;
  rulesRevisionAfter: number;
  xpBefore: number;
  xpExpected: number;
  xpDelta: number;
  levelBefore: number | null;
  levelAfter: number | null;
  eventsToAdd: GamificationEventChange[];
  eventsToUpdate: GamificationEventChange[];
  eventsToRemove: GamificationEventChange[];
  badgesAdded: string[];
  badgesRemoved: string[];
  milestonesAdded: string[];
  milestonesRemoved: string[];
  currentEventCountBefore: number;
  legacyEventCountPreserved: number;
  expected: ExpectedGamificationState;
  currentPersisted: PersistedGamificationEvent[];
  finalProjection: GamificationFinalProjection;
  /** Optional impact projection diff attached by the scientific reconciler. */
  scientificImpact?: {
    methodVersion: string;
    eventsToAdd: number;
    eventsToUpdate: number;
    eventsToRemove: number;
    eligibleSourceRows: number;
    sourceFingerprint: string;
  };
  /** Aggregate-safe values for the administrative V3 preview. */
  v3Projection?: { xp: number; level: number; badges: number; grades: number; protectedRows: number };
  /** Whether the persisted profile already matches the projection used by the writer. */
  profileMatchesProjection?: boolean;
};

export type GamificationReconciliationSnapshot = {
  facts: GamificationFacts;
  expected: ExpectedGamificationState;
  persisted: PersistedGamificationEvent[];
  profile: GamificationReconciliationProfile | null;
  stats: UserProgressionStats;
  plan: GamificationReconciliationPlan;
};

const CURRENT_SOURCE_TABLES = new Set([
  "actions",
  "action_milestones",
  "action_participants",
  "action_collection_part_decisions",
  "user_visited_places",
  "quiz_type_progress",
  "quiz_type_balance_progress",
  "clean_zones",
  "trash_spotter_spots",
  "admin_operations_audit",
  "referral_contributions",
  "action_geometry_contributions",
  "spogomi_recognition_attestations",
  "community_bug_reports",
  "engagement_composite",
  "action_role_attestations",
  "economy_proofs",
]);

function asGamificationMetadata(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function eventIdentity(
  userId: string,
  event: Pick<PersistedGamificationEvent, "event_type" | "source_table" | "source_id" | "status_phase" | "metadata">,
): string {
  const metadata = asGamificationMetadata(event.metadata);
  if (typeof metadata.logicalId === "string" && metadata.logicalId.length > 0) {
    return metadata.logicalId;
  }
  const mechanicId = typeof metadata.mechanicId === "string"
    ? metadata.mechanicId
    : event.event_type;
  const threshold = typeof metadata.threshold === "number" ? metadata.threshold : "";
  return [userId, mechanicId, event.source_table, event.source_id, threshold, event.status_phase].join(":");
}

function isCurrentOwnedEvent(
  event: PersistedGamificationEvent,
  rules: GamificationRulesV1,
): boolean {
  const metadata = asGamificationMetadata(event.metadata);
  if (metadata.gamificationEngine === "CURRENT_RECONCILABLE") return true;
  const rule = rules.mechanics.find((candidate) => candidate.eventType === event.event_type);
  return Boolean(rule && rule.category !== "NON_GAMIFIED" && CURRENT_SOURCE_TABLES.has(event.source_table));
}

function isRebuildableV3Event(event: PersistedGamificationEvent, rules: GamificationRulesV1): boolean {
  const metadata = asGamificationMetadata(event.metadata);
  const mechanic = typeof metadata.mechanicId === "string"
    ? rules.mechanics.find((rule) => rule.mechanicId === metadata.mechanicId)
    : undefined;
  if (mechanic?.category === "NON_GAMIFIED") return false;
  if (metadata.gamificationEngine === "CURRENT_RECONCILABLE" && !mechanic) return false;
  return isCurrentOwnedEvent(event, rules) ||
    (REPLACED_ECONOMY_EVENT_TYPES.has(event.event_type) && CURRENT_SOURCE_TABLES.has(event.source_table));
}

function eventsDiffer(left: PersistedGamificationEvent, right: ExpectedGamificationEvent): boolean {
  return left.event_type !== right.eventType ||
    left.source_table !== right.sourceTable ||
    left.source_id !== right.sourceId ||
    left.status_phase !== right.statusPhase ||
    Number(left.weight) !== right.weight ||
    Number(left.xp_base) !== right.xpBase ||
    Number(left.xp_awarded) !== right.xpAwarded ||
    left.occurred_on !== right.occurredOn ||
    !isDeepStrictEqual(asGamificationMetadata(left.metadata), JSON.parse(JSON.stringify(right.metadata)));
}

function finiteNumber(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function sumEvents(events: readonly PersistedGamificationEvent[], validatedOnly = false): number {
  return events.reduce((sum, event) => {
    if (validatedOnly && event.status_phase !== "validated") return sum;
    return sum + finiteNumber(event.xp_awarded);
  }, 0);
}

function changeFromExpected(event: ExpectedGamificationEvent): GamificationEventChange {
  return {
    logicalId: event.logicalId,
    sourceTable: event.sourceTable,
    sourceId: event.sourceId,
    eventType: event.eventType,
    xpAwarded: event.xpAwarded,
    statusPhase: event.statusPhase,
    occurredOn: event.occurredOn,
    rulesVersion: typeof event.metadata.rulesVersion === "string"
      ? event.metadata.rulesVersion
      : undefined,
    metadata: event.metadata,
  };
}

function changeFromPersisted(
  userId: string,
  event: PersistedGamificationEvent,
): GamificationEventChange {
  const metadata = asGamificationMetadata(event.metadata);
  return {
    id: event.id,
    logicalId: eventIdentity(userId, event),
    sourceTable: event.source_table,
    sourceId: event.source_id,
    eventType: event.event_type,
    xpAwarded: finiteNumber(event.xp_awarded),
    statusPhase: event.status_phase,
    occurredOn: event.occurred_on,
    rulesVersion: typeof metadata.rulesVersion === "string" ? metadata.rulesVersion : undefined,
    metadata,
  };
}

function versionsBefore(
  events: readonly PersistedGamificationEvent[],
): string | null | "mixed" {
  const versions = new Set(
    events
      .map((event) => asGamificationMetadata(event.metadata).rulesVersion)
      .filter((version): version is string => typeof version === "string" && version.length > 0),
  );
  if (versions.size === 0) return null;
  if (versions.size === 1) return [...versions][0] ?? null;
  return "mixed";
}

function compareCanonicalStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function ruleForProjection(event: PersistedGamificationEvent | GamificationEventChange, rules: GamificationRulesV1) {
  const mechanicId = asGamificationMetadata(event.metadata).mechanicId;
  const eventType = "event_type" in event ? event.event_type : event.eventType;
  const matches = rules.mechanics.filter((rule) => rule.eventType === eventType);
  return typeof mechanicId === "string"
    ? matches.find((rule) => rule.mechanicId === mechanicId)
    : matches.length === 1 ? matches[0] : undefined;
}

function persistedBadgeIds(
  current: readonly (PersistedGamificationEvent | GamificationEventChange)[],
  rules: GamificationRulesV1,
): string[] {
  const ids = new Set<string>();
  for (const event of current) {
    const metadata = asGamificationMetadata(event.metadata);
    const badgeId = metadata.badgeId;
    if (typeof badgeId === "string" && badgeId.length > 0) ids.add(badgeId);
    const rule = ruleForProjection(event, rules);
    if (rule?.badgeId) ids.add(rule.badgeId);
  }
  return [...ids].sort(compareCanonicalStrings);
}

function persistedMilestoneIds(
  current: readonly (PersistedGamificationEvent | GamificationEventChange)[],
  rules: GamificationRulesV1,
): string[] {
  const ids = new Set<string>();
  for (const event of current) {
    const metadata = asGamificationMetadata(event.metadata);
    const eventType = "event_type" in event ? event.event_type : event.eventType;
    const rule = ruleForProjection(event, rules);
    const milestoneId = metadata.milestoneId;
    if (typeof milestoneId === "string" && milestoneId.length > 0) {
      ids.add(milestoneId);
      continue;
    }
    if (rule?.category !== "XP_MILESTONE" && rule?.category !== "BADGE_ONLY") continue;
    ids.add(typeof milestoneId === "string" && milestoneId.length > 0
      ? milestoneId
      : rule?.milestoneId ?? rule?.mechanicId ?? eventType);
  }
  return [...ids].sort(compareCanonicalStrings);
}

function difference(left: readonly string[], right: readonly string[]): string[] {
  const rightSet = new Set(right);
  return left.filter((value) => !rightSet.has(value)).sort(compareCanonicalStrings);
}

function levelsForPlan(
  params: {
    profile?: GamificationReconciliationProfile | null;
    stats?: UserProgressionStats | null;
  },
  validatedBefore: number,
  validatedExpected: number,
): { levelBefore: number; levelAfter: number } {
  const levelBefore = params.profile?.current_level ?? (
    params.stats ? computeCurrentLevel(validatedBefore) : 1
  );
  const levelAfter = params.stats
    ? computeCurrentLevel(validatedExpected)
    : params.profile?.current_level ?? 1;
  return { levelBefore, levelAfter };
}

function diffCurrentAndExpectedEvents(
  userId: string,
  rules: GamificationRulesV1,
  expected: ExpectedGamificationState,
  persisted: readonly PersistedGamificationEvent[],
  rebuildV3 = false,
) {
  const currentPersisted = persisted.filter((event) => rebuildV3
    ? isRebuildableV3Event(event, rules)
    : isCurrentOwnedEvent(event, rules));
  const preservedMechanics = new Set(expected.preservedMechanicIds);
  const byIdentity = new Map<string, PersistedGamificationEvent>();
  const eventsToRemove: GamificationEventChange[] = [];

  for (const event of currentPersisted) {
    const metadata = asGamificationMetadata(event.metadata);
    const mechanicId = typeof metadata.mechanicId === "string"
      ? metadata.mechanicId
      : rules.mechanics.find((rule) => rule.eventType === event.event_type)?.mechanicId;
    if (mechanicId && preservedMechanics.has(mechanicId)) continue;
    const identity = eventIdentity(userId, event);
    if (byIdentity.has(identity)) {
      eventsToRemove.push(changeFromPersisted(userId, event));
      continue;
    }
    byIdentity.set(identity, event);
  }

  const eventsToAdd: GamificationEventChange[] = [];
  const eventsToUpdate: GamificationEventChange[] = [];
  for (const expectedEvent of expected.events) {
    if (preservedMechanics.has(expectedEvent.mechanicId)) continue;
    const existing = byIdentity.get(expectedEvent.logicalId);
    if (!existing) {
      eventsToAdd.push(changeFromExpected(expectedEvent));
    } else if (eventsDiffer(existing, expectedEvent)) {
      eventsToUpdate.push({ ...changeFromExpected(expectedEvent), id: existing.id });
    }
  }

  const expectedIds = new Set(expected.events.map((event) => event.logicalId));
  for (const event of byIdentity.values()) {
    const identity = eventIdentity(userId, event);
    if (!expectedIds.has(identity)) eventsToRemove.push(changeFromPersisted(userId, event));
  }

  return { currentPersisted, eventsToAdd, eventsToUpdate, eventsToRemove };
}

function preservedEvents(
  expected: ExpectedGamificationState,
  current: readonly PersistedGamificationEvent[],
  rules: GamificationRulesV1,
): PersistedGamificationEvent[] {
  if (expected.preservedMechanicIds.length === 0) return [];
  const preserved = new Set(expected.preservedMechanicIds);
  return current.filter((event) => {
    const metadata = asGamificationMetadata(event.metadata);
    const mechanicId = typeof metadata.mechanicId === "string"
      ? metadata.mechanicId
      : rules.mechanics.find((rule) => rule.eventType === event.event_type)?.mechanicId;
    return mechanicId !== undefined && preserved.has(mechanicId);
  });
}

/** Builds a deterministic, read-only diff. It never touches Supabase. */
export function buildGamificationReconciliationPlan(params: {
  userId: string;
  rules: GamificationRulesV1;
  expected: ExpectedGamificationState;
  persisted: readonly PersistedGamificationEvent[];
  profile?: GamificationReconciliationProfile | null;
  stats?: UserProgressionStats | null;
  /** Administrative reconstruction requires a complete canonical V3 source snapshot. */
  rebuildV3?: GamificationFacts;
}): GamificationReconciliationPlan {
  if (params.rebuildV3 && (params.rebuildV3.userId !== params.userId ||
    params.rebuildV3.economyV3?.policyVersion !== ECONOMY_POLICY_VERSION)) {
    throw new Error("V3_CANONICAL_SOURCES_UNAVAILABLE");
  }
  const {
    currentPersisted,
    eventsToAdd,
    eventsToUpdate,
    eventsToRemove,
  } = diffCurrentAndExpectedEvents(
    params.userId,
    params.rules,
    params.expected,
    params.persisted,
    Boolean(params.rebuildV3),
  );

  const currentSet = new Set(currentPersisted);
  const legacy = params.persisted.filter((event) => !currentSet.has(event));
  const preserved = preservedEvents(params.expected, currentPersisted, params.rules);
  if (params.rebuildV3) {
    // Preserved mechanics may contain awards whose canonical evidence is unavailable.
    // Refuse the reconstruction rather than carry old amounts or retract them.
    const unavailableMechanics = new Set(params.expected.preservedMechanicIds);
    const hasUnavailableEvidence = params.persisted.some((event) => {
      const metadata = asGamificationMetadata(event.metadata);
      const mechanicId = typeof metadata.mechanicId === "string" ? metadata.mechanicId
        : params.rules.mechanics.find((rule) => rule.eventType === event.event_type)?.mechanicId;
      return Boolean(mechanicId && unavailableMechanics.has(mechanicId)) ||
        (event.event_type === "moderation_tier_unlock" && unavailableMechanics.has("moderation"));
    });
    if (preserved.length > 0 || hasUnavailableEvidence || params.expected.preservedMechanicIds.some((id) =>
      id !== "learning" && id !== "moderation") ||
      params.rebuildV3.sourceFacts.some((fact) => fact.mechanicId === "learning")) {
      throw new Error("V3_PRESERVED_SOURCE_UNAVAILABLE");
    }
    if (legacy.some((event) => Number(event.xp_awarded) !== 0)) {
      throw new Error("V3_UNCLASSIFIED_LEDGER_XP");
    }
  }
  const activeExpected = params.expected.events.filter((event) =>
    !params.expected.preservedMechanicIds.includes(event.mechanicId),
  );
  const legacyProjection = legacy.map((event) => changeFromPersisted(params.userId, event));
  const currentPreservedProjection = preserved.map((event) => changeFromPersisted(params.userId, event));
  const currentRebuiltProjection = activeExpected.map(changeFromExpected);
  const projectedEvents = [
    ...legacyProjection,
    ...currentPreservedProjection,
    ...currentRebuiltProjection,
  ];
  const projectionXp = projectedEvents.reduce((totals, event) => {
    if (!params.rebuildV3 || event.statusPhase === "validated" || event.statusPhase === "pending") {
      totals.total += event.xpAwarded;
    }
    if (event.statusPhase === "pending") totals.pending += event.xpAwarded;
    if (event.statusPhase === "validated") totals.validated += event.xpAwarded;
    return totals;
  }, { total: 0, pending: 0, validated: 0 });
  const xpBefore = sumEvents(params.persisted);
  const xpExpected = projectionXp.total;
  const validatedBefore = sumEvents(params.persisted, true);
  const validatedExpected = projectionXp.validated;
  const levels = levelsForPlan(
    params,
    validatedBefore,
    validatedExpected,
  );
  const levelBefore = levels.levelBefore;
  const levelAfter = params.rebuildV3 ? computePotentialLevel(validatedExpected) : levels.levelAfter;
  const eventsBefore = params.persisted.map((event) => changeFromPersisted(params.userId, event));
  const beforeBadges = persistedBadgeIds(eventsBefore, params.rules);
  const afterBadges = persistedBadgeIds(projectedEvents, params.rules);
  const beforeMilestones = persistedMilestoneIds(eventsBefore, params.rules);
  const afterMilestones = persistedMilestoneIds(projectedEvents, params.rules);
  const finalProjection: GamificationFinalProjection = {
    legacyPreserved: legacyProjection,
    currentPreserved: currentPreservedProjection,
    currentRebuilt: currentRebuiltProjection,
    eventsAfter: projectedEvents,
    eventsBefore,
    xp: projectionXp,
    badges: afterBadges,
    milestones: afterMilestones,
  };

  return {
    userId: params.userId,
    rulesVersionBefore: versionsBefore(currentPersisted),
    rulesVersionAfter: params.rules.version,
    rulesRevisionBefore: params.profile?.current_applied_rules_revision ?? null,
    rulesRevisionAfter: !params.rebuildV3 && params.expected.preservedMechanicIds.length > 0
      ? params.profile?.current_applied_rules_revision ?? params.rules.rulesRevision
      : params.rules.rulesRevision,
    xpBefore,
    xpExpected,
    xpDelta: xpExpected - xpBefore,
    levelBefore,
    levelAfter,
    eventsToAdd,
    eventsToUpdate,
    eventsToRemove,
    badgesAdded: difference(afterBadges, beforeBadges),
    badgesRemoved: difference(beforeBadges, afterBadges),
    milestonesAdded: difference(afterMilestones, beforeMilestones),
    milestonesRemoved: difference(beforeMilestones, afterMilestones),
    currentEventCountBefore: currentPersisted.length,
    legacyEventCountPreserved: legacy.length,
    expected: params.expected,
    currentPersisted,
    finalProjection,
    profileMatchesProjection: Boolean(params.profile &&
      params.profile.xp_total === projectionXp.total &&
      params.profile.xp_pending === projectionXp.pending &&
      params.profile.xp_validated === projectionXp.validated &&
      params.profile.current_level === (levelAfter ?? 1) &&
      params.profile.potential_level === computePotentialLevel(projectionXp.validated) &&
      params.profile.current_applied_rules_revision === (!params.rebuildV3 && params.expected.preservedMechanicIds.length > 0
        ? params.profile.current_applied_rules_revision ?? params.rules.rulesRevision
        : params.rules.rulesRevision)),
    ...(params.rebuildV3 ? {
      v3Projection: {
        xp: validatedExpected,
        level: levelAfter,
        badges: afterBadges.length,
        grades: params.rebuildV3.economyV3?.progressions.filter((row) => row.gradeRank > 0).length ?? 0,
        protectedRows: legacy.length,
      },
    } : {}),
  };
}

export async function loadPersistedGamificationEvents(
  supabase: SupabaseClient,
  userId: string,
): Promise<PersistedGamificationEvent[]> {
  return loadCompleteGamificationRows<PersistedGamificationEvent>("progression_events", (from, to) =>
    supabase
      .from("progression_events")
      .select("id, event_type, source_table, source_id, status_phase, weight, xp_base, xp_awarded, occurred_on, metadata", { count: "exact" })
      .eq("user_id", userId)
      .order("id", { ascending: true })
      .range(from, to),
  );
}

async function loadProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<GamificationReconciliationProfile | null> {
  const result = await supabase
    .from("progression_profiles")
    .select("xp_total, xp_pending, xp_validated, current_level, potential_level, current_applied_rules_revision, last_acknowledged_rules_revision")
    .eq("user_id", userId)
    .maybeSingle();
  if (result.error) throw new Error(result.error.message);
  return result.data as GamificationReconciliationProfile | null;
}

/** Read-only snapshot used by dry-runs and by the administrator runner. */
export async function loadGamificationReconciliationSnapshot(
  supabase: SupabaseClient,
  userId: string,
  rules: GamificationRulesV1 = GAMIFICATION_RULES_V1,
  options: { rebuildV3?: boolean } = {},
): Promise<GamificationReconciliationSnapshot> {
  const [facts, persisted, profile, stats] = await Promise.all([
    loadCurrentGamificationFacts(supabase, userId, { readOnlyAuthorization: true }),
    loadPersistedGamificationEvents(supabase, userId),
    loadProfile(supabase, userId),
    loadUserProgressionStats(supabase, userId),
  ]);
  const expected = computeExpectedGamificationState(userId, facts, rules);
  const plan = buildGamificationReconciliationPlan({
    userId,
    rules,
    expected,
    persisted,
    profile,
    stats,
    ...(options.rebuildV3 ? { rebuildV3: facts } : {}),
  });
  return { facts, expected, persisted, profile, stats, plan };
}
