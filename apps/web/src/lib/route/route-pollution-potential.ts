import type { PedestrianRiskProjectionSegment, PedestrianRiskProjectionSnapshot } from "@/lib/geo/pedestrian-risk-projection";
import type { RoutePickupPreference } from "./route-pickup-preference";
import {
  buildIndex,
  finitePositive,
  mixedValue,
  projectionSegmentMap,
  round,
  uniqueIds,
  weightedSegmentStats,
  selectedSegmentIds,
  indexLimitations,
  ROUTE_REFERENCE_COORDINATE_TOLERANCE,
  ROUTE_REFERENCE_LENGTH_TOLERANCE,
  ROUTE_REFERENCE_BUDGET_TOLERANCE_MINUTES,
  type CategoryValues,
} from "./route-pollution-potential-index";
import { ROUTE_POLLUTION_POTENTIAL_SCHEMA_VERSION, ROUTE_POLLUTION_REFERENCE_CATALOG_SCHEMA_VERSION } from "./route-pollution-potential-validation";
import type {
  HistoricalMeasurement,
  ReferenceGeometryInput,
  RouteHistoricalPollutionReferenceInput,
  RoutePollutionPotential,
  RoutePollutionPotentialCategory,
  RoutePollutionPotentialCategoryResult,
  RoutePollutionPotentialConfidence,
  RoutePollutionPotentialIndex,
  RoutePollutionPotentialRouteInput,
  RoutePollutionPotentialStatus,
  RoutePollutionReference,
  RoutePollutionReferenceCatalog,
  RoutePollutionReferenceComparison,
  RoutePollutionReferenceKind,
  RouteTheoreticalPollutionReferenceInput,
} from "./route-pollution-potential-types";

export type {
  RouteHistoricalPollutionReferenceInput,
  RoutePollutionPotential,
  RoutePollutionPotentialCategoryResult,
  RoutePollutionPotentialConfidence,
  RoutePollutionPotentialIndex,
  RoutePollutionPotentialRouteInput,
  RoutePollutionPotentialStatus,
  RoutePollutionReference,
  RoutePollutionReferenceCatalog,
  RoutePollutionReferenceComparison,
  RouteTheoreticalPollutionReferenceInput,
};
export const ROUTE_POLLUTION_REFERENCE_COMPARISON_METHOD_VERSION = "route-pollution-potential-comparison-v1" as const;

