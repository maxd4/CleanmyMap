import { resolveActionDepartmentForPersistence } from "@/lib/geo/action-department-resolver";
import { normalizeActionPreparationData } from "@/lib/route/route-operational";
import {
  persistResolvedRouteTargetDistance,
  resolveRouteTargetDistance,
} from "@/lib/actions/route-target-distance";
import type { ActionRow } from "@/types/database";
import type { ActionPreparationData } from "./types";
import type { ActionUpdateInput } from "./action-update-audit";
import { resolveNextActionStatus } from "./action-update-status";
import {
  buildManualActionGeometryUpdate,
  buildObservedActionGeometryUpdate,
  getAcceptedActionDrawing,
  geometryRepresentativeCoordinates,
} from "./action-observed-geometry";
import { resolveActionTemporalInstants } from "./temporal";
import { preserveServerManagedRouteMetadata } from "./action-update-preparation";

function hasOwnField(value: object, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, field);
}

function preserveDeclaredActivitySummary(
  current: ActionPreparationData,
  submitted: ActionPreparationData,
): ActionPreparationData {
  return {
    ...submitted,
    ...(hasOwnField(submitted, "declaredTotalDistanceMeters") || current.declaredTotalDistanceMeters === undefined
      ? {}
      : { declaredTotalDistanceMeters: current.declaredTotalDistanceMeters }),
    ...(hasOwnField(submitted, "declaredStepCount") || current.declaredStepCount === undefined
      ? {}
      : { declaredStepCount: current.declaredStepCount }),
    ...(hasOwnField(submitted, "declaredActivitySummarySource") || current.declaredActivitySummarySource === undefined
      ? {}
      : { declaredActivitySummarySource: current.declaredActivitySummarySource }),
  };
}

function prepareDurationMetadataForUpdate(
  currentPreparationData: ActionPreparationData,
  submittedPreparationData: ActionPreparationData,
  body: ActionUpdateInput,
): ActionPreparationData {
  const nextPreparationData = { ...submittedPreparationData };
  if (
    !hasOwnField(nextPreparationData, "durationMinutesDeclared") &&
    currentPreparationData.durationMinutesDeclared !== undefined
  ) {
    nextPreparationData.durationMinutesDeclared = currentPreparationData.durationMinutesDeclared;
  }
  if (
    !hasOwnField(nextPreparationData, "estimatedDurationMinutes") &&
    currentPreparationData.estimatedDurationMinutes !== undefined
  ) {
    nextPreparationData.estimatedDurationMinutes = currentPreparationData.estimatedDurationMinutes;
  }
  if (
    !hasOwnField(nextPreparationData, "routeTargetDistanceKm") &&
    currentPreparationData.routeTargetDistanceKm !== undefined
  ) {
    nextPreparationData.routeTargetDistanceKm = currentPreparationData.routeTargetDistanceKm;
  }
  if (
    !hasOwnField(nextPreparationData, "routeTargetDistanceSource") &&
    currentPreparationData.routeTargetDistanceSource !== undefined
  ) {
    nextPreparationData.routeTargetDistanceSource = currentPreparationData.routeTargetDistanceSource;
  }
  if (
    !hasOwnField(nextPreparationData, "routeTargetDistancePolicyVersion") &&
    currentPreparationData.routeTargetDistancePolicyVersion !== undefined
  ) {
    nextPreparationData.routeTargetDistancePolicyVersion = currentPreparationData.routeTargetDistancePolicyVersion;
  }
  Object.assign(nextPreparationData, preserveDeclaredActivitySummary(currentPreparationData, nextPreparationData));
  // Older Mobile/editor payloads do not own this Web practice field. Preserve
  // an existing explicit value unless a client sends a deliberate boolean.
  if (!hasOwnField(nextPreparationData, "plogging") && currentPreparationData.plogging !== undefined) {
    nextPreparationData.plogging = currentPreparationData.plogging;
  }
  if (
    body.durationMinutes !== undefined &&
    !hasOwnField(submittedPreparationData, "durationMinutesDeclared")
  ) {
    nextPreparationData.durationMinutesDeclared = true;
  }
  return nextPreparationData;
}

