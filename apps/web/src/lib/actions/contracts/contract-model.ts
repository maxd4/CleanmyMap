import {
  ActionRecordType,
  ActionStatus,
  ActionSubmissionMode,
  ActionPhase,
  ActionPreparationData,
  ActionWasteBreakdown,
  ActionPhotoAsset,
  ActionVisionEstimate,
  ActionDrawing,
  ActionGeometryKind,
  ActionGeometrySource,
  ActionGeometryOrigin,
} from "../types";
import {
  buildPersistedGeometryFromStoredFields,
  type PersistedDerivedGeometry,
} from "../geometry/derived-geometry";
import { normalizeClockTime } from "../time-contract";
import type { ActionWasteMeasurementMethod } from "@/lib/waste/measurement";
import type { WasteCategorySlug } from "@/lib/waste";
import type { OrganizerType } from "../organizer-type";
import type { ActionContext, ActionContextSource } from "../action-context";
import type { ActionCigaretteButtsMeasurements } from "@/lib/waste/cigarette-butts";
import type { ActionVolunteerParticipation, CollectorsCountProvenance } from "../volunteer-participation";
import { normalizeActionPreparationData } from "@/lib/route/route-operational";
import { projectAdministrativeRequirementsForRead } from "@/lib/actions/administrative-requirements";

export type ActionEntityType = ActionRecordType;

type ActionDataLocation = {
  label: string;
  latitude: number | null;
  longitude: number | null;
  departmentCode: string | null;
  departmentName: string | null;
  regionCountryCode?: string | null;
  regionCode?: string | null;
  regionName?: string | null;
};

type ActionDataGeometry = {
  kind: ActionGeometryKind;
  coordinates: [number, number][];
  geojson: string | null;
  confidence: number | null;
  geometrySource: ActionGeometrySource;
  origin: ActionGeometryOrigin;
};

type ActionDataDates = {
  observedAt: string;
  observationDate?: string | null;
  createdAt: string | null;
  importedAt: string | null;
  validatedAt: string | null;
  eventStartTime?: string | null;
  eventEndTime?: string | null;
  actionTimezone?: string | null;
  eventStartAt?: string | null;
  eventEndAt?: string | null;
};

type ActionDataMetadata = {
  actorName: string | null;
  associationName: string | null;
  organizerType: OrganizerType | null;
  actionContext?: ActionContext | null;
  actionContextSource?: ActionContextSource | null;
  schoolContextConfirmed?: boolean | null;
  groupJoinEnabled: boolean;
  actionPhase: ActionPhase;
  preparationData: ActionPreparationData | null;
  placeType: string | null;
  departureLocationLabel: string | null;
  arrivalLocationLabel: string | null;
  routeStyle: "direct" | "souple" | null;
  routeAdjustmentMessage: string | null;
  notes: string | null;
  notesPlain: string | null;
  submissionMode: ActionSubmissionMode | null;
  wasteBreakdown: ActionWasteBreakdown | null;
  wasteMeasurementMethod?: ActionWasteMeasurementMethod | null;
  cigaretteButtsMeasurements?: ActionCigaretteButtsMeasurements | null;
  volunteerParticipation?: ActionVolunteerParticipation | null;
  cigaretteButtsKg?: number | null;
  /** Structured Trash Spotter categories read from the transient notes marker. */
  wasteCategories?: WasteCategorySlug[] | null;
  photos: ActionPhotoAsset[] | null;
  visionEstimate: ActionVisionEstimate | null;
  wasteKg: number | null;
  cigaretteButts: number | null;
  /** Explicit residual pollution measured after the action, when available. */
  postActionPollutionScore?: number | null;
  /** Future canonical quantitative Trash Spotter observation, when available. */
  observedPollutionScore?: number | null;
  volunteersCount: number | null;
  collectorsCount?: number | null;
  collectorsCountProvenance?: CollectorsCountProvenance | null;
  collectionAttributionVersion?: "collectors-v1" | null;
  durationMinutes: number;
  manualDrawing: ActionDrawing | null;
};