function referenceStrength(values: CategoryValues, preference: RoutePickupPreference): number | null {
  const relevant = preference === "waste" ? [values.waste] : preference === "cigarette_butts" ? [values.cigaretteButts] : [values.waste, values.cigaretteButts];
  const available = relevant.filter((value): value is number => value !== null);
  if (available.length === 0) return null;
  return available.reduce((sum, value) => sum + value, 0) / available.length;
}
function referenceCategoryValues(segmentIds: readonly string[], segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>): CategoryValues {
  const stats = weightedSegmentStats(segmentIds, segments);
  return stats.values;
}
function networkPathIsDirectedAndContinuous(geometry: ReferenceGeometryInput, segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>): boolean {
  if (geometry.edgeKeys.length === 0) return false;
  let previousToNodeId: string | null = null;
  const edges = geometry.edgeKeys.map((edgeKey) => {
    const edge = [...segments.values()].find((candidate) => candidate.edgeKey === edgeKey && (previousToNodeId === null || candidate.fromNodeId === previousToNodeId));
    if (edge) previousToNodeId = edge.toNodeId;
    return edge;
  });
  if (edges.some((edge) => !edge || edge.riskStatus !== "predicted" || !finitePositive(edge.lengthM))) return false;
  return edges.length > 0;
}
function geometryFollowsEdgeSequence(geometry: ReferenceGeometryInput, segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>): boolean {
  let previousToNodeId: string | null = null;
  const orderedSegments = geometry.edgeKeys.map((edgeKey) => {
    const segment = [...segments.values()].find((candidate) => candidate.edgeKey === edgeKey && (previousToNodeId === null || candidate.fromNodeId === previousToNodeId));
    if (segment) previousToNodeId = segment.toNodeId;
    return segment;
  });
  if (orderedSegments.some((segment) => !segment)) return false;
  const validatedSegments = orderedSegments.filter((segment): segment is PedestrianRiskProjectionSegment => segment !== undefined);
  const expectedWithJunctions = validatedSegments.flatMap((segment) => segment.coordinates);
  const expectedWithoutJunctions = validatedSegments.flatMap((segment, index) => (index === 0 ? segment.coordinates : segment.coordinates.slice(1)));
  return [expectedWithJunctions, expectedWithoutJunctions].some(
    (expected) =>
      expected.length === geometry.coordinates.length &&
      expected.every((coordinate, index) => {
        const actual = geometry.coordinates[index];
        return actual !== undefined && Math.abs(actual[0] - coordinate[0]) <= ROUTE_REFERENCE_COORDINATE_TOLERANCE && Math.abs(actual[1] - coordinate[1]) <= ROUTE_REFERENCE_COORDINATE_TOLERANCE;
      }),
  );
}
function selectedSegmentsFollowPath(geometry: ReferenceGeometryInput, segmentIds: readonly string[], segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>): boolean {
  let edgeIndex = 0;
  return segmentIds.every((segmentId) => {
    const segment = segments.get(segmentId);
    const nextIndex = segment ? geometry.edgeKeys.indexOf(segment.edgeKey, edgeIndex) : -1;
    if (nextIndex < 0) return false;
    edgeIndex = nextIndex + 1;
    return true;
  });
}
function validReferenceGeometry(geometry: ReferenceGeometryInput, segmentIds: readonly string[], segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>, usefulCollectionLengthM: number): boolean {
  if (
    geometry.mode !== "network" ||
    geometry.coordinates.length < 2 ||
    !geometry.coordinates.every((coordinate) => coordinate.length === 2 && coordinate.every(Number.isFinite)) ||
    !Array.isArray(geometry.edgeKeys) ||
    !geometry.edgeKeys.every((edgeKey) => typeof edgeKey === "string" && edgeKey.length > 0)
  )
    return false;
  const pathValid = networkPathIsDirectedAndContinuous(geometry, segments);
  const selectedValid = selectedSegmentsFollowPath(geometry, segmentIds, segments);
  if (!pathValid || !selectedValid || !geometryFollowsEdgeSequence(geometry, segments)) return false;
  const mappedSegments = segmentIds.map((id) => segments.get(id));
  if (mappedSegments.some((segment) => !segment || segment.riskStatus !== "predicted" || !finitePositive(segment.lengthM))) return false;
  const segmentLength = mappedSegments.reduce((sum, segment) => sum + (segment?.lengthM ?? 0), 0);
  return Math.abs(segmentLength - usefulCollectionLengthM) / Math.max(segmentLength, usefulCollectionLengthM, 1) <= ROUTE_REFERENCE_LENGTH_TOLERANCE;
}
function hasValidComparisonDimensions(comparison: RoutePollutionReferenceComparison): boolean {
  const budgetIsValid = Number.isFinite(comparison.travelBudgetMinutes) && comparison.travelBudgetMinutes > 0;
  const collectionLengthIsValid = Number.isFinite(comparison.usefulCollectionLengthM) && comparison.usefulCollectionLengthM > 0;
  return budgetIsValid && collectionLengthIsValid;
}
function makeReference(
  input: {
    id: string;
    label: string;
    kind: RoutePollutionReferenceKind;
    comparison: RoutePollutionReferenceComparison;
    geometry: ReferenceGeometryInput;
    collectionSegmentIds: readonly string[];
    historicalScore: 100 | null;
    measurementMethods: string[];
    provenance: string[];
    limitations: string[];
  },
  segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>,
): RoutePollutionReference | null {
  const segmentIds = [...input.collectionSegmentIds];
  if (
    !hasValidComparisonDimensions(input.comparison) ||
    segmentIds.length === 0 ||
    segmentIds.length !== input.collectionSegmentIds.length ||
    !validReferenceGeometry(input.geometry, segmentIds, segments, input.comparison.usefulCollectionLengthM)
  )
    return null;
  const rawProjectionIndex = referenceCategoryValues(segmentIds, segments);
  if (referenceStrength(rawProjectionIndex, input.comparison.pickupPreference) === null) return null;
  const mixedProjectionValue = mixedValue(rawProjectionIndex);
  return {
    id: input.id,
    label: input.label,
    kind: input.kind,
    comparison: { ...input.comparison },
    segmentIds,
    rawProjectionIndex: {
      waste: rawProjectionIndex.waste === null ? null : round(rawProjectionIndex.waste),
      cigaretteButts: rawProjectionIndex.cigaretteButts === null ? null : round(rawProjectionIndex.cigaretteButts),
      mixed: mixedProjectionValue === null ? null : round(mixedProjectionValue),
    },
    strength: referenceStrength(rawProjectionIndex, input.comparison.pickupPreference),
    realizable: true,
    historicalScore: input.historicalScore,
    measurementMethods: [...new Set(input.measurementMethods)],
    provenance: [...new Set(input.provenance)],
    limitations: [...new Set(input.limitations)],
  };
}
function historicalExclusion(input: RouteHistoricalPollutionReferenceInput, segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>): string | null {
  if (input.historicalScore !== 100) return "historical_score_is_not_100";
  if (!hasValidComparisonDimensions(input.comparison)) return "comparison_dimensions_missing";
  const segmentIds = [...input.collectionSegmentIds];
  const requiredMeasurements: HistoricalMeasurement[] =
    input.comparison.pickupPreference === "waste"
      ? [input.measurements.waste]
      : input.comparison.pickupPreference === "cigarette_butts"
        ? [input.measurements.cigaretteButts]
        : [input.measurements.waste, input.measurements.cigaretteButts];
  if (requiredMeasurements.some((measurement) => measurement.value === null || !Number.isFinite(measurement.value))) {
    return "required_measurement_missing";
  }
  if (requiredMeasurements.some((measurement) => measurement.methodVersion !== ROUTE_POLLUTION_REFERENCE_COMPARISON_METHOD_VERSION)) {
    return "measurement_method_not_homogeneous";
  }
  if (segmentIds.length === 0 || segmentIds.length !== input.collectionSegmentIds.length || !validReferenceGeometry(input.geometry, segmentIds, segments, input.comparison.usefulCollectionLengthM))
    return "collection_geometry_not_mapped_to_network";
  return null;
}

