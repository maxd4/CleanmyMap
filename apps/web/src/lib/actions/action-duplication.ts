import { z } from "zod";
import { isWasteCategorySlug, type WasteCategorySlug } from "@/lib/waste";
import type { ActionRow } from "@/types/database";
import type { ActionPreparationData } from "./types";
import type { ActionContext } from "./action-context";
import { isOperationalRoute, normalizeActionPreparationData, normalizeOperationalRoute } from "@/lib/route/route-operational";
import { isRouteCalibrationContext } from "@/lib/route/route-calibration";
import { hasCryptographicallyVerifiedPlannerRouteInPreparation } from "@/lib/route/route-provenance-server";
import { isActionRouteVersioning } from "@/lib/route/route-active-version";

export type ActionDuplicatePrefill = {
  title: string;
  shortDescription: string;
  locationLabel: string;
  communeZoneLabel: string;
  meetingPoint: string;
  departureLocationLabel: string;
  midRouteLocationLabel: string;
  arrivalLocationLabel: string;
  latitude: number | null;
  longitude: number | null;
  arrivalCoordinates: ActionPreparationData["arrivalCoordinates"] | null;
  midRouteCoordinates: ActionPreparationData["midRouteCoordinates"] | null;
  interventionMode: ActionPreparationData["interventionMode"];
  plogging: boolean;
  routeTopology: ActionPreparationData["routeTopology"];
  routeTargetDistanceKm: number | null;
  routeTargetDistanceSource: ActionPreparationData["routeTargetDistanceSource"];
  plannedObjective: ActionPreparationData["plannedObjective"];
  placeType: string;
  estimatedDifficulty: ActionPreparationData["estimatedDifficulty"];
  accessibility: string;
  accessibilityStatus: ActionPreparationData["accessibilityStatus"];
  safetyInstructions: string;
  recommendedMaterials: string;
  materialsProvided: string;
  suggestedMaterials: NonNullable<ActionPreparationData["suggestedMaterials"]>;
  equipmentInventory: NonNullable<ActionPreparationData["equipmentInventory"]>;
  refreshmentsProvided: NonNullable<ActionPreparationData["refreshmentsProvided"]>;
  participantMessage: string;
  logisticsNotes: string;
  expectedWasteCategories: NonNullable<ActionPreparationData["expectedWasteCategories"]>;
  operationalRoute: ActionPreparationData["operationalRoute"] | null;
  routeCalibrationContext: ActionPreparationData["routeCalibrationContext"] | null;
  organizerType: ActionRow["organizer_type"];
  organizerId: string | null;
  organizerName: string;
  associationName: string;
  actionContext: ActionContext | null;
};

const templateConfigInputSchema = z.strictObject({
  title: z.string().trim().max(120).default(""),
  shortDescription: z.string().trim().max(1200).default(""),
  locationLabel: z.string().trim().max(255).default(""),
  communeZoneLabel: z.string().trim().max(255).default(""),
  meetingPoint: z.string().trim().max(255).default(""),
  departureLocationLabel: z.string().trim().max(255).default(""),
  midRouteLocationLabel: z.string().trim().max(255).default(""),
  arrivalLocationLabel: z.string().trim().max(255).default(""),
  latitude: z.number().finite().min(-90).max(90).nullable().default(null),
  longitude: z.number().finite().min(-180).max(180).nullable().default(null),
  // Source route checkpoints are deliberately discarded; only the primary
  // point and validated operational route may be reused.
  arrivalCoordinates: z.unknown().optional(),
  midRouteCoordinates: z.unknown().optional(),
  interventionMode: z.strictObject({ version: z.literal("intervention-mode-v1"), mode: z.enum(["fixed_area", "itinerary", "multi_zone"]) }).optional(),
  plogging: z.boolean().default(false),
  routeTopology: z.enum(["loop", "point_to_point"]).optional(),
  routeTargetDistanceKm: z.number().finite().min(0).max(1000).nullable().default(null),
  routeTargetDistanceSource: z.enum(["derived", "manual"]).optional(),
  plannedObjective: z.enum(["repérage", "nettoyage", "collecte_mégots", "action_mixte", "sensibilisation", "autre"]).optional(),
  placeType: z.string().trim().max(80).default(""),
  estimatedDifficulty: z.enum(["facile", "moderee", "soutenue"]).optional(),
  accessibility: z.string().trim().max(1200).default(""),
  accessibilityStatus: z.enum(["not_evaluated", "conditions_reported", "obstacles_identified", "to_confirm"]).optional(),
  safetyInstructions: z.string().trim().max(4000).default(""),
  recommendedMaterials: z.string().trim().max(2000).default(""),
  materialsProvided: z.string().trim().max(2000).default(""),
  suggestedMaterials: z.array(z.enum(["gloves", "bags", "grabbers", "visibility_vest"])).max(4).default([]),
  equipmentInventory: z.strictObject({
    glovesPairs: z.number().int().min(0).max(10000).optional(),
    garbageBags: z.number().int().min(0).max(10000).optional(),
    cigaretteButtBags: z.number().int().min(0).max(10000).optional(),
    grabbers: z.number().int().min(0).max(10000).optional(),
    highVisibilityVests: z.number().int().min(0).max(10000).optional(),
    luggageScaleAvailable: z.boolean().optional(),
    firstAidKitAvailable: z.boolean().optional(),
  }).default({}),
  refreshmentsProvided: z.strictObject({
    waterDuringAction: z.boolean().optional(),
    drinksAfterAction: z.boolean().optional(),
    snackAfterAction: z.boolean().optional(),
  }).default({}),
  participantMessage: z.string().trim().max(2000).default(""),
  logisticsNotes: z.string().trim().max(4000).default(""),
  expectedWasteCategories: z.array(z.string().refine(isWasteCategorySlug).transform((slug) => slug as WasteCategorySlug)).max(32).default([]),
  operationalRoute: z.unknown().optional(),
  routeCalibrationContext: z.unknown().optional(),
  // Source organizer identity is accepted only to discard it during reuse.
  organizerType: z.string().nullable().optional(),
  organizerId: z.string().nullable().optional(),
  organizerName: z.string().optional(),
  associationName: z.string().optional(),
  actionContext: z.unknown().optional(),
}).superRefine((value, context) => {
  if (value.operationalRoute === undefined || value.operationalRoute === null) return;
  const route = normalizeOperationalRoute(value.operationalRoute);
  if (!route || !isOperationalRoute(route)) {
    context.addIssue({ code: "custom", path: ["operationalRoute"], message: "Invalid reusable route" });
  }
});