function buildPhaseAndPreparationFields(
  current: ActionRow,
  body: ActionUpdateInput,
): Record<string, unknown> {
  const updateData: Record<string, unknown> = {};
  if (body.actionPhase) {
    updateData["action_phase"] = body.actionPhase;
    if (body.actionPhase !== "post_action_draft") {
      updateData["status"] = resolveNextActionStatus({
        currentStatus: current.status,
        actionPhase: body.actionPhase,
      });
    }
  }
  if (body.preparationData !== undefined) {
    const currentPreparationData = normalizeActionPreparationData(current.preparation_data ?? {});
    const nextPreparationData = prepareDurationMetadataForUpdate(
      currentPreparationData,
      normalizeActionPreparationData(
        preserveServerManagedRouteMetadata(currentPreparationData, body.preparationData ?? {}),
      ),
      body,
    );
    const resolvedTarget = resolveRouteTargetDistance({
      durationMinutes: body.durationMinutes ?? current.duration_minutes,
      durationMinutesDeclared: nextPreparationData.durationMinutesDeclared,
      routeTargetDistanceKm: nextPreparationData.routeTargetDistanceKm,
      routeTargetDistanceSource: nextPreparationData.routeTargetDistanceSource,
      routeTargetDistancePolicyVersion: body.durationMinutes === undefined
        ? nextPreparationData.routeTargetDistancePolicyVersion
        : undefined,
    });
    updateData["preparation_data"] = persistResolvedRouteTargetDistance(
      nextPreparationData,
      resolvedTarget,
    );
  }
  return updateData;
}

function buildScalarFields(body: ActionUpdateInput): Record<string, unknown> {
  const updateData: Record<string, unknown> = {};
  if (body.actorName !== undefined) updateData["actor_name"] = body.actorName.trim() || null;
  if (body.actionDate !== undefined) updateData["action_date"] = body.actionDate;
  if (body.locationLabel !== undefined) updateData["location_label"] = body.locationLabel.trim();
  if (body.latitude !== undefined) updateData["latitude"] = body.latitude;
  if (body.longitude !== undefined) updateData["longitude"] = body.longitude;
  return updateData;
}

export function getExplicitDrawing(body: ActionUpdateInput) {
  return body.manualDrawing &&
    (body.geometrySource === "manual" || body.geometrySource === "gpx_import")
    ? body.manualDrawing
    : null;
}

function geometryCoordinates(current: ActionRow, body: ActionUpdateInput) {
  return geometryRepresentativeCoordinates(
    getAcceptedActionDrawing({
      current,
      drawing: getExplicitDrawing(body),
      source: body.geometrySource,
    }),
  );
}

async function buildDepartmentFields(
  current: ActionRow,
  body: ActionUpdateInput,
): Promise<Record<string, unknown>> {
  const representative = geometryCoordinates(current, body);
  const nextLatitude = representative?.latitude ?? body.latitude ?? current.latitude;
  const nextLongitude = representative?.longitude ?? body.longitude ?? current.longitude;
  const coordinatesChanged =
    nextLatitude !== current.latitude || nextLongitude !== current.longitude;
  const department = await resolveActionDepartmentForPersistence({
    latitude: nextLatitude,
    longitude: nextLongitude,
    geometry: coordinatesChanged
      ? null
      : {
          kind: current.derived_geometry_kind,
          geojson: current.derived_geometry_geojson,
        },
    existingDepartmentCode: current.department_code,
    existingDepartmentName: current.department_name,
    existingRegionCountryCode: current.region_country_code,
    existingRegionCode: current.region_code,
    existingRegionName: current.region_name,
    spatiallyChanged: coordinatesChanged,
  });
  return {
    department_code: department.departmentCode,
    department_name: department.departmentName,
    region_country_code: department.regionCountryCode,
    region_code: department.regionCode,
    region_name: department.regionName,
  };
}