function appendHistoricalReferences(
  historicalReferences: readonly RouteHistoricalPollutionReferenceInput[],
  segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>,
  references: RoutePollutionReference[],
): Array<{ id: string; reason: string }> {
  const excluded: Array<{ id: string; reason: string }> = [];
  for (const historical of historicalReferences) {
    const reason = historicalExclusion(historical, segments);
    if (reason) {
      excluded.push({ id: historical.id, reason });
      continue;
    }
    const reference = makeReference(
      {
        id: historical.id,
        label: historical.label,
        kind: "historical_action_score_100",
        comparison: historical.comparison,
        geometry: historical.geometry,
        collectionSegmentIds: historical.collectionSegmentIds,
        historicalScore: 100,
        measurementMethods: [historical.measurements.waste.methodVersion, historical.measurements.cigaretteButts.methodVersion].filter((value): value is string => Boolean(value)),
        provenance: historical.provenance,
        limitations: ["Le score historique 100 qualifie la référence ; il n'est pas converti en risque spatial."],
      },
      segments,
    );
    if (reference) references.push(reference);
    else excluded.push({ id: historical.id, reason: "projection_reference_not_admissible" });
  }
  return excluded;
}

function appendTheoreticalReferences(
  theoreticalReferences: readonly RouteTheoreticalPollutionReferenceInput[],
  segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>,
  references: RoutePollutionReference[],
): number {
  let admitted = 0;
  for (const theoretical of theoreticalReferences) {
    const reference = makeReference(
      {
        id: theoretical.id,
        label: theoretical.label,
        kind: "theoretical_network",
        comparison: theoretical.comparison,
        geometry: theoretical.geometry,
        collectionSegmentIds: theoretical.collectionSegmentIds,
        historicalScore: null,
        measurementMethods: [],
        provenance: theoretical.provenance,
        limitations: ["Référence issue du réseau et de la projection pré-calculés ; aucune mesure terrain n'est inférée."],
      },
      segments,
    );
    if (!reference) continue;
    references.push(reference);
    admitted += 1;
  }
  return admitted;
}

