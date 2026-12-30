import { z } from "zod";
import { isRouteCalibrationContext } from "@/lib/route/route-calibration";
import type { RouteCalibrationContext } from "@/lib/route/route-calibration";
import {
  isLegacyActualRoute,
  isOperationalRoute,
  normalizeOperationalRoute,
} from "@/lib/route/route-operational";
import type { OperationalRoute } from "@/lib/route/route-operational";
import {
  gpxImportMetadataSchema,
  locationCoordinatesSchema,
} from "./action-geometry";
import {
  volunteerParticipationSchema,
  wasteCategorySlugSchema,
} from "./action-measurements";
import { preparationFormalitiesSchemaFields } from "./action-formalities";
import {
  ACTION_ACCESSIBILITY_STATUSES,
  ACTION_EQUIPMENT_INVENTORY,
  ACTION_MATERIAL_SUGGESTIONS,
  ACTION_REFRESHMENT_OPTIONS,
  ACTION_EQUIPMENT_NEED_CATALOG,
  isActionMaterialSuggestion,
} from "@/lib/actions/preparation-contract";
import { ACTION_FIELD_ROLE_OPTIONS as FIELD_ROLE_OPTIONS } from "@/lib/actions/field-roles";
import type { ActionFieldRoleIntention } from "@/lib/actions/types";
import type { ActionFieldRoleCode } from "@/lib/actions/field-roles";
import type {
  ActionEquipmentAvailabilityKey,
  ActionEquipmentQuantityKey,
  ActionMaterialSuggestion,
  ActionRefreshmentsProvided,
} from "@/lib/actions/preparation-contract";
import { isOrganizerType } from "@/lib/actions/organizer-type";
import type { OrganizerType } from "@/lib/actions/organizer-type";
import { ACTION_INTERVENTION_MODES } from "@/lib/actions/intervention-mode";
import { parseCountryCode } from "@/lib/user-location-preference";

export const routeCalibrationContextSchema = z.custom<RouteCalibrationContext>(
  isRouteCalibrationContext,
  "Contexte historique de calibration invalide.",
);

const accessibilityStatusSchema = z.enum(ACTION_ACCESSIBILITY_STATUSES);
const materialSuggestionSchema = z.custom<ActionMaterialSuggestion>(
  isActionMaterialSuggestion,
  "Suggestion de matériel inconnue.",
);
const preparationChecklistItemSchema = z.object({
  key: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  checked: z.boolean(),
}).strict();
const preparationChecklistSchema = z.array(preparationChecklistItemSchema).max(12).superRefine((items, ctx) => {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [index, "key"],
        message: "Les identifiants de checklist doivent être uniques.",
      });
    }
    seen.add(item.key);
  });
});
const equipmentQuantityKeys = ACTION_EQUIPMENT_INVENTORY.filter((item) => item.kind === "quantity").map((item) => item.key) as ActionEquipmentQuantityKey[];
const equipmentAvailabilityKeys = ACTION_EQUIPMENT_INVENTORY.filter((item) => item.kind === "availability").map((item) => item.key) as ActionEquipmentAvailabilityKey[];
const equipmentInventorySchema = z.object({
  ...Object.fromEntries(equipmentQuantityKeys.map((key) => [key, z.number().int().min(0).max(10_000).optional()])),
  ...Object.fromEntries(equipmentAvailabilityKeys.map((key) => [key, z.boolean().optional()])),
}).strict();
const equipmentNeedsSchema = z.array(z.object({
  id: z.string().uuid(),
  catalogKey: z.enum(ACTION_EQUIPMENT_NEED_CATALOG.map((item) => item.key) as [typeof ACTION_EQUIPMENT_NEED_CATALOG[number]["key"], ...typeof ACTION_EQUIPMENT_NEED_CATALOG[number]["key"][]]).nullable(),
  label: z.string().trim().min(1).max(120),
  quantity: z.number().int().min(1).max(10000),
}).strict()).max(30).superRefine((items, ctx) => {
  const ids = new Set<string>();
  const keys = new Set<string>();
  const customLabels = new Set<string>();
  items.forEach((item, index) => {
    if (ids.has(item.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "id"], message: "Identifiant de besoin dupliqué." });
    ids.add(item.id);
    if (item.catalogKey && keys.has(item.catalogKey)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "catalogKey"], message: "Équipement du catalogue dupliqué." });
    if (item.catalogKey) keys.add(item.catalogKey);
    if (!item.catalogKey) {
      const label = item.label.trim().toLocaleLowerCase("fr-FR");
      if (customLabels.has(label)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "label"], message: "Équipement personnalisé dupliqué." });
      customLabels.add(label);
    }
  });
});
const refreshmentsProvidedSchema = z.object(
  Object.fromEntries(ACTION_REFRESHMENT_OPTIONS.map(({ key }) => [key, z.boolean().optional()])),
).strict() as z.ZodType<ActionRefreshmentsProvided>;
const fieldRoleCodeSchema = z.enum(
  FIELD_ROLE_OPTIONS.map(({ code }) => code) as [ActionFieldRoleCode, ...ActionFieldRoleCode[]],
);
const fieldRoleIntentionsSchema = z.array(z.object({
  userId: z.string().trim().min(1).max(120),
  roleCodes: z.array(fieldRoleCodeSchema).max(FIELD_ROLE_OPTIONS.length),
  status: z.literal("pending"),
}).strict()).max(20) as z.ZodType<ActionFieldRoleIntention[]>;
const externalOrganizerTypeSchema = z.custom<Exclude<OrganizerType, "spontaneous">>(
  (value) => isOrganizerType(value) && value !== "spontaneous",
  "Type de structure externe invalide.",
);
const organizationalRelationsSchema = z.object({
  primaryExpectedParticipants: z.number().int().min(0).max(10000).optional(),
  independentExpectedParticipants: z.number().int().min(0).max(10000).optional(),
  expectedTeamCount: z.number().int().min(0).max(10000).optional(),
  initiator: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("organizer") }).strict(),
    z.object({ kind: z.literal("external_structure"), organizerType: externalOrganizerTypeSchema, name: z.string().trim().min(1).max(120) }).strict(),
  ]).optional(),
  partners: z.array(z.object({ organizerType: externalOrganizerTypeSchema, name: z.string().trim().min(1).max(120), role: z.enum(["material", "logistics", "funding", "participants", "other"]) }).strict()).max(10).optional(),
  participantOrigins: z.array(z.object({ category: z.string().trim().min(1).max(80) }).strict()).max(12).optional(),
}).strict();

