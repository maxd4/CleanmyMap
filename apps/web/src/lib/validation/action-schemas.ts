import { validateCollectionDeclaration } from "@/lib/waste/collection-declaration";
import { z } from "zod";
import {
  normalizeCreatePayload,
  type ActionContractCreatePayload,
} from "@/lib/actions/data-contract";
import type { CreateActionPayload } from "@/lib/actions/types";
import { getCollectorsCountValidationMessage, getVolunteerForecastValidationMessage } from "@/lib/actions/volunteer-participation";
import { getTimeContractValidationIssues, isValidClockTime } from "@/lib/actions/time-contract";
import { isActionDateInFuture, resolveActionTemporalInstants } from "@/lib/actions/temporal";
import { isValidIanaTimeZone } from "@/lib/time/civil-date";
import {
  actionInputGeometrySourceSchema,
  addGpxImportIssue,
  addRouteTopologyIssue,
  commonActionRouteSchemaFields,
  contractGeometrySchema,
  manualDrawingSchema,
  routePlannerProofSchema,
} from "./action-geometry";
import {
  actionMeasurementSchemaFields,
  visionEstimateSchema,
  volunteerParticipationSchema,
} from "./action-measurements";
import { compareWasteCharacterizationToTotal } from "@/lib/waste";
import { hasUnsupportedCigaretteButtsVisionEstimate } from "@/lib/actions/metadata";
import { commonActionIdentitySchemaFields, userMetadataSchema } from "./action-identity";
import { photoAssetSchema } from "./action-media";
import {
  preparationDataSchema,
  routeCalibrationContextSchema,
} from "./action-preparation";

const actionPhaseSchema = z.enum([
  "pre_action",
  "post_action_draft",
  "post_action_complete",
]);
const actionContextSchema = z.enum(["citizen", "company", "school"]);
const collectiveEnvironmentalLinkSchema = z.object({ reportId: z.string().uuid(), publishAggregate: z.boolean() }).strict();
const organizationLinkSchema = z.object({
  organizationId: z.string().uuid(),
  siteId: z.string().uuid().nullable(),
}).strict();

type ButtsConditionInput = {
  count: unknown;
  mass: unknown;
  volume: unknown;
  source: unknown;
  condition: unknown;
  nestedConditionProvided: boolean;
};

type UnknownRecord = Record<string, unknown>;

function readUnknownRecord(value: unknown): UnknownRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as UnknownRecord;
}

function resolveFirstPresentValue(values: unknown[]): unknown {
  for (const value of values) {
    if (value !== null && value !== undefined) return value;
  }
  return undefined;
}

function hasCigaretteButtsLots(measurements: UnknownRecord, metadata: UnknownRecord, root: UnknownRecord): boolean {
  const lots = resolveFirstPresentValue([
    measurements.cigaretteButtsLots,
    metadata.cigaretteButtsLots,
    root.cigaretteButtsLots,
  ]);
  return Array.isArray(lots) && lots.length > 0;
}

function readButtsConditionInput(value: unknown): ButtsConditionInput | null {
  const root = readUnknownRecord(value);
  if (!root) return null;
  const metadata = readUnknownRecord(root.metadata) ?? root;
  const measurements = readUnknownRecord(metadata.cigaretteButtsMeasurements) ?? {};
  if (hasCigaretteButtsLots(measurements, metadata, root)) return null;

  return {
    count: resolveFirstPresentValue([
      measurements.cigaretteButtsCount,
      metadata.cigaretteButtsCount,
      root.cigaretteButtsCount,
      root.cigaretteButts,
    ]),
    mass: resolveFirstPresentValue([
      measurements.cigaretteButtsMassKg,
      metadata.cigaretteButtsMassKg,
      root.cigaretteButtsMassKg,
      root.cigaretteButtsKg,
    ]),
    volume: resolveFirstPresentValue([
      measurements.cigaretteButtsVolumeLiters,
      metadata.cigaretteButtsVolumeLiters,
      root.cigaretteButtsVolumeLiters,
    ]),
    source: measurements.cigaretteButtsInputSource,
    condition: resolveFirstPresentValue([
      measurements.cigaretteButtsCondition,
      metadata.cigaretteButtsCondition,
      root.cigaretteButtsCondition,
    ]),
    nestedConditionProvided: measurements.cigaretteButtsCondition !== undefined,
  };
}