export type ActionDataContract = {
  id: string;
  type: ActionEntityType;
  status: ActionStatus;
  source: string;
  sourceStatus?: string | null;
  createdByClerkId?: string | null;
  publishedAt?: string | null;
  moderationVisibility?: "visible" | "hidden" | null;
  location: ActionDataLocation;
  geometry: ActionDataGeometry;
  dates: ActionDataDates;
  metadata: ActionDataMetadata;
  dataQuality?: import("../quality/data-quality-types").ActionDataQualitySummary;
};

export type BuildActionContractParams = {
  id: string;
  type: ActionEntityType;
  status: ActionStatus;
  source: string;
  sourceStatus?: string | null;
  createdByClerkId?: string | null;
  publishedAt?: string | null;
  moderationVisibility?: "visible" | "hidden" | null;
  observedAt: string;
  observationDate?: string | null;
  createdAt?: string | null;
  importedAt?: string | null;
  validatedAt?: string | null;
  locationLabel: string;
  latitude: number | null;
  longitude: number | null;
  departmentCode?: string | null;
  departmentName?: string | null;
  regionCountryCode?: string | null;
  regionCode?: string | null;
  regionName?: string | null;
  wasteKg?: number | null;
  cigaretteButtsKg?: number | null;
  cigaretteButts?: number | null;
  postActionPollutionScore?: number | null;
  /** Optional future measured score for a quantified Trash Spotter observation. */
  observedPollutionScore?: number | null;
  volunteersCount?: number | null;
  collectorsCount?: number | null;
  collectorsCountProvenance?: CollectorsCountProvenance | null;
  collectionAttributionVersion?: "collectors-v1" | null;
  durationMinutes?: number | null;
  eventStartTime?: string | null;
  eventEndTime?: string | null;
  actionTimezone?: string | null;
  eventStartAt?: string | null;
  eventEndAt?: string | null;
  actorName?: string | null;
  associationName?: string | null;
  organizerType?: OrganizerType | null;
  actionContext?: ActionContext | null;
  actionContextSource?: ActionContextSource | null;
  schoolContextConfirmed?: boolean | null;
  groupJoinEnabled?: boolean | null;
  actionPhase?: ActionPhase | null;
  preparationData?: ActionPreparationData | null;
  placeType?: string | null;
  departureLocationLabel?: string | null;
  arrivalLocationLabel?: string | null;
  routeStyle?: "direct" | "souple" | null;
  routeAdjustmentMessage?: string | null;
  notes?: string | null;
  notesPlain?: string | null;
  submissionMode?: ActionSubmissionMode | null;
  wasteBreakdown?: ActionWasteBreakdown | null;
  wasteMeasurementMethod?: ActionWasteMeasurementMethod | null;
  cigaretteButtsMeasurements?: ActionCigaretteButtsMeasurements | null;
  volunteerParticipation?: ActionVolunteerParticipation | null;
  wasteCategories?: WasteCategorySlug[] | null;
  photos?: ActionPhotoAsset[] | null;
  visionEstimate?: ActionVisionEstimate | null;
  manualDrawing?: ActionDrawing | null;
  manualDrawingGeoJson?: string | null;
  derivedGeometryKind?: ActionGeometryKind | null;
  derivedGeometryGeoJson?: string | null;
  geometryConfidence?: number | null;
  geometrySource?: ActionGeometrySource | null;
};

function toFiniteNumber(
  value: number | null | undefined,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return value;
}

function normalizeObservedDate(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return parsed.toISOString().slice(0, 10);
}

function normalizeOptionalObservationDate(raw: string | null | undefined): string | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const parsed = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw ? null : raw;
}

function normalizeCoordinate(
  value: number | null | undefined,
): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  return toFiniteNumber(value, 0);
}