export const declaredActivitySummaryFieldsSchema = z.object({
  declaredTotalDistanceMeters: z.number().finite().min(0).max(1_000_000).nullable().optional(),
  declaredStepCount: z.number().finite().int().min(0).max(10_000_000).nullable().optional(),
  declaredActivitySummarySource: z.enum([
    "user_declared",
    "coros_declared",
    "strava_declared",
    "unknown",
  ]).optional(),
}).strict();

export const preparationDataSchema = z
  .object({
    organizerReferenceStatus: z.enum(["referenced", "declared_unreferenced"]).optional(),
    organizationalRelations: organizationalRelationsSchema.optional(),
    interventionMode: z.object({
      version: z.literal("intervention-mode-v1"),
      mode: z.enum(ACTION_INTERVENTION_MODES),
    }).strict().optional(),
    actionTitle: z.string().max(200).optional(),
    actionCountryCode: z.string().transform((value) => parseCountryCode(value)).pipe(z.string()).optional(),
    shortDescription: z.string().max(1000).optional(),
    communeZoneLabel: z.string().max(200).optional(),
    pointDeRendezVous: z.string().max(200).optional(),
    zoneCiblePrevue: z.string().max(200).optional(),
    actionDate: z.string().date().optional(),
    meetingTime: z.string().max(20).optional(),
    departureTime: z.string().max(20).optional(),
    durationMinutesDeclared: z.boolean().optional(),
    ...declaredActivitySummaryFieldsSchema.shape,
    estimatedDurationMinutes: z.number().int().min(0).max(24 * 60).optional(),
    routeTargetDistanceKm: z.number().min(0).max(100).optional(),
    routeTargetDistanceSource: z.enum(["derived", "manual"]).optional(),
    routeTargetDistancePolicyVersion: z.string().min(1).max(64).optional(),
    midRouteCoordinates: locationCoordinatesSchema.optional(),
    arrivalCoordinates: locationCoordinatesSchema.optional(),
    routeObservedDistanceKm: z.number().finite().min(0).max(1000).optional(),
    gpxImport: gpxImportMetadataSchema.optional(),
    plannedRouteDescription: z.string().trim().max(2000).optional(),
    observedRouteDescription: z.string().trim().max(2000).optional(),
    plannedRouteGpx: gpxImportMetadataSchema.optional(),
    routeReferenceImageMediaId: z.string().uuid().nullable().optional(),
    routeNetworkDistanceKm: z.number().min(0).max(1000).optional(),
    routeGeometryMode: z.enum(["network", "fallback"]).optional(),
    routeGeometryProvider: z.enum(["osrm", "fossgis-osrm", "none"]).optional(),
    plannedObjective: z
      .enum(["repérage", "nettoyage", "collecte_mégots", "action_mixte", "sensibilisation", "autre"])
      .optional(),
    placeType: z.string().max(120).optional(),
    estimatedDifficulty: z.enum(["facile", "moderee", "soutenue"]).optional(),
    accessibility: z.string().max(1000).optional(),
    accessibilityStatus: accessibilityStatusSchema.optional(),
    accessibilityObservedMeasures: z.array(z.object({
      key: z.string().trim().min(1).max(128),
      definitionHash: z.string().regex(/^[a-f0-9]{64}$/i),
      label: z.string().trim().min(1).max(120),
      evidenceKind: z.enum(["organizer_observation", "participant_feedback"]),
      observedAt: z.string().date(),
    }).strict()).max(20).optional(),
    accessibilityConditionsSource: z.string().trim().min(1).max(160).optional(),
    accessibilityConditionsVerifiedAt: z.string().date().optional(),
    accessibilityPausePlan: z.string().trim().min(1).max(500).optional(),
    accessibilityEarlyDeparturePlan: z.string().trim().min(1).max(500).optional(),
    accessibilityAlternativeMissions: z.array(z.string().trim().min(1).max(120)).max(8).optional(),
    safetyInstructions: z.string().max(2000).optional(),
    recommendedMaterials: z.string().max(2000).optional(),
    materialsProvided: z.string().max(2000).optional(),
    suggestedMaterials: z.array(materialSuggestionSchema).max(ACTION_MATERIAL_SUGGESTIONS.length).optional(),
    equipmentInventory: equipmentInventorySchema.optional(),
    equipmentNeeds: equipmentNeedsSchema.optional(),
    refreshmentsProvided: refreshmentsProvidedSchema.optional(),
    participantMessage: z.string().max(2000).optional(),
    ...preparationFormalitiesSchemaFields,
    logisticsNotes: z.string().max(2000).optional(),
    preparationChecklist: preparationChecklistSchema.optional(),
    checklistBeforeDeparture: z.string().max(2000).optional(),
    volunteersExpected: z.number().int().min(0).max(500).optional(),
    volunteerParticipation: volunteerParticipationSchema,
    actionContextSelection: z.enum(["citizen", "company", "school"]).nullable().optional(),
    schoolContextConfirmed: z.boolean().optional(),
    groupJoinEnabled: z.boolean().optional(),
    fieldRoleIntentions: fieldRoleIntentionsSchema.optional(),
    expectedWasteCategories: z.array(wasteCategorySlugSchema).max(20).optional(),
    midRouteLocationLabel: z.string().max(200).optional(),
    routeTopology: z.enum(["loop", "point_to_point"]).optional(),
    plogging: z.boolean().optional(),
    routeCalibrationContext: routeCalibrationContextSchema.optional(),
    operationalRoute: z.custom<OperationalRoute>(
      isOperationalRoute,
      "Parcours opérationnel invalide.",
    ).optional(),
    actualRoute: z.custom(isLegacyActualRoute, "Ancien parcours invalide.").optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.routeTargetDistanceSource === "derived" &&
      !value.routeTargetDistancePolicyVersion
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["routeTargetDistancePolicyVersion"],
        message: "Une cible dérivée doit porter la version de sa policy.",
      });
    }
    if (
      value.routeTargetDistanceSource === "manual" &&
      value.routeTargetDistancePolicyVersion !== undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["routeTargetDistancePolicyVersion"],
        message: "Une cible manuelle ne doit pas porter de version de policy.",
      });
    }
  })
  .transform(({ actualRoute, operationalRoute, ...rest }) => {
    delete rest.administrativeRequirements;
    delete rest.formalitiesWorkflow;
    delete rest.accessibilityObservedMeasures;
    return {
      ...rest,
      ...(operationalRoute
        ? { operationalRoute }
        : actualRoute
          ? { operationalRoute: normalizeOperationalRoute(actualRoute)! }
          : {}),
    };
  });