function summarizeButtsMeasurements(input: ButtsConditionInput) {
  const values = [input.count, input.mass, input.volume];
  let enteredCount = 0;
  let hasPositiveValue = false;
  for (const value of values) {
    if (value !== null && value !== undefined) enteredCount += 1;
    if (typeof value === "number" && value > 0) hasPositiveValue = true;
  }
  return { enteredCount, hasPositiveValue };
}

function isConvertibleButtsSource(source: unknown): boolean {
  switch (source) {
    case "count":
    case "mass":
    case "mass_kg":
    case "volume_l":
      return true;
    default:
      return false;
  }
}

function requiresButtsCondition(
  input: ButtsConditionInput,
  requireLegacyCountCondition = false,
): boolean {
  const measurements = summarizeButtsMeasurements(input);
  if (!measurements.hasPositiveValue || input.source === "count") return false;
  const hasConvertibleSource = isConvertibleButtsSource(input.source) ||
    (measurements.enteredCount === 1 && (
      input.mass !== null && input.mass !== undefined ||
      input.volume !== null && input.volume !== undefined ||
      requireLegacyCountCondition
    ));
  return hasConvertibleSource && input.condition == null;
}

function addButtsConditionIssue(
  value: unknown,
  ctx: z.RefinementCtx,
  requireLegacyCountCondition = false,
) {
  const input = readButtsConditionInput(value);
  if (!input || !requiresButtsCondition(input, requireLegacyCountCondition)) return;

  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: input.nestedConditionProvided
      ? ["cigaretteButtsMeasurements", "cigaretteButtsCondition"]
      : ["cigaretteButtsCondition"],
    message: "Choisissez l’état des mégots pour calculer leurs équivalents.",
  });
}

function addCollectorProvenanceIssues(
  input: {
    collectorsCount?: number | null;
    volunteersCount?: number;
    collectorsCountProvenance?: string;
  },
  ctx: z.RefinementCtx,
  pathPrefix: Array<string | number> = [],
  requireHistoricalAcceptanceMatch = true,
) {
  const countMessage = getCollectorsCountValidationMessage({
    collectorsCount: input.collectorsCount,
    volunteersCount: input.volunteersCount,
  });
  if (countMessage) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...pathPrefix, "collectorsCount"], message: countMessage });
  }
  if (input.collectorsCountProvenance === "user_unknown" && input.collectorsCount != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [...pathPrefix, "collectorsCountProvenance"],
      message: "Une valeur inconnue ne peut pas être associée à un nombre de ramasseurs.",
    });
  }
  if (
    input.collectorsCountProvenance === "participant_total_default" &&
    input.collectorsCount !== input.volunteersCount
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [...pathPrefix, "collectorsCountProvenance"],
      message: "La valeur préremplie doit correspondre au total déclaré.",
    });
  }
  if (requireHistoricalAcceptanceMatch &&
    input.collectorsCountProvenance === "historical_default_accepted" &&
    input.collectorsCount !== input.volunteersCount
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [...pathPrefix, "collectorsCountProvenance"],
      message: "L’acceptation du total historique doit être explicite et porter sur ce total.",
    });
  }
}

function addFinalParticipantTotalIssue(
  input: { actionPhase?: string; volunteersCount?: number },
  ctx: z.RefinementCtx,
  path: Array<string | number> = ["volunteersCount"],
) {
  if (input.actionPhase === "pre_action") return;
  const total = input.volunteersCount;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 1 || total > 500) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path,
      message: "Renseignez un nombre total de participants entier compris entre 1 et 500.",
    });
  }
}

const eventTimeSchema = z
  .string()
  .trim()
  .refine(isValidClockTime, "L’heure doit respecter le format HH:MM.")
  .nullable()
  .optional();

const actionTimezoneSchema = z
  .string()
  .trim()
  .max(100)
  .refine(isValidIanaTimeZone, "Le fuseau doit être un identifiant IANA valide.")
  .nullable()
  .optional();

function addTemporalContractIssue(
  value: {
    durationMinutes?: number | null;
    eventStartTime?: string | null;
    eventEndTime?: string | null;
    preparationData?: {
      meetingTime?: string;
      departureTime?: string;
    } | null;
  },
  ctx: z.RefinementCtx,
  preparationPath: readonly (string | number)[] = ["preparationData"],
) {
  const issues = getTimeContractValidationIssues({
    actionDurationMinutes: value.durationMinutes,
    startTime: value.eventStartTime,
    endTime: value.eventEndTime,
    meetingTime: value.preparationData?.meetingTime,
    departureTime: value.preparationData?.departureTime,
  });
  for (const issue of issues) {
    const path = issue.field === "meetingTime" || issue.field === "departureTime"
      ? [...preparationPath, issue.field]
      : [issue.field];
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path,
      message: issue.message,
    });
  }
}

