export type CollectionMetricEligibility = "yes" | "no" | "unknown";
export type CollectionEligibilityByMetric = { waste: CollectionMetricEligibility; butts: CollectionMetricEligibility };
export type CollectionEligibilityVersion = "collectors-v1" | "metric-eligibility-v1";
export type CollectionMetric = "waste" | "butts";

export function resolveCollectionMetricEligibility(
  version: CollectionEligibilityVersion | null,
  explicit: CollectionEligibilityByMetric | null | undefined,
  legacy: "collected" | "not_collected" | null | undefined,
  metric: CollectionMetric,
): CollectionMetricEligibility {
  if (version === "metric-eligibility-v1") return explicit?.[metric] ?? "unknown";
  return legacy === "collected" ? "yes" : legacy === "not_collected" ? "no" : "unknown";
}

export function selectQuoteEligible<T>(
  participants: T[],
  eligibilityOf: (participant: T) => CollectionMetricEligibility,
  version: CollectionEligibilityVersion | null,
  collectorsCount: number | null,
): T[] {
  if (version === "metric-eligibility-v1") {
    const complete = participants.length > 0 && participants.every((participant) => eligibilityOf(participant) !== "unknown");
    return complete ? participants.filter((participant) => eligibilityOf(participant) === "yes") : [];
  }
  if (!version) return participants;
  const eligibleCount = participants.filter((participant) => eligibilityOf(participant) === "yes").length;
  return collectorsCount !== null && collectorsCount > 0 && eligibleCount === collectorsCount
    ? participants.filter((participant) => eligibilityOf(participant) === "yes")
    : [];
}

export function hasEligibilityMeasurementConflict(
  eligibility: CollectionMetricEligibility,
  hasPositiveMetricMeasurement: boolean,
  version: CollectionEligibilityVersion | null,
  requireCollectedMeasurements: boolean,
): boolean {
  return (version !== null || requireCollectedMeasurements) && hasPositiveMetricMeasurement &&
    (eligibility === "no" || (requireCollectedMeasurements && eligibility !== "yes"));
}

export function hasAnyEligibilityMeasurementConflict<T>(
  participants: T[],
  eligibilityOf: (participant: T) => CollectionMetricEligibility,
  hasPositiveMetricMeasurement: (participant: T) => boolean,
  version: CollectionEligibilityVersion | null,
  requireCollectedMeasurements: boolean,
): boolean {
  return participants.some((participant) => {
    const eligibility = eligibilityOf(participant);
    const hasPositiveMeasurement = hasPositiveMetricMeasurement(participant);
    return version === "metric-eligibility-v1"
      ? hasEligibilityMeasurementConflict(eligibility, hasPositiveMeasurement, version, requireCollectedMeasurements)
      : (version !== null || requireCollectedMeasurements) && hasPositiveMeasurement &&
        (eligibility === "no" || (requireCollectedMeasurements && eligibility !== "yes"));
  });
}

export function exceedsCollectorCount<T>(
  participants: T[],
  isCollector: (participant: T) => boolean,
  collectorsCount: number | null,
): boolean {
  return collectorsCount !== null && participants.filter(isCollector).length > collectorsCount;
}
