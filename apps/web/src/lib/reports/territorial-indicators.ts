import type { ActionDataContract } from "@/lib/actions/data-contract";
import { resolveActionDepartmentAnchor } from "@/lib/geo/action-department-resolver";
import {
  findParisArrondissementForPoint,
  PARIS_ARRONDISSEMENTS_GEOJSON,
} from "@/lib/geo/paris-arrondissements-boundaries";
import type { TerritorialAssignment } from "@/lib/authz/territorial-scope";
import { escapeCsvCell } from "./csv";

type TerritorialProofStatus = "boundary_verified" | "anchor_only" | "unqualified";
type TerritorialIndicatorAction = {
  contract: ActionDataContract;
  /** Supplied only from a canonical, already verified program relation. */
  programId?: string | null;
  /** Persisted territory code is accepted only when it is a valid Paris arrondissement code. */
  qualifiedTerritoryCode?: string | null;
};

type TerritorialActionProjection = {
  actionId: string;
  primaryTerritory: TerritorialCode | null;
  intersectedTerritories: TerritorialCode[];
  territoryProof: TerritorialProofStatus;
  programId: string | null;
};

type TerritorialCode = `FR-75-${string}` | "FR-PARIS";
type TerritorialIndicatorTotals = {
  scheduledActions: number;
  realizedActions: number;
  cancelledActions: number;
  declaredParticipations: number | null;
  wasteKg: number | null;
  wasteKgKnownActions: number;
  wasteKgCoverage: number | null;
  materialConfirmedActions: number | null;
  actionCount: number;
};
type TerritorialIndicatorAggregate = {
  territoryCode: TerritorialCode;
  parentTerritoryCode: TerritorialCode;
  period: { start: string; end: string };
  provenance: "canonical_action_contract";
  territorialProof: TerritorialProofStatus;
  totals: TerritorialIndicatorTotals;
};
type TerritorialIndicators = {
  period: { start: string; end: string };
  actions: TerritorialActionProjection[];
  territories: TerritorialIndicatorAggregate[];
  globalCitizenActivity: TerritorialIndicatorTotals;
  programActivity: TerritorialIndicatorTotals;
};

type BuildTerritorialIndicatorsInput = {
  actions: TerritorialIndicatorAction[];
  period: { start: string; end: string };
  programId?: string | null;
};

const PARIS_PARENT: TerritorialCode = "FR-PARIS";
const ARRONDISSEMENT_CODE_PATTERN = /^FR-75-(?:751(?:0[1-9]|1\d|20))$/;

function arrondissementTerritoryCode(number: number): TerritorialCode {
  return `FR-75-${String(75100 + number)}`;
}

function parseQualifiedTerritoryCode(value: string | null | undefined): TerritorialCode | null {
  return value && ARRONDISSEMENT_CODE_PATTERN.test(value) ? value as TerritorialCode : null;
}

function isCoordinatePair(value: readonly number[] | undefined): value is readonly [number, number] {
  return Boolean(value && value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1]));
}

function segmentsIntersect(a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], d: readonly [number, number]): boolean {
  const abC = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const abD = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  const cdA = (d[0] - c[0]) * (a[1] - c[1]) - (d[1] - c[1]) * (a[0] - c[0]);
  const cdB = (d[0] - c[0]) * (b[1] - c[1]) - (d[1] - c[1]) * (b[0] - c[0]);
  const separatedLongitude = Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]);
  const separatedLatitude = Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1]);
  return !separatedLongitude && !separatedLatitude && abC * abD <= 0 && cdA * cdB <= 0;
}

function pointInRing(point: readonly [number, number], ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (!isCoordinatePair(a) || !isCoordinatePair(b)) continue;
    if ((a[1] > point[1]) !== (b[1] > point[1]) &&
      point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function pointInPolygon(point: readonly [number, number], rings: readonly (readonly (readonly number[])[])[]): boolean {
  return Boolean(rings[0] && pointInRing(point, rings[0]) && !rings.slice(1).some((ring) => pointInRing(point, ring)));
}

function featureContainsPoint(lngLat: readonly [number, number], geometry: import("geojson").Geometry): boolean {
  if (geometry.type === "GeometryCollection") return false;
  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) {
    return pointInPolygon(lngLat, geometry.coordinates as number[][][]);
  }
  if (geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)) {
    return (geometry.coordinates as number[][][][]).some((polygon) => pointInPolygon(lngLat, polygon));
  }
  return false;
}

function featureIntersectsPath(path: readonly (readonly [number, number])[], geometry: import("geojson").Geometry): boolean {
  if (geometry.type === "GeometryCollection") return false;
  if (path.some(([lat, lng]) => featureContainsPoint([lng, lat], geometry))) return true;
  if (path.length < 2) return false;
  const polygons = geometry.type === "Polygon"
    ? [geometry.coordinates as number[][][]]
    : geometry.type === "MultiPolygon" ? geometry.coordinates as number[][][][] : [];
  return polygons.some((polygon) => polygon.some((ring) => ring.some((point, index) => {
    const next = ring[(index + 1) % ring.length];
    if (!isCoordinatePair(point) || !isCoordinatePair(next)) return false;
    return path.slice(1).some((end, pathIndex) => {
      const start = path[pathIndex];
      return start ? segmentsIntersect([start[1], start[0]], [end[1], end[0]], point, next) : false;
    });
  })));
}