function addCompletedActionFutureDateIssue(
  value: { actionDate?: string; actionTimezone?: string | null; actionPhase?: string; submissionMode?: string },
  ctx: z.RefinementCtx,
  path: (string | number)[] = ["actionDate"],
) {
  if (
    (value.actionPhase === "post_action_complete" || value.submissionMode === "complete") &&
    isActionDateInFuture(value.actionDate, new Date(), value.actionTimezone ?? undefined)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path,
      message: "Une déclaration finale doit concerner une date déjà passée ou aujourd’hui.",
    });
  }
}

function addActionTemporalIssue(
  value: {
    actionDate: string;
    actionTimezone?: string | null;
    eventStartTime?: string | null;
    eventEndTime?: string | null;
  },
  ctx: z.RefinementCtx,
  path: (string | number)[],
) {
  try {
    resolveActionTemporalInstants(value);
  } catch (error) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path,
      message: error instanceof Error ? error.message : "Les horaires locaux sont invalides pour ce fuseau.",
    });
  }
}

function addPreActionVolunteerForecastIssue(
  value: {
    actionPhase?: string;
    submissionMode?: string;
    preparationData?: {
      volunteersExpected?: number;
      volunteerParticipation?: {
        childrenCount?: number | null;
        adultCount?: number | null;
        retiredCount?: number | null;
      } | null;
    } | null;
  },
  ctx: z.RefinementCtx,
) {
  if (
    value.actionPhase !== "pre_action" ||
    value.submissionMode !== "quick" ||
    value.preparationData === undefined ||
    value.preparationData === null
  ) {
    return;
  }

  const message = getVolunteerForecastValidationMessage({
    volunteersExpected: value.preparationData.volunteersExpected,
    volunteerParticipation: value.preparationData.volunteerParticipation,
  });
  if (message) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["preparationData", "volunteersExpected"],
      message,
    });
  }
}

function addWasteCharacterizationCoherenceIssue(
  value: {
    wasteKg?: number | null;
    wasteBreakdown?: import("@/lib/actions/types").ActionWasteBreakdown | null;
  },
  ctx: z.RefinementCtx,
  path: (string | number)[] = ["wasteBreakdown", "characterizationKg"],
) {
  const collectionMessage = validateCollectionDeclaration(value.wasteBreakdown?.collectionDeclaration, value.wasteBreakdown, value.wasteKg);
  if (collectionMessage) ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: collectionMessage });
  const comparison = compareWasteCharacterizationToTotal(
    value.wasteKg,
    value.wasteBreakdown?.characterizationKg,
  );
  if (comparison.status === "warning") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path,
      message: "La somme des masses caractérisées ne peut pas dépasser la masse totale collectée.",
    });
  }
}

const createActionLegacyBaseSchema = z.object({
  personalAiDeclarationId: z.string().uuid().optional(),
  collectiveEnvironmentalLink: collectiveEnvironmentalLinkSchema.optional(),
  organizationLink: organizationLinkSchema.optional(),
  ...commonActionIdentitySchemaFields,
  recordType: z.enum(["action", "clean_place", "spot"]).optional(),
  placeType: z.string().max(80).optional(),
  actionDate: z.string().date(),
  actionTimezone: actionTimezoneSchema,
  eventStartTime: eventTimeSchema,
  eventEndTime: eventTimeSchema,
  locationLabel: z.string().min(2).max(200),
  departmentCode: z.string().trim().max(20).nullable().optional(),
  departmentName: z.string().trim().max(120).nullable().optional(),
  ...commonActionRouteSchemaFields,
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  actionPhase: actionPhaseSchema.optional(),
  actionContext: actionContextSchema.nullable().optional(),
  schoolContextConfirmed: z.boolean().optional(),
  accessMode: z.enum(["public", "invite_link", "internal"]).optional(),
  preparationData: preparationDataSchema.nullable().optional(),
  routeCalibrationContext: routeCalibrationContextSchema.nullable().optional(),
  ...actionMeasurementSchemaFields,
  volunteerParticipation: volunteerParticipationSchema,
  volunteersCount: z.number().int().min(0).max(500).default(1),
  collectorsCount: z.number().int().min(0).max(500).nullable().optional(),
  collectorsCountProvenance: z.enum(["participant_total_default", "user_confirmed", "user_unknown", "historical_default_accepted"]).optional(),
  durationMinutes: z.number().int().min(0).max(24 * 60).default(0),
  notes: z.string().max(1000).refine(
    (value) => !hasUnsupportedCigaretteButtsVisionEstimate(value),
    "Les estimations visuelles ou IA ne peuvent pas porter sur les mégots.",
  ).optional(),
  manualDrawing: manualDrawingSchema.optional(),
  geometrySource: actionInputGeometrySourceSchema.nullable().optional(),
  submissionMode: z.enum(["quick", "complete"]).optional(),
  photos: z.array(photoAssetSchema).max(3).optional(),
  visionEstimate: visionEstimateSchema.nullable().optional(),
  userMetadata: userMetadataSchema.optional(),
}).strict();

