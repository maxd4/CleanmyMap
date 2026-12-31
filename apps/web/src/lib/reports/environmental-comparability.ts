export type EnvironmentalComparisonReasonCode =
  | "indicator_mismatch"
  | "indicator_unknown"
  | "unit_mismatch"
  | "unit_unknown"
  | "method_mismatch"
  | "method_unknown"
  | "measurement_status_unknown"
  | "measurement_status_mismatch"
  | "period_mismatch"
  | "period_unknown"
  | "scope_unknown"
  | "scope_mismatch"
  | "category_unknown"
  | "category_mismatch"
  | "aggregation_unknown"
  | "aggregation_mismatch"
  | "denominator_unknown"
  | "denominator_zero"
  | "coverage_insufficient"
  | "value_unavailable"
  | "provenance_unknown"
  | "dataset_incomplete";

export type EnvironmentalComparisonDescriptor = {
  indicatorId: string | null;
  unit: string | null;
  methodVersion: string | null;
  measurementStatus: string | null;
  periodGranularity: string | null;
  periodDurationDays: number | null;
  scopeKey: string | null;
  categoryKey: string | null;
  aggregation: string | null;
  value?: number | null;
  known?: number | null;
  total?: number | null;
  provenance?: readonly string[];
  datasetStatus?: "complete" | "partial" | "unavailable";
};

export type EnvironmentalComparisonAssessment = {
  status: "comparable" | "unavailable";
  reasons: EnvironmentalComparisonReasonCode[];
};

export type EnvironmentalComparisonEvidence = {
  methodVersion: string;
  scope: string;
  current: { sampleSize: number; coveragePercent: number; provenance: string };
  previous: { sampleSize: number; coveragePercent: number; provenance: string };
  limits: readonly string[];
};

function compareDimension(
  left: string | null,
  right: string | null,
  mismatch: EnvironmentalComparisonReasonCode,
  unknown: EnvironmentalComparisonReasonCode,
): EnvironmentalComparisonReasonCode[] {
  const normalizedLeft = left?.trim() || null;
  const normalizedRight = right?.trim() || null;
  if (!normalizedLeft || !normalizedRight) return [unknown];
  return normalizedLeft === normalizedRight ? [] : [mismatch];
}

function compareMeasurementStatus(left: string | null, right: string | null): EnvironmentalComparisonReasonCode[] {
  if (!left || !right || left === "unknown" || right === "unknown") return ["measurement_status_unknown"];
  return left === right ? [] : ["measurement_status_mismatch"];
}

function comparePeriod(current: EnvironmentalComparisonDescriptor, previous: EnvironmentalComparisonDescriptor): EnvironmentalComparisonReasonCode[] {
  const periodUnknown = !current.periodGranularity || !previous.periodGranularity
    || !Number.isFinite(current.periodDurationDays) || !Number.isFinite(previous.periodDurationDays);
  if (periodUnknown) return ["period_unknown"];
  const periodsMatch = current.periodGranularity === previous.periodGranularity
    && current.periodDurationDays === previous.periodDurationDays;
  return periodsMatch ? [] : ["period_mismatch"];
}

function coverageReasons(descriptor: EnvironmentalComparisonDescriptor): EnvironmentalComparisonReasonCode[] {
  if (!Number.isInteger(descriptor.known) || !Number.isInteger(descriptor.total)) return ["denominator_unknown"];
  if ((descriptor.total ?? 0) <= 0) return ["denominator_zero"];
  return (descriptor.known ?? 0) < (descriptor.total ?? 0) ? ["coverage_insufficient"] : [];
}

function valueAndProvenanceReasons(current: EnvironmentalComparisonDescriptor, previous: EnvironmentalComparisonDescriptor): EnvironmentalComparisonReasonCode[] {
  const reasons: EnvironmentalComparisonReasonCode[] = [];
  if (current.value === null || current.value === undefined || !Number.isFinite(current.value) || previous.value === null || previous.value === undefined || !Number.isFinite(previous.value)) reasons.push("value_unavailable");
  if (!current.provenance?.length || !previous.provenance?.length) reasons.push("provenance_unknown");
  return reasons;
}