export function buildRoutePollutionReferenceCatalog(input: {
  projection: PedestrianRiskProjectionSnapshot;
  historicalReferences?: readonly RouteHistoricalPollutionReferenceInput[];
  theoreticalReferences: readonly RouteTheoreticalPollutionReferenceInput[];
  generatedAt: string;
}): RoutePollutionReferenceCatalog {
  const segments = projectionSegmentMap(input.projection);
  const references: RoutePollutionReference[] = [];
  const historicalExcluded = appendHistoricalReferences(input.historicalReferences ?? [], segments, references);
  const theoreticalAdmitted = appendTheoreticalReferences(input.theoreticalReferences, segments, references);
  return {
    schemaVersion: ROUTE_POLLUTION_REFERENCE_CATALOG_SCHEMA_VERSION,
    generatedAt: new Date(input.generatedAt).toISOString(),
    projection: {
      schemaVersion: input.projection.schemaVersion,
      projectionKey: input.projection.projectionKey,
      projectionVersionId: input.projection.projectionVersionId,
      networkVersionId: input.projection.networkVersionId,
      riskModelVersion: input.projection.sourceVersions.riskModelVersion,
    },
    references,
    diagnostics: {
      historicalConsidered: input.historicalReferences?.length ?? 0,
      historicalAdmitted: references.filter((reference) => reference.kind === "historical_action_score_100").length,
      historicalExcluded,
      theoreticalConsidered: input.theoreticalReferences.length,
      theoreticalAdmitted,
    },
    provenance: [`projection:${input.projection.projectionKey}`, `risk-model:${input.projection.sourceVersions.riskModelVersion}`, "Les mesures historiques servent uniquement à qualifier une référence homogène."],
  };
}
function comparableReference(
  reference: RoutePollutionReference,
  input: Pick<RoutePollutionPotentialRouteInput, "pickupPreference" | "routeTopology" | "travelBudgetMinutes" | "usefulCollectionLengthM"> & {
    availableCategories?: ReadonlyArray<"waste" | "cigaretteButts">;
  },
): boolean {
  if (reference.comparison.pickupPreference !== input.pickupPreference || reference.comparison.routeTopology !== input.routeTopology) return false;
  const budgetDelta = Math.abs(reference.comparison.travelBudgetMinutes - input.travelBudgetMinutes);
  if (budgetDelta > Math.max(ROUTE_REFERENCE_BUDGET_TOLERANCE_MINUTES, input.travelBudgetMinutes * ROUTE_REFERENCE_LENGTH_TOLERANCE)) return false;
  if (input.usefulCollectionLengthM === null || input.usefulCollectionLengthM === undefined) return true;
  const referenceLength = reference.comparison.usefulCollectionLengthM;
  const ratio = Math.abs(referenceLength - input.usefulCollectionLengthM) / Math.max(referenceLength, input.usefulCollectionLengthM, 1);
  if (ratio > ROUTE_REFERENCE_LENGTH_TOLERANCE) return false;
  if (!input.availableCategories) return true;
  if (input.pickupPreference !== "balanced") {
    const selectedCategory = input.pickupPreference === "waste" ? "waste" : "cigaretteButts";
    return reference.rawProjectionIndex[selectedCategory] !== null;
  }
  const referenceCategories = (["waste", "cigaretteButts"] as const).filter((category) => reference.rawProjectionIndex[category] !== null);
  return referenceCategories.length === input.availableCategories.length && referenceCategories.every((category, index) => category === input.availableCategories?.[index]);
}
function catalogMatchesProjection(catalog: RoutePollutionReferenceCatalog, projection: PedestrianRiskProjectionSnapshot): boolean {
  return (
    catalog.projection.schemaVersion === projection.schemaVersion &&
    catalog.projection.projectionKey === projection.projectionKey &&
    catalog.projection.projectionVersionId === projection.projectionVersionId &&
    catalog.projection.networkVersionId === projection.networkVersionId &&
    catalog.projection.riskModelVersion === projection.sourceVersions.riskModelVersion
  );
}
function potentialStatus(result: RoutePollutionPotentialIndex, selectedCategory: RoutePollutionPotentialCategory): RoutePollutionPotentialStatus {
  const selected = result.categories[selectedCategory];
  if (selected.value === null) return "unavailable";
  return selected.status === "partial" ? "partial" : "available";
}
export function selectRoutePollutionReference(
  catalog: RoutePollutionReferenceCatalog | null | undefined,
  input: Pick<RoutePollutionPotentialRouteInput, "pickupPreference" | "routeTopology" | "travelBudgetMinutes" | "usefulCollectionLengthM"> & {
    availableCategories?: ReadonlyArray<"waste" | "cigaretteButts">;
  },
): RoutePollutionReference | null {
  if (!catalog || catalog.schemaVersion !== ROUTE_POLLUTION_REFERENCE_CATALOG_SCHEMA_VERSION) return null;
  const compatible = catalog.references.filter((reference) => comparableReference(reference, input));
  return (
    compatible.sort((left, right) => {
      const historicalRank = Number(right.kind === "historical_action_score_100") - Number(left.kind === "historical_action_score_100");
      if (historicalRank !== 0) return historicalRank;
      return (right.strength ?? -1) - (left.strength ?? -1) || left.id.localeCompare(right.id);
    })[0] ?? null
  );
}
export function buildRoutePollutionPotential(input: RoutePollutionPotentialRouteInput): RoutePollutionPotential {
  const projection = input.projection;
  const segments = projection ? projectionSegmentMap(projection) : new Map<string, PedestrianRiskProjectionSegment>();
  const idsByGroup = selectedSegmentIds(input.groups, input.candidates);
  const allSegmentIds = uniqueIds(idsByGroup.flat());
  const selection = selectPotentialReference(input, projection, allSegmentIds, segments);
  const { selectedCategory, reference, limitations } = selection;
  const global = buildIndex(allSegmentIds, segments, reference, limitations, selectedCategory);
  const groups = input.groups.map((group, index) => ({
    groupIndex: group.groupIndex,
    volunteerCount: group.volunteerCount,
    index: buildIndex(idsByGroup[index] ?? [], segments, reference, limitations, selectedCategory),
  }));
  const selectedValue = global.categories[selectedCategory].value;
  const status = potentialStatus(global, selectedCategory);
  const provenance = [
    ...(projection ? [`projection:${projection.projectionKey}`, `projection-version:${projection.projectionVersionId ?? "unknown"}`, `risk-model:${projection.sourceVersions.riskModelVersion}`] : []),
    ...(reference?.provenance ?? []),
  ];
  return {
    schemaVersion: ROUTE_POLLUTION_POTENTIAL_SCHEMA_VERSION,
    status,
    value: selectedValue,
    selectedCategory,
    global,
    groups,
    reference: reference
      ? {
          id: reference.id,
          label: reference.label,
          kind: reference.kind,
          historicalScore: reference.historicalScore,
          comparison: structuredClone(reference.comparison),
          provenance: [...reference.provenance],
        }
      : null,
    coverage: {
      uniqueSegmentCount: global.uniqueSegmentCount,
      collectionLengthM: global.collectionLengthM,
      coveredLengthM: global.coveredLengthM,
      coverageRatio: global.coverageRatio,
      groupCount: input.groups.length,
    },
    confidence: global.confidence,
    version: {
      potentialSchemaVersion: ROUTE_POLLUTION_POTENTIAL_SCHEMA_VERSION,
      referenceCatalogSchemaVersion: input.referenceCatalog?.schemaVersion ?? null,
      projectionSchemaVersion: projection?.schemaVersion ?? null,
      projectionVersionId: projection?.projectionVersionId ?? null,
      networkVersionId: projection?.networkVersionId ?? null,
      riskModelVersion: projection?.sourceVersions.riskModelVersion ?? null,
    },
    provenance: [...new Set(provenance)],
    limitations: [...new Set([...limitations, ...(reference?.limitations ?? [])])],
  };
}