export type ActionTemplateConfig = Omit<
  ActionDuplicatePrefill,
  "organizerType" | "organizerId" | "organizerName" | "associationName" | "actionContext" | "routeCalibrationContext"
> & { routeCalibrationContext: null };

/** Projects only reusable form configuration and always removes source proof and identity. */
export function sanitizeActionTemplateConfig(value: unknown): ActionTemplateConfig {
  const parsed = templateConfigInputSchema.parse(value);
  const operationalRoute = normalizeOperationalRoute(parsed.operationalRoute);
  return {
    title: parsed.title,
    shortDescription: parsed.shortDescription,
    locationLabel: parsed.locationLabel,
    communeZoneLabel: parsed.communeZoneLabel,
    meetingPoint: parsed.meetingPoint,
    departureLocationLabel: parsed.departureLocationLabel,
    midRouteLocationLabel: parsed.midRouteLocationLabel,
    arrivalLocationLabel: parsed.arrivalLocationLabel,
    latitude: parsed.latitude,
    longitude: parsed.longitude,
    arrivalCoordinates: null,
    midRouteCoordinates: null,
    interventionMode: parsed.interventionMode,
    plogging: parsed.plogging,
    routeTopology: parsed.routeTopology,
    routeTargetDistanceKm: parsed.routeTargetDistanceKm,
    routeTargetDistanceSource: parsed.routeTargetDistanceSource,
    plannedObjective: parsed.plannedObjective,
    placeType: parsed.placeType,
    estimatedDifficulty: parsed.estimatedDifficulty,
    accessibility: parsed.accessibility,
    accessibilityStatus: parsed.accessibilityStatus,
    safetyInstructions: parsed.safetyInstructions,
    recommendedMaterials: parsed.recommendedMaterials,
    materialsProvided: parsed.materialsProvided,
    suggestedMaterials: parsed.suggestedMaterials,
    equipmentInventory: parsed.equipmentInventory,
    refreshmentsProvided: parsed.refreshmentsProvided,
    participantMessage: parsed.participantMessage,
    logisticsNotes: parsed.logisticsNotes,
    expectedWasteCategories: parsed.expectedWasteCategories,
    operationalRoute: operationalRoute && isOperationalRoute(operationalRoute) ? operationalRoute : null,
    routeCalibrationContext: null,
  };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function reusableRoute(preparation: ActionPreparationData): Pick<ActionDuplicatePrefill, "operationalRoute" | "routeCalibrationContext"> {
  const operationalRoute = normalizeOperationalRoute(
    preparation.routeVersioning?.active?.operationalRoute ?? preparation.operationalRoute,
  );
  const context = preparation.routeCalibrationContext;
  if (!operationalRoute || !isOperationalRoute(operationalRoute)) {
    return { operationalRoute: null, routeCalibrationContext: null };
  }
  const matchesInitialSnapshot = Boolean(
    context &&
      isRouteCalibrationContext(context) &&
      hasCryptographicallyVerifiedPlannerRouteInPreparation({
        operationalRoute,
        routeCalibrationContext: context,
      }),
  );
  const hasAppliedServerVersion = Boolean(
    preparation.routeGeometryProvenance === "server_verified" &&
      preparation.routeVersioning &&
      isActionRouteVersioning(preparation.routeVersioning) &&
      preparation.routeVersioning.active.operationalRoute.routes.length > 0,
  );
  if (!matchesInitialSnapshot && !hasAppliedServerVersion) {
    return { operationalRoute: null, routeCalibrationContext: null };
  }
  return {
    operationalRoute,
    // A duplicate may reuse the geometry, but never carries the source
    // action's proof as a new creation authority.
    routeCalibrationContext: null,
  };
}

function buildDuplicateLocationFields(
  action: ActionRow,
  preparation: ActionPreparationData,
  fixedArea: boolean,
): Pick<ActionDuplicatePrefill, "locationLabel" | "communeZoneLabel" | "meetingPoint" | "departureLocationLabel" | "midRouteLocationLabel" | "arrivalLocationLabel" | "latitude" | "longitude" | "arrivalCoordinates" | "midRouteCoordinates"> {
  const locationLabel = text(action.location_label);
  return {
    locationLabel,
    communeZoneLabel: text(preparation.communeZoneLabel),
    meetingPoint: text(preparation.pointDeRendezVous) || locationLabel,
    departureLocationLabel: text(preparation.pointDeRendezVous) || locationLabel,
    midRouteLocationLabel: text(preparation.midRouteLocationLabel),
    arrivalLocationLabel: fixedArea ? "" : text(preparation.zoneCiblePrevue),
    latitude: typeof action.latitude === "number" && Number.isFinite(action.latitude) ? action.latitude : null,
    longitude: typeof action.longitude === "number" && Number.isFinite(action.longitude) ? action.longitude : null,
    arrivalCoordinates: fixedArea ? null : structuredClone(preparation.arrivalCoordinates ?? null),
    midRouteCoordinates: fixedArea ? null : structuredClone(preparation.midRouteCoordinates ?? null),
  };
}

function buildDuplicateRouteFields(
  preparation: ActionPreparationData,
  fixedArea: boolean,
): Pick<ActionDuplicatePrefill, "interventionMode" | "routeTopology" | "routeTargetDistanceKm" | "routeTargetDistanceSource" | "operationalRoute" | "routeCalibrationContext"> {
  const route = fixedArea ? { operationalRoute: null, routeCalibrationContext: null } : reusableRoute(preparation);
  return {
    interventionMode: preparation.interventionMode,
    routeTopology: fixedArea ? undefined : preparation.routeTopology,
    routeTargetDistanceKm: fixedArea ? null : (preparation.routeTargetDistanceKm ?? null),
    routeTargetDistanceSource: fixedArea ? undefined : preparation.routeTargetDistanceSource,
    operationalRoute: route.operationalRoute,
    routeCalibrationContext: route.routeCalibrationContext,
  };
}

function buildDuplicatePreparationFields(
  preparation: ActionPreparationData,
): Pick<ActionDuplicatePrefill, "plogging" | "title" | "shortDescription" | "plannedObjective" | "placeType" | "estimatedDifficulty" | "accessibility" | "accessibilityStatus" | "safetyInstructions" | "recommendedMaterials" | "materialsProvided" | "suggestedMaterials" | "equipmentInventory" | "refreshmentsProvided" | "participantMessage" | "logisticsNotes" | "expectedWasteCategories"> {
  return {
    plogging: preparation.plogging === true,
    title: text(preparation.actionTitle),
    shortDescription: text(preparation.shortDescription),
    plannedObjective: preparation.plannedObjective,
    placeType: text(preparation.placeType),
    estimatedDifficulty: preparation.estimatedDifficulty,
    accessibility: text(preparation.accessibility),
    accessibilityStatus: preparation.accessibilityStatus,
    safetyInstructions: text(preparation.safetyInstructions),
    recommendedMaterials: text(preparation.recommendedMaterials),
    materialsProvided: text(preparation.materialsProvided),
    suggestedMaterials: [...(preparation.suggestedMaterials ?? [])],
    equipmentInventory: structuredClone(preparation.equipmentInventory ?? {}),
    refreshmentsProvided: structuredClone(preparation.refreshmentsProvided ?? {}),
    participantMessage: text(preparation.participantMessage),
    logisticsNotes: text(preparation.logisticsNotes),
    expectedWasteCategories: [...(preparation.expectedWasteCategories ?? [])],
  };
}

function buildDuplicateOrganizerFields(
  action: ActionRow,
  preparation: ActionPreparationData,
): Pick<ActionDuplicatePrefill, "organizerType" | "organizerId" | "organizerName" | "associationName" | "actionContext"> {
  const organizerName = text(action.organizer_name);
  return {
    organizerType: action.organizer_type ?? null,
    organizerId: action.organizer_id ?? null,
    organizerName,
    associationName: organizerName || text(preparation.communeZoneLabel),
    actionContext: action.action_context_source === "explicit" ? action.action_context ?? null : null,
  };
}

export function buildActionDuplicatePrefill(action: ActionRow): ActionDuplicatePrefill {
  const preparation = normalizeActionPreparationData(action.preparation_data ?? {});
  const fixedArea = preparation.interventionMode?.mode === "fixed_area";
  return {
    ...buildDuplicatePreparationFields(preparation),
    ...buildDuplicateLocationFields(action, preparation, fixedArea),
    ...buildDuplicateRouteFields(preparation, fixedArea),
    ...buildDuplicateOrganizerFields(action, preparation),
  };
}