function buildTimingFields(
  current: ActionRow,
  body: ActionUpdateInput,
): Record<string, unknown> {
  const updateData: Record<string, unknown> = {};
  if (body.wasteKg !== undefined) updateData["waste_kg"] = body.wasteKg;
  if (body.collectorsCount !== undefined) updateData["collectors_count"] = body.collectorsCount;
  if (body.durationMinutes !== undefined) {
    updateData["duration_minutes"] = body.durationMinutes;
    if (body.preparationData === undefined) {
      const currentPreparationData = normalizeActionPreparationData(
        current.preparation_data ?? {},
      );
      const preparationDataForUpdate = {
        ...currentPreparationData,
        durationMinutesDeclared: true,
      };
      const resolvedTarget = resolveRouteTargetDistance({
        durationMinutes: body.durationMinutes,
        durationMinutesDeclared: preparationDataForUpdate.durationMinutesDeclared,
        routeTargetDistanceKm: preparationDataForUpdate.routeTargetDistanceKm,
        routeTargetDistanceSource: preparationDataForUpdate.routeTargetDistanceSource,
        routeTargetDistancePolicyVersion: undefined,
      });
      updateData["preparation_data"] = persistResolvedRouteTargetDistance(
        preparationDataForUpdate,
        resolvedTarget,
      );
    }
  }
  if (body.eventStartTime !== undefined) updateData["event_start_time"] = body.eventStartTime;
  if (body.eventEndTime !== undefined) updateData["event_end_time"] = body.eventEndTime;
  if (body.actionTimezone !== undefined) updateData["action_timezone"] = body.actionTimezone;
  if (
    body.actionDate !== undefined ||
    body.actionTimezone !== undefined ||
    body.eventStartTime !== undefined ||
    body.eventEndTime !== undefined
  ) {
    const temporal = resolveActionTemporalInstants({
      actionDate: body.actionDate ?? current.action_date,
      actionTimezone: body.actionTimezone !== undefined ? body.actionTimezone : current.action_timezone,
      eventStartTime: body.eventStartTime !== undefined ? body.eventStartTime : current.event_start_time,
      eventEndTime: body.eventEndTime !== undefined ? body.eventEndTime : current.event_end_time,
    });
    updateData["action_timezone"] = temporal.timeZone;
    updateData["event_start_at"] = temporal.startAt.toISOString();
    updateData["event_end_at"] = temporal.endAt?.toISOString() ?? null;
  }
  if (body.organizerType !== undefined) updateData["organizer_type"] = body.organizerType;
  if (body.organizerId !== undefined) updateData["organizer_id"] = body.organizerId;
  if (body.organizerName !== undefined) updateData["organizer_name"] = body.organizerName?.trim() || null;
  return updateData;
}

function buildCleanMyMapCollaborationField(body: ActionUpdateInput): Record<string, unknown> {
  if (body.organizerType === "spontaneous") return { cleanmymap_collaboration_declared: false };
  return body.cleanmymapCollaborationDeclared === undefined
    ? {}
    : { cleanmymap_collaboration_declared: body.cleanmymapCollaborationDeclared };
}

export async function buildActionUpdateFields(params: {
  current: ActionRow;
  body: ActionUpdateInput;
}): Promise<Record<string, unknown>> {
  const { current, body } = params;
  const updateData: Record<string, unknown> = {};
  Object.assign(updateData, buildPhaseAndPreparationFields(current, body));
  Object.assign(updateData, buildScalarFields(body));
  Object.assign(updateData, buildCleanMyMapCollaborationField(body));
  Object.assign(updateData, await buildDepartmentFields(current, body));
  Object.assign(updateData, buildTimingFields(current, body));
  if (body.accessMode !== undefined) updateData["access_mode"] = body.accessMode;

  const drawing = getAcceptedActionDrawing({
    current,
    drawing: getExplicitDrawing(body),
    source: body.geometrySource,
  });
  if (drawing) {
    const geometryUpdate =
      body.geometrySource === "gpx_import"
        ? buildObservedActionGeometryUpdate({
            current,
            drawing,
            source: "gpx_import",
            preparationData: updateData.preparation_data as ActionPreparationData | undefined,
            gpxImport: body.preparationData?.gpxImport,
          })
        : buildManualActionGeometryUpdate({
            current,
            drawing,
            preparationData: updateData.preparation_data as ActionPreparationData | undefined,
          });
    Object.assign(updateData, geometryUpdate);
    const representative = geometryRepresentativeCoordinates(drawing);
    if (representative) {
      updateData["latitude"] = representative.latitude;
      updateData["longitude"] = representative.longitude;
    }
  }

  return updateData;
}
