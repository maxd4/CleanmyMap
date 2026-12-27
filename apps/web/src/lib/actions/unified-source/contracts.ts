import { parseDrawingFromNotes, toGeoJsonString } from "@/lib/actions/geometry/drawing";
import { extractActionMetadataFromNotes } from "@/lib/actions/metadata";
import {
  buildActionDataContract,
} from "@/lib/actions/contracts/contract-model";
import {
  auditActionData,
} from "@/lib/actions/quality/data-quality";
import {
  parseWasteCategoriesFromNotes,
  stripWasteCategoryMarkersFromNotes,
} from "@/lib/waste";
import type { ActionContractCreatePayload } from "@/lib/actions/contracts/contract-builders";
import type { ActionStatus } from "@/lib/actions/types";
import type { ActionRow } from "@/types/database";
import { normalizeCreatePayload } from "@/lib/actions/contracts/contract-builders";
import type {
  ActionDataContract,
  ActionEntityType,
} from "@/lib/actions/contracts/contract-model";
import {
  CURRENT_ROUTE_DISTANCE_POLICY,
  type RouteDistancePolicy,
} from "@/lib/actions/route-target-distance";
import { rebaseRouteTargetDistancePolicy } from "@/lib/actions/route-target-policy-rebase";
import type {
  TrashSpotterSpotRow,
} from "./types";
import { resolvePersistedVolunteerParticipation } from "../volunteer-participation";

export type {
  TrashSpotterSpotRow,
  UnifiedActionContractsParams,
  UnifiedActionSourceLoadResult,
  UnifiedContractCandidate,
  UnifiedContractOrigin,
  UnifiedSourceHealth,
} from "./types";

export function normalizeExternalActionImport(
  payload: ActionContractCreatePayload,
): {
  payload: ReturnType<typeof normalizeCreatePayload>;
  dataQuality: ReturnType<typeof auditActionData>;
} {
  const normalizedPayload = normalizeCreatePayload(payload);
  return {
    payload: normalizedPayload,
    dataQuality: auditActionData({
      observedAt: payload.dates.observedAt,
      locationLabel: payload.location.label,
      latitude: payload.location.latitude,
      longitude: payload.location.longitude,
      wasteKg: payload.metadata.wasteKg,
      cigaretteButts: payload.metadata.cigaretteButts,
      volunteersCount: payload.metadata.volunteersCount,
      durationMinutes: payload.metadata.durationMinutes,
      wasteMeasurementMethod: payload.metadata.wasteMeasurementMethod,
    }),
  };
}

export function mapActionStatusToSpotStatuses(
  status: ActionStatus | null,
): TrashSpotterSpotRow["status"][] | null {
  if (!status) {
    return null;
  }
  if (status === "pending") {
    return ["new"];
  }
  if (status === "approved") {
    return ["validated", "cleaned"];
  }
  return [];
}

function mapSpotStatusToActionStatus(
  status: TrashSpotterSpotRow["status"],
): ActionStatus {
  if (status === "validated" || status === "cleaned") {
    return "approved";
  }
  return "pending";
}

function mapCanonicalSpotTypeToEntityType(
  spotType: string | null,
): ActionEntityType {
  return (spotType ?? "").trim().toLowerCase() === "spot"
    ? "spot"
    : "clean_place";
}

function buildActionContractInput(
  row: ActionRow,
  parsedNotes: ReturnType<typeof parseDrawingFromNotes>,
  parsedMetadata: ReturnType<typeof extractActionMetadataFromNotes>,
  preparationData: ActionRow["preparation_data"],
) {
  return {
    id: row.id,
    type: "action" as const,
    status: row.status,
    source: "actions" as const,
    sourceStatus: row.status,
    createdByClerkId: row.created_by_clerk_id,
    publishedAt: row.published_at ?? null,
    moderationVisibility: row.moderation_visibility ?? null,
    observedAt: row.action_date,
    actionTimezone: row.action_timezone ?? "Europe/Paris",
    eventStartAt: row.event_start_at ?? null,
    eventEndAt: row.event_end_at ?? null,
    createdAt: row.created_at,
    importedAt: row.updated_at ?? null,
    locationLabel: row.location_label,
    latitude: row.latitude,
    longitude: row.longitude,
    departmentCode: row.department_code ?? null,
    departmentName: row.department_name ?? null,
    derivedGeometryKind: row.derived_geometry_kind ?? null,
    derivedGeometryGeoJson: row.derived_geometry_geojson ?? null,
    geometryConfidence: row.geometry_confidence ?? null,
    geometrySource: row.geometry_source ?? null,
    wasteKg: row.waste_kg,
    ...buildActionContractDetailFields(row, parsedNotes, parsedMetadata, preparationData),
  };
}

