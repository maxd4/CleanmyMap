import type { PedestrianRiskProjectionSegment, PedestrianRiskProjectionSnapshot } from "@/lib/geo/pedestrian-risk-projection";
import type { RoutePlannerCandidate } from "./route-planner";
import type {
  RoutePollutionPotentialGroupInput,
  RoutePollutionPotentialRouteInput,
  RoutePollutionPotentialCategory,
  RoutePollutionPotentialCategoryResult,
  RoutePollutionPotentialConfidence,
  RoutePollutionPotentialIndex,
  RoutePollutionPotentialStatus,
  RoutePollutionReference,
} from "./route-pollution-potential-types";

type Category = "waste" | "cigaretteButts";
export type CategoryValues = Record<Category, number | null>;
type SegmentStats = {
  uniqueSegmentCount: number;
  collectionLengthM: number;
  values: CategoryValues;
  coveredLengthM: Record<Category, number>;
  availableSegmentCount: Record<Category, number>;
  confidenceScore: Record<Category, number | null>;
};

export const ROUTE_REFERENCE_LENGTH_TOLERANCE = 0.25;
export const ROUTE_REFERENCE_COORDINATE_TOLERANCE = 1e-6;
export const ROUTE_REFERENCE_BUDGET_TOLERANCE_MINUTES = 5;

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}
export function round(value: number, digits = 2): number {
  return Number(value.toFixed(digits));
}
export function finitePositive(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) && value > 0 ? value : null;
}
export function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id) => id.trim().length > 0))].sort();
}
export function projectionSegmentMap(projection: PedestrianRiskProjectionSnapshot): Map<string, PedestrianRiskProjectionSegment> {
  return new Map(projection.segments.map((segment) => [segment.projectionSegmentId, segment]));
}
type WeightedStatsAccumulator = {
  weightedTotals: Record<Category, number>;
  coveredLengthM: Record<Category, number>;
  availableSegmentCount: Record<Category, number>;
  confidenceTotals: Record<Category, number>;
  confidenceLengths: Record<Category, number>;
};
function addSegmentCategoryStats(segment: PedestrianRiskProjectionSegment, lengthM: number, category: Category, totals: WeightedStatsAccumulator): void {
  const risk = category === "waste" ? segment.wasteRisk : segment.cigaretteButtRisk;
  const confidence = category === "waste" ? segment.wasteConfidence : segment.cigaretteButtConfidence;
  if (segment.riskStatus !== "predicted" || risk === null || !Number.isFinite(risk)) return;
  totals.weightedTotals[category] += risk * lengthM;
  totals.coveredLengthM[category] += lengthM;
  totals.availableSegmentCount[category] += 1;
  if (confidence && Number.isFinite(confidence.score)) {
    totals.confidenceTotals[category] += confidence.score * lengthM;
    totals.confidenceLengths[category] += lengthM;
  }
}
function addProjectionSegmentStats(segment: PedestrianRiskProjectionSegment, lengthM: number, totals: WeightedStatsAccumulator): void {
  for (const category of ["waste", "cigaretteButts"] as const) addSegmentCategoryStats(segment, lengthM, category, totals);
}
export function weightedSegmentStats(segmentIds: readonly string[], segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>): SegmentStats {
  const ids = uniqueIds(segmentIds);
  const values: CategoryValues = { waste: null, cigaretteButts: null };
  const weightedTotals: Record<Category, number> = {
    waste: 0,
    cigaretteButts: 0,
  };
  const coveredLengthM: Record<Category, number> = {
    waste: 0,
    cigaretteButts: 0,
  };
  const availableSegmentCount: Record<Category, number> = {
    waste: 0,
    cigaretteButts: 0,
  };
  const confidenceTotals: Record<Category, number> = {
    waste: 0,
    cigaretteButts: 0,
  };
  const confidenceLengths: Record<Category, number> = {
    waste: 0,
    cigaretteButts: 0,
  };
  const totals: WeightedStatsAccumulator = { weightedTotals, coveredLengthM, availableSegmentCount, confidenceTotals, confidenceLengths };
  let collectionLengthM = 0;
  let validSegmentCount = 0;

  for (const id of ids) {
    const segment = segments.get(id);
    const lengthM = finitePositive(segment?.lengthM);
    if (!segment || lengthM === null) continue;
    validSegmentCount += 1;
    collectionLengthM += lengthM;
    addProjectionSegmentStats(segment, lengthM, totals);
  }

  for (const category of ["waste", "cigaretteButts"] as const) {
    if (coveredLengthM[category] > 0) values[category] = weightedTotals[category] / coveredLengthM[category];
  }
  return {
    uniqueSegmentCount: validSegmentCount,
    collectionLengthM,
    values,
    coveredLengthM,
    availableSegmentCount,
    confidenceScore: {
      waste: confidenceLengths.waste > 0 ? confidenceTotals.waste / confidenceLengths.waste : null,
      cigaretteButts: confidenceLengths.cigaretteButts > 0 ? confidenceTotals.cigaretteButts / confidenceLengths.cigaretteButts : null,
    },
  };
}
export function mixedValue(values: CategoryValues): number | null {
  const available = Object.values(values).filter((value): value is number => value !== null);
  return available.length > 0 ? available.reduce((sum, value) => sum + value, 0) / available.length : null;
}
function confidenceFor(score: number | null): RoutePollutionPotentialConfidence {
  if (score === null) return { level: "unknown", score: null, source: "unavailable" };
  const normalizedScore = round(clamp(score, 0, 1), 3);
  return {
    level: normalizedScore >= 0.75 ? "high" : normalizedScore >= 0.5 ? "medium" : "low",
    score: normalizedScore,
    source: "segment_projection",
  };
}
function combineConfidence(values: readonly RoutePollutionPotentialCategoryResult[]): RoutePollutionPotentialConfidence {
  const available = values.filter((item) => item.confidence.score !== null);
  if (available.length === 0) return confidenceFor(null);
  return confidenceFor(available.reduce((sum, item) => sum + (item.confidence.score ?? 0), 0) / available.length);
}
function relativeValue(raw: number | null, reference: number | null): number | null {
  if (raw === null || reference === null || reference <= 0) return null;
  return round(clamp((raw / reference) * 100));
}
function categoryMissingReasons(category: Category, stats: SegmentStats, reference: RoutePollutionReference | null, reasonWhenUnavailable: string): string[] {
  const rawProjectionIndex = stats.values[category];
  const missingReasons: string[] = [];
  if (stats.uniqueSegmentCount === 0) missingReasons.push("no_unique_collection_segments");
  if (rawProjectionIndex === null) missingReasons.push(reasonWhenUnavailable);
  if (rawProjectionIndex !== null && !reference) missingReasons.push("reference_catalog_unavailable");
  if (rawProjectionIndex !== null && reference && reference.rawProjectionIndex[category] === null) {
    missingReasons.push("reference_category_unavailable");
  }
  return [...new Set(missingReasons)];
}
function categoryResult(category: Category, stats: SegmentStats, reference: RoutePollutionReference | null, reasonWhenUnavailable: string): RoutePollutionPotentialCategoryResult {
  const rawProjectionIndex = stats.values[category];
  const coveredLengthM = stats.coveredLengthM[category];
  const coverageRatio = stats.collectionLengthM > 0 ? round(coveredLengthM / stats.collectionLengthM, 4) : null;
  const value = relativeValue(rawProjectionIndex, reference?.rawProjectionIndex[category] ?? null);
  const status: RoutePollutionPotentialStatus = value === null ? "unavailable" : coverageRatio !== null && coverageRatio < 1 ? "partial" : "available";
  return {
    value,
    rawProjectionIndex: rawProjectionIndex === null ? null : round(rawProjectionIndex),
    status,
    uniqueSegmentCount: stats.uniqueSegmentCount,
    availableSegmentCount: stats.availableSegmentCount[category],
    collectionLengthM: round(stats.collectionLengthM),
    coveredLengthM: round(coveredLengthM),
    coverageRatio,
    confidence: confidenceFor(stats.confidenceScore[category]),
    missingReasons: categoryMissingReasons(category, stats, reference, reasonWhenUnavailable),
  };
}
export function buildIndex(
  segmentIds: readonly string[],
  segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>,
  reference: RoutePollutionReference | null,
  limitations: readonly string[],
  selectedCategory: RoutePollutionPotentialCategory,
): RoutePollutionPotentialIndex {
  const stats = weightedSegmentStats(segmentIds, segments);
  const waste = categoryResult("waste", stats, reference, "waste_category_missing_on_collection_segments");
  const cigaretteButts = categoryResult("cigaretteButts", stats, reference, "cigarette_butts_category_missing_on_collection_segments");
  const mixedRaw = mixedValue({
    waste: stats.values.waste,
    cigaretteButts: stats.values.cigaretteButts,
  });
  const normalizedMixedValue = mixedValue({
    waste: waste.value,
    cigaretteButts: cigaretteButts.value,
  });
  const mixed: RoutePollutionPotentialCategoryResult = {
    value: normalizedMixedValue,
    rawProjectionIndex: mixedRaw === null ? null : round(mixedRaw),
    status:
      normalizedMixedValue === null
        ? "unavailable"
        : waste.status === "partial" || cigaretteButts.status === "partial" || waste.status === "unavailable" || cigaretteButts.status === "unavailable"
          ? "partial"
          : "available",
    uniqueSegmentCount: stats.uniqueSegmentCount,
    availableSegmentCount: Math.max(waste.availableSegmentCount, cigaretteButts.availableSegmentCount),
    collectionLengthM: round(stats.collectionLengthM),
    coveredLengthM: round(Math.max(waste.coveredLengthM, cigaretteButts.coveredLengthM)),
    coverageRatio: stats.collectionLengthM > 0 ? round(Math.max(waste.coveredLengthM, cigaretteButts.coveredLengthM) / stats.collectionLengthM, 4) : null,
    confidence: combineConfidence([waste, cigaretteButts]),
    missingReasons: [...(waste.value === null ? ["waste_category_missing"] : []), ...(cigaretteButts.value === null ? ["cigarette_butts_category_missing"] : []), ...(reference ? [] : ["reference_catalog_unavailable"])],
  };
  const categories = { waste, cigaretteButts, mixed };
  const missingCategories = (Object.entries(categories) as Array<[RoutePollutionPotentialCategory, RoutePollutionPotentialCategoryResult]>).filter(([, result]) => result.value === null).map(([category]) => category);
  const selectedResult = categories[selectedCategory];
  const value = selectedResult.value;
  return {
    value,
    status: selectedResult.status,
    categories,
    uniqueSegmentCount: stats.uniqueSegmentCount,
    collectionLengthM: round(stats.collectionLengthM),
    coveredLengthM: round(Math.max(waste.coveredLengthM, cigaretteButts.coveredLengthM)),
    coverageRatio: stats.collectionLengthM > 0 ? round(Math.max(waste.coveredLengthM, cigaretteButts.coveredLengthM) / stats.collectionLengthM, 4) : null,
    confidence: selectedResult.confidence,
    missingCategories,
    limitations: [...new Set(limitations)],
  };
}