function geometryPath(action: TerritorialIndicatorAction): [number, number][] {
  const geometry = action.contract.geometry;
  if (geometry.kind !== "polyline" && geometry.kind !== "multiline" && geometry.kind !== "polygon") return [];
  return geometry.coordinates.filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
}

function territoriesIntersectedByPath(path: readonly (readonly [number, number])[]): TerritorialCode[] {
  if (path.length < 2) return [];
  return PARIS_ARRONDISSEMENTS_GEOJSON.features
    .filter((feature) => featureIntersectsPath(path, feature.geometry))
    .map((feature) => arrondissementTerritoryCode(feature.properties.c_ar));
}

function resolveTerritorialEvidence(action: TerritorialIndicatorAction): TerritorialActionProjection {
  const { contract } = action;
  const qualified = parseQualifiedTerritoryCode(action.qualifiedTerritoryCode);
  const anchor = resolveActionDepartmentAnchor({
    latitude: contract.location.latitude,
    longitude: contract.location.longitude,
    geometry: {
      kind: contract.geometry.kind,
      coordinates: contract.geometry.coordinates,
      geojson: contract.geometry.geojson,
    },
  });
  const anchorNumber = anchor ? findParisArrondissementForPoint(anchor[0], anchor[1]) : null;
  const primaryTerritory = qualified ?? (anchorNumber ? arrondissementTerritoryCode(anchorNumber) : null);
  const path = geometryPath(action);
  const intersectedTerritories = territoriesIntersectedByPath(path);
  const routeVerified = path.length >= 2 && intersectedTerritories.length > 0 && contract.geometry.origin !== "fallback_point";
  const territoryProof: TerritorialProofStatus = routeVerified
    ? "boundary_verified"
    : primaryTerritory ? "anchor_only" : "unqualified";
  return {
    actionId: contract.id,
    primaryTerritory,
    intersectedTerritories: routeVerified ? intersectedTerritories : [],
    territoryProof,
    programId: action.programId?.trim() || null,
  };
}

function emptyTotals(): TerritorialIndicatorTotals {
  return {
    scheduledActions: 0,
    realizedActions: 0,
    cancelledActions: 0,
    declaredParticipations: null,
    wasteKg: null,
    wasteKgKnownActions: 0,
    wasteKgCoverage: null,
    materialConfirmedActions: null,
    actionCount: 0,
  };
}

function countStatus(actions: readonly TerritorialIndicatorAction[], status: "cancelled" | "realized" | "scheduled"): number {
  return actions.filter(({ contract }) => {
    if (status === "cancelled") return contract.status === "cancelled";
    if (status === "realized") return contract.status === "approved" && contract.metadata.actionPhase === "post_action_complete";
    return contract.status !== "rejected" && contract.status !== "cancelled" && contract.metadata.actionPhase === "pre_action";
  }).length;
}

function addTotals(actions: readonly TerritorialIndicatorAction[]): TerritorialIndicatorTotals {
  const uniqueActions = [...new Map(actions.map((action) => [action.contract.id, action])).values()];
  const participations = uniqueActions.map(({ contract }) => contract.metadata.volunteersCount)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0);
  const knownWaste = uniqueActions.map(({ contract }) => contract.metadata.wasteKg)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0);
  const inventories = uniqueActions
    .map(({ contract }) => contract.metadata.preparationData?.equipmentInventory)
    .filter((inventory): inventory is NonNullable<typeof inventory> => inventory !== undefined && inventory !== null);
  const confirmedMaterials = inventories.filter((inventory) =>
    Object.values(inventory).some((value) => typeof value === "number" ? value > 0 : value === true));
  return {
    scheduledActions: countStatus(uniqueActions, "scheduled"),
    realizedActions: countStatus(uniqueActions, "realized"),
    cancelledActions: countStatus(uniqueActions, "cancelled"),
    declaredParticipations: participations.length ? participations.reduce((sum, value) => sum + value, 0) : null,
    wasteKg: knownWaste.length ? knownWaste.reduce((sum, value) => sum + value, 0) : null,
    wasteKgKnownActions: knownWaste.length,
    wasteKgCoverage: uniqueActions.length ? knownWaste.length / uniqueActions.length : null,
    materialConfirmedActions: inventories.length ? confirmedMaterials.length : null,
    actionCount: uniqueActions.length,
  };
}

function aggregateTerritory(
  code: TerritorialCode,
  actions: readonly TerritorialIndicatorAction[],
  projectionById: ReadonlyMap<string, TerritorialActionProjection>,
  period: { start: string; end: string },
): TerritorialIndicatorAggregate {
  const territoryActions = actions.filter((action) => {
    const projection = projectionById.get(action.contract.id);
    return projection?.primaryTerritory === code || projection?.intersectedTerritories.includes(code);
  });
  const evidence = territoryActions.map((action) => projectionById.get(action.contract.id)?.territoryProof ?? "unqualified");
  return {
    territoryCode: code,
    parentTerritoryCode: PARIS_PARENT,
    period,
    provenance: "canonical_action_contract",
    territorialProof: evidence.includes("boundary_verified") ? "boundary_verified" : evidence.includes("anchor_only") ? "anchor_only" : "unqualified",
    totals: addTotals(territoryActions),
  };
}