function buildActionContractDetailFields(
  row: ActionRow,
  parsedNotes: ReturnType<typeof parseDrawingFromNotes>,
  parsedMetadata: ReturnType<typeof extractActionMetadataFromNotes>,
  preparationData: ActionRow["preparation_data"],
) {
  return {
    cigaretteButtsMeasurements: parsedMetadata.cigaretteButtsMeasurements,
    volunteerParticipation: resolvePersistedVolunteerParticipation({
      childrenCount: row.children_count,
      adultCount: row.adult_count,
      retiredCount: row.retired_count,
      volunteersCount: row.volunteers_count,
      legacyParticipation: parsedMetadata.volunteerParticipation,
    }),
    collectorsCount: row.collectors_count,
    collectorsCountProvenance: parsedMetadata.collectorsCountProvenance ?? ("historical_unknown" as const),
    collectionAttributionVersion: parsedMetadata.collectionAttributionVersion,
    cigaretteButtsKg: parsedMetadata.cigaretteButtsKg,
    cigaretteButts: row.cigarette_butts,
    volunteersCount: row.volunteers_count,
    durationMinutes: row.duration_minutes,
    eventStartTime: row.event_start_time ?? null,
    eventEndTime: row.event_end_time ?? null,
    actorName: row.actor_name,
    associationName: parsedMetadata.associationName,
    organizerType: row.organizer_type,
    actionContext: row.action_context ?? null,
    actionContextSource: row.action_context_source ?? null,
    schoolContextConfirmed: row.school_context_confirmed ?? null,
    groupJoinEnabled: parsedMetadata.groupJoinEnabled,
    actionPhase: row.action_phase ?? "post_action_complete",
    preparationData,
    placeType: parsedMetadata.placeType,
    departureLocationLabel: parsedMetadata.departureLocationLabel,
    arrivalLocationLabel: parsedMetadata.arrivalLocationLabel,
    routeStyle: parsedMetadata.routeStyle,
    routeAdjustmentMessage: parsedMetadata.routeAdjustmentMessage,
    notes: parsedMetadata.cleanNotes,
    notesPlain: parsedMetadata.cleanNotes,
    submissionMode: parsedMetadata.submissionMode,
    wasteBreakdown: parsedMetadata.wasteBreakdown,
    wasteMeasurementMethod: parsedMetadata.wasteMeasurementMethod,
    manualDrawing: parsedNotes.manualDrawing,
    manualDrawingGeoJson: toGeoJsonString(parsedNotes.manualDrawing),
  };
}

function buildActionContractFromRow(
  row: ActionRow,
  policy: RouteDistancePolicy,
): ActionDataContract {
  const parsedNotes = parseDrawingFromNotes(row.notes);
  const parsedMetadata = extractActionMetadataFromNotes(parsedNotes.cleanNotes);
  const preparationData = rebaseRouteTargetDistancePolicy({
    preparationData: row.preparation_data ?? {},
    durationMinutes: row.duration_minutes,
    policy,
  });
  return buildActionDataContract(buildActionContractInput(row, parsedNotes, parsedMetadata, preparationData));
}

function toActionContractFromRow(
  row: ActionRow,
  policy: RouteDistancePolicy,
): ActionDataContract {
  const contract = buildActionContractFromRow(row, policy);
  return {
    ...contract,
    dataQuality: auditActionData({
      observedAt: row.action_date,
      locationLabel: row.location_label,
      latitude: row.latitude,
      longitude: row.longitude,
      wasteKg: row.waste_kg,
      cigaretteButts: row.cigarette_butts,
      volunteersCount: row.volunteers_count,
      durationMinutes: row.duration_minutes,
      geometrySource: row.geometry_source ?? contract.geometry.geometrySource,
      geometryConfidence: row.geometry_confidence ?? contract.geometry.confidence,
      hasGeometry: contract.geometry.coordinates.length > 0,
    }),
  };
}

function toSpotContractFromRow(row: TrashSpotterSpotRow): ActionDataContract {
  const type = mapCanonicalSpotTypeToEntityType(row.spot_type);
  const wasteCategories =
    type === "spot" ? parseWasteCategoriesFromNotes(row.notes) : [];
  const geometry = {
    kind: row.derived_geometry_kind,
    geojson: row.derived_geometry_geojson,
    confidence: row.geometry_confidence,
    source: row.geometry_source,
  };
  const contract = buildActionDataContract({
    id: row.id,
    type,
    status: mapSpotStatusToActionStatus(row.status),
    source: "trash_spotter_spots",
    sourceStatus: row.status,
    createdByClerkId: row.created_by_clerk_id,
    observedAt: row.created_at,
    observationDate: row.observed_at ?? null,
    createdAt: row.created_at,
    locationLabel: row.label,
    latitude: row.latitude,
    longitude: row.longitude,
    derivedGeometryKind: geometry.kind ?? null,
    derivedGeometryGeoJson: geometry.geojson ?? null,
    geometryConfidence: geometry.confidence ?? null,
    geometrySource: geometry.source ?? null,
    notes: stripWasteCategoryMarkersFromNotes(row.notes) ?? null,
    wasteCategories,
  });

  return {
    ...contract,
    dataQuality: auditActionData({
      observedAt: row.created_at,
      locationLabel: row.label,
      latitude: row.latitude,
      longitude: row.longitude,
      geometrySource: geometry.source ?? contract.geometry.geometrySource,
      geometryConfidence: geometry.confidence ?? contract.geometry.confidence,
      hasGeometry: contract.geometry.coordinates.length > 0,
    }),
  };
}

export function toActionContract(
  row: ActionRow,
  policy: RouteDistancePolicy = CURRENT_ROUTE_DISTANCE_POLICY,
): ActionDataContract {
  return toActionContractFromRow(row, policy);
}

export function toCanonicalSpotContract(row: TrashSpotterSpotRow): ActionDataContract {
  return toSpotContractFromRow(row);
}