function buildPersistedActionGeometry(params: BuildActionContractParams): PersistedDerivedGeometry {
  const manualDrawing = params.manualDrawing ?? null;
  const latitude = normalizeCoordinate(params.latitude);
  const longitude = normalizeCoordinate(params.longitude);

  return buildPersistedGeometryFromStoredFields({
    derivedGeometryKind: params.derivedGeometryKind ?? null,
    derivedGeometryGeoJson: params.derivedGeometryGeoJson ?? null,
    geometrySource: params.geometrySource ?? null,
    geometryConfidence: params.geometryConfidence ?? null,
    manualDrawing,
    manualDrawingGeoJson: params.manualDrawingGeoJson ?? null,
    latitude,
    longitude,
    locationLabel: params.locationLabel,
    departureLocationLabel: params.departureLocationLabel ?? null,
    arrivalLocationLabel: params.arrivalLocationLabel ?? null,
    routeStyle: params.routeStyle ?? null,
  });
}

function buildActionDates(params: BuildActionContractParams): ActionDataDates {
  return {
    observedAt: normalizeObservedDate(params.observedAt),
    ...(params.observationDate !== undefined ? { observationDate: normalizeOptionalObservationDate(params.observationDate) } : {}),
    createdAt: params.createdAt ?? null,
    importedAt: params.importedAt ?? null,
    validatedAt: params.validatedAt ?? null,
    eventStartTime: normalizeClockTime(params.eventStartTime),
    eventEndTime: normalizeClockTime(params.eventEndTime),
    actionTimezone: params.actionTimezone ?? "Europe/Paris",
    eventStartAt: params.eventStartAt ?? null,
    eventEndAt: params.eventEndAt ?? null,
  };
}

function buildActionIdentityMetadata(
  params: BuildActionContractParams,
): Pick<
  ActionDataMetadata,
  "actorName" | "associationName" | "organizerType" | "actionContext" | "actionContextSource" | "schoolContextConfirmed" | "groupJoinEnabled" | "actionPhase" | "preparationData"
> {
  return {
    actorName: params.actorName ?? null,
    associationName: params.associationName ?? null,
    organizerType: params.organizerType ?? null,
    actionContext: params.actionContext ?? null,
    actionContextSource: params.actionContextSource ?? null,
    schoolContextConfirmed: params.schoolContextConfirmed ?? null,
    groupJoinEnabled: params.groupJoinEnabled ?? false,
    actionPhase: params.actionPhase ?? "post_action_complete",
    preparationData: params.preparationData
      ? (() => {
          const preparationData = normalizeActionPreparationData(params.preparationData);
          return preparationData.administrativeRequirements
            ? {
                ...preparationData,
                administrativeRequirements: projectAdministrativeRequirementsForRead(
                  preparationData.administrativeRequirements,
                ),
              }
            : preparationData;
        })()
      : null,
  };
}

function buildActionRouteMetadata(
  params: BuildActionContractParams,
): Pick<
  ActionDataMetadata,
  | "placeType"
  | "departureLocationLabel"
  | "arrivalLocationLabel"
  | "routeStyle"
  | "routeAdjustmentMessage"
> {
  return {
    placeType: params.placeType ?? null,
    departureLocationLabel: params.departureLocationLabel ?? null,
    arrivalLocationLabel: params.arrivalLocationLabel ?? null,
    routeStyle: params.routeStyle ?? null,
    routeAdjustmentMessage: params.routeAdjustmentMessage ?? null,
  };
}

function buildActionNoteMetadata(
  params: BuildActionContractParams,
): Pick<
  ActionDataMetadata,
  | "notes"
  | "notesPlain"
  | "submissionMode"
  | "wasteBreakdown"
  | "wasteMeasurementMethod"
  | "cigaretteButtsMeasurements"
  | "volunteerParticipation"
  | "cigaretteButtsKg"
  | "wasteCategories"
> {
  return {
    notes: params.notes ?? null,
    notesPlain: params.notesPlain ?? null,
    submissionMode: params.submissionMode ?? null,
    wasteBreakdown: params.wasteBreakdown ?? null,
    wasteMeasurementMethod: params.wasteMeasurementMethod ?? null,
    cigaretteButtsMeasurements: params.cigaretteButtsMeasurements ?? null,
    volunteerParticipation: params.volunteerParticipation ?? null,
    cigaretteButtsKg: params.cigaretteButtsKg ?? null,
    wasteCategories: params.wasteCategories ? [...params.wasteCategories] : null,
  };
}

