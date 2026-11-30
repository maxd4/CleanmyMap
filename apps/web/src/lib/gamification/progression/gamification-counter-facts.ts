import { explorerTiersThrough, participantTiersThrough } from "../badges/families";
import { occurredOnAtThreshold, occurredOnFrom } from "./gamification-fact-timestamps";
import type { GamificationSourceFact } from "./gamification-reconstruction";

function sourceFact(input: Omit<GamificationSourceFact, "statusPhase">): GamificationSourceFact {
  return { ...input, statusPhase: "validated" };
}

export function appendCounterFacts(
  facts: GamificationSourceFact[],
  userId: string,
  counters: { participationCount: number; visitedPlacesCount: number },
  visitedRows: unknown[],
  participantRows: unknown[],
): void {
  const participationFactRows = participantRows as Array<{ joined_at?: string; updated_at?: string }>;
  const visitedFactRows = visitedRows as Array<{ place_label?: string; created_at?: string }>;
  appendParticipationTierFacts(facts, counters.participationCount, participationFactRows);
  appendExplorationTierFacts(facts, counters.visitedPlacesCount, visitedFactRows);
  appendDiscoveredPlaceFacts(facts, userId, visitedFactRows);
  appendExplorationMilestoneFacts(facts, userId, counters.visitedPlacesCount, visitedFactRows);
}

function appendParticipationTierFacts(
  facts: GamificationSourceFact[], count: number, rows: Array<{ joined_at?: string; updated_at?: string }>,
): void {
  for (const tier of participantTiersThrough(count)) {
    if (tier.threshold > 0 && count >= tier.threshold) {
      facts.push(sourceFact({
        mechanicId: "participation",
        eventType: "participant_tier_unlock",
        sourceTable: "action_participants",
        sourceId: `participant:${tier.id}`,
        occurredOn: occurredOnAtThreshold(rows, tier.threshold, (row) => row.joined_at ?? row.updated_at),
        xpAwarded: tier.xp,
        threshold: tier.threshold,
        badgeId: tier.id,
        metadata: { tier: tier.id },
      }));
    }
  }
}

function appendExplorationTierFacts(facts: GamificationSourceFact[], count: number, rows: Array<{ created_at?: string }>): void {
  for (const tier of explorerTiersThrough(count)) {
    if (tier.min > 0 && count >= tier.min) {
      facts.push(sourceFact({
        mechanicId: "exploration",
        eventType: "explorer_tier_unlock",
        sourceTable: "user_visited_places",
        sourceId: `tier:${tier.id}`,
        occurredOn: occurredOnAtThreshold(rows, tier.min, (row) => row.created_at),
        xpAwarded: 1,
        threshold: tier.min,
        badgeId: tier.id,
        metadata: { tier: tier.id },
      }));
    }
  }
}

function appendDiscoveredPlaceFacts(facts: GamificationSourceFact[], userId: string, rows: Array<{ place_label?: string; created_at?: string }>): void {
  for (const row of rows) {
    const placeLabel = row.place_label?.trim().toLowerCase();
    if (!placeLabel) continue;
    facts.push(sourceFact({
      mechanicId: "exploration",
      eventType: "new_place_discovered",
      sourceTable: "user_visited_places",
      sourceId: `${userId}:${placeLabel}`,
      occurredOn: occurredOnFrom(row.created_at),
      xpAwarded: 1,
      metadata: { locationLabel: placeLabel },
    }));
  }
}

function appendExplorationMilestoneFacts(facts: GamificationSourceFact[], userId: string, count: number, rows: Array<{ created_at?: string }>): void {
  for (const milestone of [5, 10, 15, 20, 25, 30, 35, 40, 45, 50].filter((value) => count >= value)) {
    facts.push(sourceFact({
      mechanicId: "exploration",
      eventType: "new_place_milestone",
      sourceTable: "user_visited_places",
      sourceId: `${userId}:milestone:${milestone}`,
      occurredOn: occurredOnAtThreshold(rows, milestone, (row) => row.created_at),
      xpAwarded: 1,
      threshold: milestone,
      metadata: { milestone },
    }));
  }
}
