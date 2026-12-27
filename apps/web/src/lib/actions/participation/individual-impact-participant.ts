import type { CollectionEligibilityByMetric } from "./collection-eligibility";
import type { IndividualImpactMeasurement } from "./individual-impact";

export type AllocationKind = "individual" | "quote_part" | "unavailable";
export type MetricAllocation = { value: number | null; kind: AllocationKind; exactTotal: number; remaining: number | null; inconsistent: boolean };

export type ConfirmedParticipant = {
  id: string;
  participationStatus: string;
  collectionStatus?: "collected" | "not_collected" | null;
  collectionEligibility?: CollectionEligibilityByMetric | null;
  measurement: IndividualImpactMeasurement | null;
};

export function readMeasuredImpactValues(
  participants: ConfirmedParticipant[],
  read: (measurement: IndividualImpactMeasurement) => number | null,
): { participantId: string; value: number }[] {
  return participants.flatMap((participant) => {
    const value = participant.measurement ? read(participant.measurement) : null;
    return value === null ? [] : [{ participantId: participant.id, value }];
  });
}

export function buildMetricAllocations(
  participants: ConfirmedParticipant[],
  measuredById: Map<string, number>,
  quoteEligibleIds: Set<string>,
  exactTotal: number,
  remaining: number | null,
  inconsistent: boolean,
  quotePart: number | null,
  missingCount: number,
): Map<string, MetricAllocation> {
  const result = new Map<string, MetricAllocation>();
  for (const participant of participants) {
    if (measuredById.has(participant.id)) {
      result.set(participant.id, { value: measuredById.get(participant.id) ?? null, kind: "individual", exactTotal, remaining, inconsistent });
      continue;
    }
    if (!quoteEligibleIds.has(participant.id)) {
      result.set(participant.id, { value: null, kind: "unavailable", exactTotal, remaining, inconsistent });
      continue;
    }
    const value = quotePart ?? (remaining !== null && missingCount > 0 ? remaining / missingCount : null);
    result.set(participant.id, { value, kind: value === null ? "unavailable" : "quote_part", exactTotal, remaining, inconsistent });
  }
  return result;
}

export function hasPositiveMetricMeasurement(
  measurement: IndividualImpactMeasurement | null,
  metric: "waste" | "butts",
): boolean {
  if (!measurement) return false;
  if (metric === "waste") return (measurement.wasteKg ?? 0) > 0;
  return (measurement.comparableButtsCount ?? 0) > 0 || (measurement.cigaretteButtsCount ?? 0) > 0 ||
    (measurement.cigaretteButtsMassKg ?? 0) > 0;
}