export function assessEnvironmentalComparison(
  current: EnvironmentalComparisonDescriptor,
  previous: EnvironmentalComparisonDescriptor,
): EnvironmentalComparisonAssessment {
  const reasons: EnvironmentalComparisonReasonCode[] = [];
  reasons.push(...compareDimension(current.indicatorId, previous.indicatorId, "indicator_mismatch", "indicator_unknown"));
  reasons.push(...compareDimension(current.unit, previous.unit, "unit_mismatch", "unit_unknown"));
  reasons.push(...compareDimension(current.methodVersion, previous.methodVersion, "method_mismatch", "method_unknown"));
  reasons.push(...compareMeasurementStatus(current.measurementStatus, previous.measurementStatus));
  reasons.push(...comparePeriod(current, previous));
  reasons.push(...compareDimension(current.scopeKey, previous.scopeKey, "scope_mismatch", "scope_unknown"));
  reasons.push(...compareDimension(current.categoryKey, previous.categoryKey, "category_mismatch", "category_unknown"));
  reasons.push(...compareDimension(current.aggregation, previous.aggregation, "aggregation_mismatch", "aggregation_unknown"));
  if ((current.datasetStatus !== undefined || previous.datasetStatus !== undefined) && (current.datasetStatus !== "complete" || previous.datasetStatus !== "complete")) reasons.push("dataset_incomplete");

  const hasCoverage = current.known !== undefined || current.total !== undefined || previous.known !== undefined || previous.total !== undefined;
  if (hasCoverage) {
    reasons.push(...coverageReasons(current), ...coverageReasons(previous));
    reasons.push(...valueAndProvenanceReasons(current, previous));
  }

  const uniqueReasons = [...new Set(reasons)];
  return { status: uniqueReasons.length ? "unavailable" : "comparable", reasons: uniqueReasons };
}

export function environmentalComparisonReasonLabel(code: EnvironmentalComparisonReasonCode, locale: "fr" | "en"): string {
  const labels = {
    indicator_mismatch: ["identité d’indicateur différente", "indicator identity differs"],
    indicator_unknown: ["identité d’indicateur inconnue", "indicator identity is unknown"],
    unit_mismatch: ["unités différentes", "units differ"],
    unit_unknown: ["unité inconnue", "unit is unknown"],
    method_mismatch: ["méthodes ou versions différentes", "methods or versions differ"],
    method_unknown: ["méthode ou version inconnue", "method or version is unknown"],
    measurement_status_unknown: ["statut de mesure inconnu", "measurement status is unknown"],
    measurement_status_mismatch: ["statuts de mesure différents", "measurement statuses differ"],
    period_mismatch: ["périodes ou durées différentes", "periods or durations differ"],
    period_unknown: ["période ou durée inconnue", "period or duration is unknown"],
    scope_unknown: ["périmètre inconnu", "scope is unknown"],
    scope_mismatch: ["périmètres différents", "scopes differ"],
    category_unknown: ["catégorie inconnue", "category is unknown"],
    category_mismatch: ["catégories différentes", "categories differ"],
    aggregation_unknown: ["agrégation inconnue", "aggregation is unknown"],
    aggregation_mismatch: ["agrégations différentes", "aggregations differ"],
    denominator_unknown: ["dénominateur inconnu", "denominator is unknown"],
    denominator_zero: ["dénominateur nul", "denominator is zero"],
    coverage_insufficient: ["couverture incomplète", "coverage is incomplete"],
    value_unavailable: ["valeur indisponible", "value is unavailable"],
    provenance_unknown: ["provenance inconnue", "provenance is unknown"],
    dataset_incomplete: ["source partielle ou indisponible", "source is partial or unavailable"],
  } satisfies Record<EnvironmentalComparisonReasonCode, readonly [string, string]>;
  return labels[code][locale === "fr" ? 0 : 1];
}