function buildActionMediaMetadata(
  params: BuildActionContractParams,
): Pick<ActionDataMetadata, "photos" | "visionEstimate" | "manualDrawing"> {
  return {
    photos: params.photos ?? null,
    visionEstimate: params.visionEstimate ?? null,
    manualDrawing: params.manualDrawing ?? null,
  };
}

function buildActionMeasureMetadata(
  params: BuildActionContractParams,
): Pick<
  ActionDataMetadata,
  | "wasteKg"
  | "cigaretteButts"
  | "postActionPollutionScore"
  | "volunteersCount"
  | "collectorsCount"
  | "collectorsCountProvenance"
  | "collectionAttributionVersion"
  | "durationMinutes"
> & { observedPollutionScore?: number | null } {
  const metadata: Pick<
    ActionDataMetadata,
    | "wasteKg"
    | "cigaretteButts"
    | "postActionPollutionScore"
    | "volunteersCount"
    | "collectorsCount"
    | "collectorsCountProvenance"
    | "collectionAttributionVersion"
    | "durationMinutes"
  > & { observedPollutionScore?: number | null } = {
    wasteKg: normalizeNullableNumber(params.wasteKg),
    cigaretteButts: normalizeNullableCount(params.cigaretteButts),
    postActionPollutionScore:
      params.postActionPollutionScore === null ||
      params.postActionPollutionScore === undefined
        ? undefined
        : toFiniteNumber(params.postActionPollutionScore, 0),
    volunteersCount: normalizeNullableCount(params.volunteersCount),
    collectorsCount: normalizeNullableCount(params.collectorsCount),
    collectorsCountProvenance: params.collectorsCountProvenance ?? null,
    collectionAttributionVersion: params.collectionAttributionVersion ?? null,
    durationMinutes: normalizeCount(params.durationMinutes),
  };

  if (params.observedPollutionScore !== undefined) {
    metadata.observedPollutionScore =
      params.observedPollutionScore === null
        ? null
        : toFiniteNumber(params.observedPollutionScore, 0);
  }

  return metadata;
}

function normalizeNullableNumber(value: number | null | undefined): number | null {
  return value === undefined || value === null ? null : toFiniteNumber(value, 0);
}

function normalizeCount(value: number | null | undefined): number {
  return Math.max(0, Math.trunc(toFiniteNumber(value, 0)));
}

function normalizeNullableCount(
  value: number | null | undefined,
): number | null {
  return value === undefined || value === null
    ? null
    : Math.max(0, Math.trunc(toFiniteNumber(value, 0)));
}

function buildActionMetadata(
  params: BuildActionContractParams,
): ActionDataMetadata {
  return {
    ...buildActionIdentityMetadata(params),
    ...buildActionRouteMetadata(params),
    ...buildActionNoteMetadata(params),
    ...buildActionMediaMetadata(params),
    ...buildActionMeasureMetadata(params),
  };
}

/**
 * Construit un objet ActionDataContract standardisé à partir de données brutes (souvent issues de Supabase).
 */
export function buildActionDataContract(
  params: BuildActionContractParams,
): ActionDataContract {
  const latitude = normalizeCoordinate(params.latitude);
  const longitude = normalizeCoordinate(params.longitude);
  const persistedGeometry = buildPersistedActionGeometry(params);

  return {
    id: params.id,
    type: params.type,
    status: params.status,
    source: params.source,
    sourceStatus: params.sourceStatus ?? params.status,
    createdByClerkId: params.createdByClerkId ?? null,
    publishedAt: params.publishedAt ?? null,
    moderationVisibility: params.moderationVisibility ?? null,
    location: {
      label: params.locationLabel,
      latitude,
      longitude,
      departmentCode: params.departmentCode ?? null,
      departmentName: params.departmentName ?? null,
      regionCountryCode: params.regionCountryCode ?? null,
      regionCode: params.regionCode ?? null,
      regionName: params.regionName ?? null,
    },
    geometry: persistedGeometry,
    dates: buildActionDates(params),
    metadata: buildActionMetadata(params),
  };
}
