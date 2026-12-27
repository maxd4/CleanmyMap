import { toGeoJsonString } from "@/lib/actions/geometry/drawing";
import {
  mapItemCigaretteButts,
  mapItemObservedAt,
  mapItemType,
  mapItemWasteKg,
} from "@/lib/actions/data-contract";
import type { ActionMapItem } from "@/lib/actions/types";
import type { ActionCsvRowWithDrawing } from "@/lib/reports/csv";

export function resolveCreatedAt(item: ActionMapItem): string {
  return item.contract?.dates.createdAt ?? item.contract?.dates.importedAt ?? "";
}

export function resolveObservedAt(item: ActionMapItem): string {
  return mapItemObservedAt(item) ?? "";
}

export function buildManualDrawingGeoJson(item: ActionMapItem): string | null {
  const persistedGeometry = item.contract?.geometry;
  if (persistedGeometry && (persistedGeometry.kind === "polyline" || persistedGeometry.kind === "polygon")) {
    return toGeoJsonString({ kind: persistedGeometry.kind, coordinates: persistedGeometry.coordinates });
  }
  const manualDrawing = item.contract?.metadata.manualDrawing ?? item.manual_drawing ?? null;
  return toGeoJsonString(manualDrawing);
}

function buildCsvIdentityFields(item: ActionMapItem): Pick<ActionCsvRowWithDrawing, "id" | "created_at" | "action_date" | "actor_name" | "association_name" | "location_label" | "latitude" | "longitude" | "observed_at"> {
  const contract = item.contract;
  return {
    id: item.id,
    created_at: resolveCreatedAt(item),
    action_date: resolveObservedAt(item),
    actor_name: contract?.metadata.actorName ?? null,
    association_name: contract?.metadata.associationName ?? null,
    location_label: contract?.location.label ?? item.location_label,
    latitude: contract?.location.latitude ?? item.latitude,
    longitude: contract?.location.longitude ?? item.longitude,
    observed_at: resolveObservedAt(item),
  };
}

function buildCsvActionFields(item: ActionMapItem): Pick<ActionCsvRowWithDrawing, "waste_kg" | "cigarette_butts" | "volunteers_count" | "duration_minutes" | "status" | "notes" | "notes_plain" | "record_type" | "source"> {
  const contract = item.contract;
  return {
    waste_kg: contract?.metadata.wasteKg ?? mapItemWasteKg(item),
    cigarette_butts: contract?.metadata.cigaretteButts ?? mapItemCigaretteButts(item),
    volunteers_count: contract?.metadata.volunteersCount ?? null,
    duration_minutes: contract?.metadata.durationMinutes ?? 0,
    status: contract?.status ?? item.status,
    notes: contract?.metadata.notes ?? null,
    notes_plain: contract?.metadata.notesPlain ?? null,
    record_type: contract?.type ?? mapItemType(item),
    source: contract?.source ?? item.source ?? null,
  };
}

function buildCsvGeometryFields(item: ActionMapItem): Pick<ActionCsvRowWithDrawing, "geometry_kind" | "geometry_geojson" | "geometry_confidence" | "manual_drawing_kind" | "manual_drawing_points" | "manual_drawing_coordinates_json" | "manual_drawing_geojson"> {
  const contract = item.contract;
  const manualDrawing = contract?.metadata.manualDrawing ?? item.manual_drawing ?? null;
  return {
    geometry_kind: contract?.geometry.kind ?? item.geometry_kind ?? null,
    geometry_geojson: contract?.geometry.geojson ?? item.geometry_geojson ?? null,
    geometry_confidence: contract?.geometry.confidence ?? item.geometry_confidence ?? null,
    manual_drawing_kind: manualDrawing?.kind ?? null,
    manual_drawing_points: manualDrawing?.coordinates.length ?? null,
    manual_drawing_coordinates_json: manualDrawing ? JSON.stringify(manualDrawing) : null,
    manual_drawing_geojson: buildManualDrawingGeoJson(item),
  };
}

function buildActionsMapCsvRow(item: ActionMapItem): ActionCsvRowWithDrawing {
  return {
    ...buildCsvIdentityFields(item),
    ...buildCsvActionFields(item),
    ...buildCsvGeometryFields(item),
  };
}

export function toActionsMapCsvRows(items: ActionMapItem[]): ActionCsvRowWithDrawing[] {
  return items.map(buildActionsMapCsvRow);
}
