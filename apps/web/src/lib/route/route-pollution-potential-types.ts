import type { PedestrianRiskProjectionSnapshot } from "@/lib/geo/pedestrian-risk-projection";
import type { Coordinate } from "./pedestrian-network";
import type { RoutePlannerCandidate } from "./route-planner";
import type { RoutePickupPreference } from "./route-pickup-preference";
import type { RouteTopology } from "./route-contract";
import type {
  ROUTE_POLLUTION_POTENTIAL_SCHEMA_VERSION,
  ROUTE_POLLUTION_REFERENCE_CATALOG_SCHEMA_VERSION,
} from "./route-pollution-potential-validation";

export type RoutePollutionPotentialCategory = "waste" | "cigaretteButts" | "mixed";
export type RoutePollutionPotentialStatus = "available" | "partial" | "unavailable";
export type RoutePollutionReferenceKind =
  | "historical_action_score_100"
  | "theoretical_network";

export type RoutePollutionPotentialConfidence = {
  level: "high" | "medium" | "low" | "unknown";
  score: number | null;
  source: "segment_projection" | "unavailable";
};

export type RoutePollutionPotentialCategoryResult = {
  value: number | null;
  /** Weighted segment projection before relative reference normalization. */
  rawProjectionIndex: number | null;
  status: RoutePollutionPotentialStatus;
  uniqueSegmentCount: number;
  availableSegmentCount: number;
  collectionLengthM: number;
  coveredLengthM: number;
  coverageRatio: number | null;
  confidence: RoutePollutionPotentialConfidence;
  missingReasons: string[];
};

export type RoutePollutionPotentialIndex = {
  value: number | null;
  status: RoutePollutionPotentialStatus;
  categories: {
    waste: RoutePollutionPotentialCategoryResult;
    cigaretteButts: RoutePollutionPotentialCategoryResult;
    mixed: RoutePollutionPotentialCategoryResult;
  };
  uniqueSegmentCount: number;
  collectionLengthM: number;
  coveredLengthM: number;
  coverageRatio: number | null;
  confidence: RoutePollutionPotentialConfidence;
  missingCategories: RoutePollutionPotentialCategory[];
  limitations: string[];
};

export type RoutePollutionReferenceComparison = {
  pickupPreference: RoutePickupPreference;
  routeTopology: RouteTopology;
  travelBudgetMinutes: number;
  usefulCollectionLengthM: number;
};

export type RoutePollutionReference = {
  id: string;
  label: string;
  kind: RoutePollutionReferenceKind;
  comparison: RoutePollutionReferenceComparison;
  segmentIds: string[];
  rawProjectionIndex: {
    waste: number | null;
    cigaretteButts: number | null;
    mixed: number | null;
  };
  strength: number | null;
  realizable: true;
  historicalScore: 100 | null;
  measurementMethods: string[];
  provenance: string[];
  limitations: string[];
};

export type RoutePollutionReferenceCatalog = {
  schemaVersion: typeof ROUTE_POLLUTION_REFERENCE_CATALOG_SCHEMA_VERSION;
  generatedAt: string;
  projection: {
    schemaVersion: PedestrianRiskProjectionSnapshot["schemaVersion"];
    projectionKey: PedestrianRiskProjectionSnapshot["projectionKey"];
    projectionVersionId: string | null;
    networkVersionId: string | null;
    riskModelVersion: string;
  };
  references: RoutePollutionReference[];
  diagnostics: {
    historicalConsidered: number;
    historicalAdmitted: number;
    historicalExcluded: Array<{ id: string; reason: string }>;
    theoreticalConsidered: number;
    theoreticalAdmitted: number;
  };
  provenance: string[];
};

export type ReferenceGeometryInput = {
  coordinates: readonly Coordinate[];
  /** Canonical directed network edge sequence attesting the traversed path. */
  edgeKeys: readonly string[];
  source: "planner_snapshot" | "operational_route";
  mode: "network";
};

export type HistoricalMeasurement = {
  value: number | null;
  methodVersion: string | null;
  provenance: string;
};

export type RouteHistoricalPollutionReferenceInput = {
  id: string;
  label: string;
  historicalScore: number | null;
  comparison: RoutePollutionReferenceComparison;
  geometry: ReferenceGeometryInput;
  collectionSegmentIds: readonly string[];
  measurements: {
    waste: HistoricalMeasurement;
    cigaretteButts: HistoricalMeasurement;
  };
  provenance: string[];
};

export type RouteTheoreticalPollutionReferenceInput = {
  id: string;
  label: string;
  comparison: RoutePollutionReferenceComparison;
  geometry: ReferenceGeometryInput;
  collectionSegmentIds: readonly string[];
  provenance: string[];
};

export type RoutePollutionPotentialGroupInput = {
  groupIndex: number;
  candidateIds: readonly string[];
  volunteerCount: number;
  travelBudgetMinutes: number;
};

export type RoutePollutionPotentialRouteInput = {
  projection: PedestrianRiskProjectionSnapshot | null | undefined;
  candidates: readonly RoutePlannerCandidate[];
  groups: readonly RoutePollutionPotentialGroupInput[];
  pickupPreference: RoutePickupPreference;
  routeTopology: RouteTopology;
  travelBudgetMinutes: number;
  usefulCollectionLengthM?: number | null;
  referenceCatalog?: RoutePollutionReferenceCatalog | null;
};

export type RoutePollutionPotentialGroup = {
  groupIndex: number;
  volunteerCount: number;
  index: RoutePollutionPotentialIndex;
};

export type RoutePollutionPotential = {
  schemaVersion: typeof ROUTE_POLLUTION_POTENTIAL_SCHEMA_VERSION;
  status: RoutePollutionPotentialStatus;
  value: number | null;
  selectedCategory: RoutePollutionPotentialCategory;
  global: RoutePollutionPotentialIndex;
  groups: RoutePollutionPotentialGroup[];
  reference: {
    id: string;
    label: string;
    kind: RoutePollutionReferenceKind;
    historicalScore: 100 | null;
    comparison: RoutePollutionReferenceComparison;
    provenance: string[];
  } | null;
  coverage: {
    uniqueSegmentCount: number;
    collectionLengthM: number;
    coveredLengthM: number;
    coverageRatio: number | null;
    groupCount: number;
  };
  confidence: RoutePollutionPotentialConfidence;
  version: {
    potentialSchemaVersion: typeof ROUTE_POLLUTION_POTENTIAL_SCHEMA_VERSION;
    referenceCatalogSchemaVersion: typeof ROUTE_POLLUTION_REFERENCE_CATALOG_SCHEMA_VERSION | null;
    projectionSchemaVersion: string | null;
    projectionVersionId: string | null;
    networkVersionId: string | null;
    riskModelVersion: string | null;
  };
  provenance: string[];
  limitations: string[];
};