const createActionLegacySchema = createActionLegacyBaseSchema
  .extend({ plannerSnapshotProof: routePlannerProofSchema })
  .superRefine((value, ctx) => {
    addFinalParticipantTotalIssue(value, ctx);
    addCompletedActionFutureDateIssue(value, ctx);
    addActionTemporalIssue(value, ctx, ["actionDate"]);
    addTemporalContractIssue(value, ctx);
    addRouteTopologyIssue(value, ctx);
    addGpxImportIssue(value, ctx);
    addPreActionVolunteerForecastIssue(value, ctx);
    addWasteCharacterizationCoherenceIssue(value, ctx);
    addCollectorProvenanceIssues(value, ctx);
  });

const createActionContractSchema = z.object({
  personalAiDeclarationId: z.string().uuid().optional(),
  collectiveEnvironmentalLink: collectiveEnvironmentalLinkSchema.optional(),
  organizationLink: organizationLinkSchema.optional(),
  type: z.enum(["action", "clean_place", "spot"]),
  source: z.string().min(1).max(80),
  cleanmymapCollaborationDeclared: z.boolean().optional(),
  location: z.object({
    label: z.string().min(2).max(200),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    departmentCode: z.string().trim().max(20).nullable().optional(),
    departmentName: z.string().trim().max(120).nullable().optional(),
    regionCountryCode: z.literal("FR").nullable().optional(),
    regionCode: z.string().trim().max(3).nullable().optional(),
    regionName: z.string().trim().max(120).nullable().optional(),
  }).strict(),
  ...commonActionRouteSchemaFields,
  geometry: contractGeometrySchema.optional(),
  dates: z.object({
    observedAt: z.string().date(),
    actionTimezone: actionTimezoneSchema,
    eventStartTime: eventTimeSchema,
    eventEndTime: eventTimeSchema,
  }).strict(),
  metadata: z.object({
    ...commonActionIdentitySchemaFields,
    // Older contract clients still include these duplicate display fields;
    // canonical persistence uses `location` and `dates` above.
    locationLabel: z.string().min(2).max(200).optional(),
    actionDate: z.string().date().optional(),
    placeType: z.string().max(80).optional(),
    ...actionMeasurementSchemaFields,
    volunteerParticipation: volunteerParticipationSchema,
    volunteersCount: z.number().int().min(0).max(500).optional(),
    collectorsCount: z.number().int().min(0).max(500).nullable().optional(),
    collectionAttributionVersion: z.enum(["collectors-v1"]).nullable().optional(),
    collectorsCountProvenance: z.enum(["participant_total_default", "user_confirmed", "user_unknown", "historical_default_accepted"]).optional(),
    durationMinutes: z.number().int().min(0).max(24 * 60).optional(),
    notes: z.string().max(1000).refine(
      (value) => !hasUnsupportedCigaretteButtsVisionEstimate(value),
      "Les estimations visuelles ou IA ne peuvent pas porter sur les mégots.",
    ).optional(),
    routeStyle: z.enum(["direct", "souple"]).optional(),
    routeTopology: z.enum(["loop", "point_to_point"]).optional(),
    routeAdjustmentMessage: z.string().max(500).optional(),
    departureLocationLabel: z.string().min(2).max(200).optional(),
    arrivalLocationLabel: z.string().min(2).max(200).optional(),
    submissionMode: z.enum(["quick", "complete"]).optional(),
    actionPhase: actionPhaseSchema.optional(),
    actionContext: actionContextSchema.nullable().optional(),
    schoolContextConfirmed: z.boolean().optional(),
    accessMode: z.enum(["public", "invite_link", "internal"]).optional(),
    preparationData: preparationDataSchema.nullable().optional(),
    plannerSnapshotProof: routePlannerProofSchema,
    photos: z.array(photoAssetSchema).max(3).optional(),
    visionEstimate: visionEstimateSchema.nullable().optional(),
  }).strict(),
}).strict().superRefine((value, ctx) => {
  addFinalParticipantTotalIssue({
    actionPhase: value.metadata.actionPhase,
    volunteersCount: value.metadata.volunteersCount,
  }, ctx, ["metadata", "volunteersCount"]);
  addCompletedActionFutureDateIssue({
    actionDate: value.dates.observedAt,
    actionTimezone: value.dates.actionTimezone,
    actionPhase: value.metadata.actionPhase,
    submissionMode: value.metadata.submissionMode,
  }, ctx, ["dates", "observedAt"]);
  addActionTemporalIssue({
    actionDate: value.dates.observedAt,
    actionTimezone: value.dates.actionTimezone,
    eventStartTime: value.dates.eventStartTime,
    eventEndTime: value.dates.eventEndTime,
  }, ctx, ["dates", "actionTimezone"]);
  addTemporalContractIssue({
    durationMinutes: value.metadata.durationMinutes,
    eventStartTime: value.dates.eventStartTime,
    eventEndTime: value.dates.eventEndTime,
    preparationData: value.metadata.preparationData,
  }, ctx, ["metadata", "preparationData"]);
  addRouteTopologyIssue({
    routeTopology: value.routeTopology ?? value.metadata.routeTopology,
    arrivalLocationLabel: value.arrivalLocationLabel ?? value.metadata.arrivalLocationLabel,
    recordType: value.type,
  }, ctx);
  addGpxImportIssue({
    geometrySource: value.geometry?.geometrySource,
    manualDrawing: value.geometry,
    preparationData: value.metadata.preparationData,
    routeTopology: value.routeTopology ?? value.metadata.routeTopology,
    arrivalLocationLabel: value.arrivalLocationLabel ?? value.metadata.arrivalLocationLabel,
    recordType: value.type,
  }, ctx);
  addPreActionVolunteerForecastIssue({
    actionPhase: value.metadata.actionPhase,
    submissionMode: value.metadata.submissionMode,
    preparationData: value.metadata.preparationData,
  }, ctx);
  addWasteCharacterizationCoherenceIssue(
    {
      wasteKg: value.metadata.wasteKg,
      wasteBreakdown: value.metadata.wasteBreakdown,
    },
    ctx,
    ["metadata", "wasteBreakdown", "characterizationKg"],
  );
  addCollectorProvenanceIssues(value.metadata, ctx, ["metadata"]);
});