export function buildTerritorialIndicators(input: BuildTerritorialIndicatorsInput): TerritorialIndicators {
  const actionsById = new Map<string, TerritorialIndicatorAction>();
  for (const action of input.actions) actionsById.set(action.contract.id, action);
  const actions = [...actionsById.values()];
  const projections = actions.map(resolveTerritorialEvidence);
  const projectionById = new Map(projections.map((projection) => [projection.actionId, projection]));
  const codes = [...new Set(projections.flatMap((projection) => [
    ...(projection.primaryTerritory ? [projection.primaryTerritory] : []),
    ...projection.intersectedTerritories,
  ]))].sort();
  const territories = codes.map((code) => aggregateTerritory(code, actions, projectionById, input.period));
  territories.push({
    territoryCode: PARIS_PARENT,
    parentTerritoryCode: PARIS_PARENT,
    period: input.period,
    provenance: "canonical_action_contract",
    territorialProof: projections.some((projection) => projection.territoryProof === "boundary_verified")
      ? "boundary_verified" : projections.some((projection) => projection.primaryTerritory) ? "anchor_only" : "unqualified",
    totals: addTotals(actions.filter((action) => {
      const projection = projectionById.get(action.contract.id);
      return Boolean(projection?.primaryTerritory || projection?.intersectedTerritories.length);
    })),
  });
  const citizenActions = actions.filter((action) => action.contract.metadata.actionContext === "citizen");
  const programActions = input.programId?.trim()
    ? actions.filter((action) => action.programId?.trim() === input.programId?.trim())
    : [];
  return {
    period: input.period,
    actions: projections,
    territories,
    globalCitizenActivity: addTotals(citizenActions),
    programActivity: addTotals(programActions),
  };
}

type TerritorialProjectionResult =
  | { ok: true; indicators: TerritorialIndicators }
  | { ok: false; status: 403; indicators: null };

/** Assignments must be resolved from the authenticated account on the server before calling this pure filter. */
export function filterTerritorialIndicatorsForMandates(
  indicators: TerritorialIndicators,
  requestedTerritoryCode: TerritorialCode,
  activeMandates: readonly TerritorialAssignment[] | null,
): TerritorialProjectionResult {
  if (!activeMandates?.some((assignment) => assignment.territoryType === "paris_arrondissement" &&
    arrondissementTerritoryCode(Number(assignment.territoryCode)) === requestedTerritoryCode)) {
    return { ok: false, status: 403, indicators: null };
  }
  const territory = indicators.territories.find((item) => item.territoryCode === requestedTerritoryCode);
  if (!territory) return { ok: true, indicators: { ...indicators, actions: [], territories: [], globalCitizenActivity: emptyTotals(), programActivity: emptyTotals() } };
  const actionIds = new Set(indicators.actions.filter((action) => action.primaryTerritory === requestedTerritoryCode ||
    action.intersectedTerritories.includes(requestedTerritoryCode)).map((action) => action.actionId));
  return {
    ok: true,
    indicators: {
      ...indicators,
      actions: indicators.actions.filter((action) => actionIds.has(action.actionId)).map((action) => ({
        ...action,
        primaryTerritory: action.primaryTerritory === requestedTerritoryCode ? action.primaryTerritory : null,
        intersectedTerritories: action.intersectedTerritories.filter((code) => code === requestedTerritoryCode),
      })),
      territories: [territory],
      globalCitizenActivity: emptyTotals(),
      programActivity: emptyTotals(),
    },
  };
}

export function projectTerritorialIndicatorsCsv(indicators: TerritorialIndicators): string {
  const header = ["territory_code", "parent_territory_code", "period_start", "period_end", "provenance", "territorial_proof", "scheduled_actions", "realized_actions", "cancelled_actions", "declared_participations", "waste_kg", "waste_kg_known_actions", "waste_kg_coverage", "material_confirmed_actions"];
  const rows = indicators.territories.map((aggregate) => [
    aggregate.territoryCode,
    aggregate.parentTerritoryCode,
    aggregate.period.start,
    aggregate.period.end,
    aggregate.provenance,
    aggregate.territorialProof,
    aggregate.totals.scheduledActions,
    aggregate.totals.realizedActions,
    aggregate.totals.cancelledActions,
    aggregate.totals.declaredParticipations,
    aggregate.totals.wasteKg,
    aggregate.totals.wasteKgKnownActions,
    aggregate.totals.wasteKgCoverage,
    aggregate.totals.materialConfirmedActions,
  ]);
  return [header, ...rows].map((row) => row.map((value) => escapeCsvCell(value)).join(",")).join("\r\n") + "\r\n";
}