function selectPotentialReference(
  input: RoutePollutionPotentialRouteInput,
  projection: PedestrianRiskProjectionSnapshot | null | undefined,
  segmentIds: readonly string[],
  segments: ReadonlyMap<string, PedestrianRiskProjectionSegment>,
): { selectedCategory: RoutePollutionPotentialCategory; reference: RoutePollutionReference | null; limitations: string[]; catalogMatches: boolean } {
  const stats = weightedSegmentStats(segmentIds, segments);
  const usefulCollectionLengthM = input.usefulCollectionLengthM ?? stats.collectionLengthM;
  const availableCategories = input.pickupPreference === "balanced"
    ? (["waste", "cigaretteButts"] as const).filter((category) => stats.values[category] !== null)
    : ([input.pickupPreference === "waste" ? "waste" : "cigaretteButts"] as const);
  const selectedCategory: RoutePollutionPotentialCategory = input.pickupPreference === "waste" ? "waste" : input.pickupPreference === "cigarette_butts" ? "cigaretteButts" : "mixed";
  const catalogMatches = Boolean(input.referenceCatalog && projection && catalogMatchesProjection(input.referenceCatalog, projection));
  const reference = selectRoutePollutionReference(catalogMatches ? input.referenceCatalog : null, {
    pickupPreference: input.pickupPreference,
    routeTopology: input.routeTopology,
    travelBudgetMinutes: input.travelBudgetMinutes,
    usefulCollectionLengthM,
    availableCategories,
  });
  return { selectedCategory, reference, limitations: indexLimitations(input, reference, catalogMatches), catalogMatches };
}

export { isRoutePollutionPotential, isRoutePollutionPotentialConfidence } from "./route-pollution-potential-validation";