export const createActionSchema = z
  .union([createActionLegacySchema, createActionContractSchema])
  .superRefine(addButtsConditionIssue)
  .transform(
    (value): CreateActionPayload => ({
      ...normalizeCreatePayload(value as CreateActionPayload | ActionContractCreatePayload),
      ...("personalAiDeclarationId" in value && value.personalAiDeclarationId ? { personalAiDeclarationId: value.personalAiDeclarationId } : {}),
    ...("collectiveEnvironmentalLink" in value && value.collectiveEnvironmentalLink ? { collectiveEnvironmentalLink: value.collectiveEnvironmentalLink } : {}),
      ...("organizationLink" in value && value.organizationLink ? { organizationLink: value.organizationLink } : {}),
    }),
  );

export const updateActionSchema = createActionLegacyBaseSchema
  .partial()
  .extend({
    geometrySource: actionInputGeometrySourceSchema
      .or(z.literal("gps_tracking"))
      .nullable()
      .optional(),
    organizerId: z.string().trim().min(1).max(120).nullable().optional(),
    organizerName: z.string().trim().min(1).max(120).optional(),
    actionPhase: actionPhaseSchema.optional(),
    // Create-only defaults must not appear on partial updates: omission means
    // "leave the stored value unchanged", not a new participant or duration.
    volunteersCount: z.number().int().min(0).max(500).optional(),
    collectorsCount: z.number().int().min(0).max(500).nullable().optional(),
    durationMinutes: z.number().int().min(0).max(24 * 60).optional(),
    accessMode: z.enum(["public", "invite_link", "internal"]).optional(),
    preparationData: preparationDataSchema.nullable().optional(),
    reason: z.string().trim().max(500).optional(),
    expectedRevision: z.string().trim().min(1).max(80).optional(),
  })
  .superRefine((value, ctx) => {
    addButtsConditionIssue(value, ctx, true);
    addCompletedActionFutureDateIssue(value, ctx);
    addTemporalContractIssue(value, ctx);
    addPreActionVolunteerForecastIssue(value, ctx);
    addCollectorProvenanceIssues(value, ctx, [], false);
  });
