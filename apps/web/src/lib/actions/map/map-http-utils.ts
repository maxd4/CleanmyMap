import type { ActionMapItem, ActionRecordType, ActionStatus } from "@/lib/actions/types";
import { toNullableFiniteNumber } from "@/lib/data/number-normalization";
import type { MapViewportState } from "@/lib/geo/map-viewport";
import { mapItemCoordinates, mapItemDrawing } from "../contracts/contract-mappers";

export type ActionTypeFilter = ActionRecordType | "all" | ActionRecordType[];

export function clampInteger(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function serializeTypes(
  raw: ActionTypeFilter | undefined,
  fallback: ActionTypeFilter,
): string {
  const value = raw ?? fallback;
  if (value === "all") {
    return "all";
  }
  if (typeof value === "string") {
    return value;
  }
  const deduped = [...new Set(value)];
  return deduped.length === 0 ? "all" : deduped.join(",");
}

export function setScopeQueryParams(
  query: URLSearchParams,
  params: {
    association?: string | "all";
    scopeKind?: string;
    scopeValue?: string | null;
  },
): void {
  if (params.scopeKind && params.scopeKind !== "global") {
    query.set("scopeKind", params.scopeKind);
    if (typeof params.scopeValue === "string" && params.scopeValue.trim()) {
      query.set("scopeValue", params.scopeValue.trim());
    }
    return;
  }

  if (
    typeof params.association === "string" &&
    params.association !== "all" &&
    params.association.trim().length > 0
  ) {
    query.set("association", params.association.trim());
  }
}

export const toFiniteNumber = toNullableFiniteNumber;

export function normalizeQualityMin(value: number | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function resolveMapStatus(
  status: ActionStatus | "all" | undefined,
): ActionStatus {
  // Public map reads are intentionally approved-only. Keep the input type so
  // existing callers remain source-compatible, but do not forward a caller's
  // pending/rejected/all selection to a data source.
  void status;
  return "approved";
}

export function resolveMapQueryStatus(
  status: ActionStatus | "all" | undefined,
): ActionStatus {
  void status;
  return "approved";
}

export function filterMapItemsByViewport(
  items: ActionMapItem[],
  viewport: MapViewportState | null | undefined,
): ActionMapItem[] {
  if (!viewport) return items;
  return items.filter((item) => {
    const { latitude, longitude } = mapItemCoordinates(item);
    if (latitude !== null && longitude !== null &&
      latitude >= viewport.bounds.south && latitude <= viewport.bounds.north &&
      longitude >= viewport.bounds.west && longitude <= viewport.bounds.east) return true;
    const drawing = mapItemDrawing(item);
    if (!drawing) return false;
    const points = drawing.coordinates;
    const minLatitude = Math.min(...points.map(([lat]) => lat));
    const maxLatitude = Math.max(...points.map(([lat]) => lat));
    const minLongitude = Math.min(...points.map(([, lon]) => lon));
    const maxLongitude = Math.max(...points.map(([, lon]) => lon));
    return maxLatitude >= viewport.bounds.south && minLatitude <= viewport.bounds.north &&
      maxLongitude >= viewport.bounds.west && minLongitude <= viewport.bounds.east;
  });
}