export function selectedSegmentIds(groups: readonly RoutePollutionPotentialGroupInput[], candidates: readonly RoutePlannerCandidate[]): string[][] {
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  return groups.map((group) =>
    uniqueIds(
      group.candidateIds.flatMap((id) => {
        const candidate = byId.get(id);
        return candidate?.family === "predicted" && candidate.evidence.segmentId ? [candidate.evidence.segmentId] : [];
      }),
    ),
  );
}
export function indexLimitations(route: RoutePollutionPotentialRouteInput, reference: RoutePollutionReference | null, catalogMatches: boolean): string[] {
  const limitations = [
    "Indice théorique relatif à une référence, pas une probabilité ni une quantité mesurée.",
    "scoreBreakdown.priority et les scores historiques des actions restent inchangés.",
    "Les segments sont comptés une seule fois par identifiant de projection ; les liaisons et passages répétés ne sont pas valorisés.",
  ];
  if (!route.projection) limitations.push("Projection piétonne absente.");
  if (!route.referenceCatalog) limitations.push("Catalogue de références pré-calculé absent.");
  if (route.referenceCatalog && !catalogMatches) limitations.push("Catalogue de références incompatible avec le snapshot de projection.");
  if (!reference) limitations.push("Aucune référence homogène et réalisable n'est disponible pour ces dimensions.");
  return limitations;
}
