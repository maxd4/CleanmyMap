import { COLLECTION_MATERIALS } from "@/lib/waste/collection-declaration";
import { z } from "zod";
import { normalizeVolunteerParticipation } from "@/lib/actions/volunteer-participation";
import { isWasteCategorySlug } from "@/lib/waste";
import {
  isAlignedToWasteMassResolution,
  ACTION_MEASUREMENT_MAX_KG,
  ACTION_WASTE_MASS_RESOLUTION_KG,
  ACTION_WASTE_MEASUREMENT_METHODS,
} from "@/lib/waste/measurement";
import { ACTION_WASTE_CHARACTERIZATION_SLUGS } from "@/lib/waste/characterization";
import {
  calculateCigaretteButtsLotsTotalCount,
  CIGARETTE_BUTTS_LOT_SOURCES,
  getCigaretteButtsLotsTotalLimitMessage,
  MAX_CIGARETTE_BUTTS_COUNT,
  MAX_CIGARETTE_BUTTS_LOTS,
} from "@/lib/waste/cigarette-butts";

const wasteMassSchema = z
  .number()
  .min(0)
  .max(ACTION_MEASUREMENT_MAX_KG)
  .refine(
    (value) => isAlignedToWasteMassResolution(value, ACTION_WASTE_MASS_RESOLUTION_KG),
    "La masse doit respecter une résolution de 0,1 kg.",
  );

const collectionRoutingSchema = z.object({
  status: z.enum(["unknown", "not_planned", "planned", "declared", "verified"]),
  destination: z.enum(["unknown", "other", "provider"]),
  destinationName: z.string().max(200).nullable(),
  treatment: z.enum(["unknown", "material", "energy", "other"]),
  verificationReference: z.string().max(200).nullable(),
}).strict();

export const collectionDeclarationSchema = z.object({
  version: z.literal(1),
  mode: z.enum(["simple", "detailed"]),
  simpleKg: z.object({ recyclablesKg: wasteMassSchema.nullable(), glassKg: wasteMassSchema.nullable(),
    householdWasteKg: wasteMassSchema.nullable() }).strict(),
  detailedKg: z.record(z.string(), wasteMassSchema.nullable()).superRefine((value, ctx) => {
    const allowed = new Set<string>(COLLECTION_MATERIALS.map(([slug]) => slug));
    for (const key of Object.keys(value)) if (!allowed.has(key)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "Matière inconnue." });
    }
  }),
  remainderKg: wasteMassSchema.nullable(),
  specialKg: wasteMassSchema.nullable(),
  wasteRouting: collectionRoutingSchema,
  buttsRouting: collectionRoutingSchema,
}).strict();

const wasteBreakdownSchema = z.object({
  collectionDeclaration: collectionDeclarationSchema.optional(),
  recyclablesKg: wasteMassSchema.nullable().optional(),
  glassKg: wasteMassSchema.nullable().optional(),
  householdWasteKg: wasteMassSchema.nullable().optional(),
  otherWasteKg: wasteMassSchema.nullable().optional(),
  characterizationKg: z.record(z.string(), wasteMassSchema.nullable()).superRefine((value, ctx) => {
    for (const key of Object.keys(value)) {
      if (!(ACTION_WASTE_CHARACTERIZATION_SLUGS as readonly string[]).includes(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: "Catégorie de caractérisation inconnue ou non autorisée.",
        });
      }
    }
  }).optional(),
  unusualObjects: z.string().max(2000).nullable().optional(),
  specialHandlingWaste: z.string().max(2000).nullable().optional(),
  // Bounded read compatibility for existing metadata markers.
  megotsKg: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).optional(),
  megotsCondition: z.enum(["propre", "humide", "mouille"]).optional(),
  plastiqueKg: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).optional(),
  verreKg: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).optional(),
  metalKg: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).optional(),
  mixteKg: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).optional(),
  triQuality: z.enum(["faible", "moyenne", "elevee"]).optional(),
});

const wasteMeasurementMethodSchema = z
  .enum(ACTION_WASTE_MEASUREMENT_METHODS)
  .nullable()
  .optional();

function createCigaretteButtsLotsSchema(
  totalCountLimit: number = MAX_CIGARETTE_BUTTS_COUNT,
) {
  return z
    .array(
      z.object({
        id: z.string().trim().min(1).max(120),
        source: z.enum(CIGARETTE_BUTTS_LOT_SOURCES),
        value: z.number().finite().min(0),
        condition: z.enum(["propre", "humide", "mouille"]),
      }).superRefine((lot, ctx) => {
        if (lot.source === "count" && !Number.isInteger(lot.value)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["value"],
            message: "Un lot saisi en nombre doit être un entier.",
          });
        }
        if (lot.source === "count" && lot.value > MAX_CIGARETTE_BUTTS_COUNT) {
          ctx.addIssue({
            code: z.ZodIssueCode.too_big,
            origin: "number",
            path: ["value"],
            maximum: MAX_CIGARETTE_BUTTS_COUNT,
            inclusive: true,
            message: "Le nombre de mégots dépasse la limite autorisée.",
          });
        }
        if (lot.source !== "count" && lot.value > ACTION_MEASUREMENT_MAX_KG) {
          ctx.addIssue({
            code: z.ZodIssueCode.too_big,
            origin: "number",
            path: ["value"],
            maximum: ACTION_MEASUREMENT_MAX_KG,
            inclusive: true,
            message: "La mesure du lot dépasse la limite autorisée.",
          });
        }
      }),
    )
    .max(MAX_CIGARETTE_BUTTS_LOTS)
    .superRefine((lots, ctx) => {
      const ids = new Set<string>();
      lots.forEach((lot, index) => {
        if (ids.has(lot.id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, "id"],
            message: "Chaque lot doit avoir un identifiant distinct.",
          });
        }
        ids.add(lot.id);
      });
      const totalCount = calculateCigaretteButtsLotsTotalCount(lots, { totalCountLimit });
      const totalMessage = getCigaretteButtsLotsTotalLimitMessage(totalCount, totalCountLimit);
      if (totalMessage) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [],
          message: totalMessage,
        });
      }
    });
}

const cigaretteButtsLotsSchema = createCigaretteButtsLotsSchema();
/** Individual lot writes use the same scientific/public bound as action lots. */
export const individualCigaretteButtsLotsSchema = createCigaretteButtsLotsSchema();

const cigaretteButtsMeasurementsSchema = z
  .object({
    // Server assigns provenance and formula versions.
    cigaretteButtsCount: z.number().int().min(0).max(MAX_CIGARETTE_BUTTS_COUNT).nullable().optional(),
    cigaretteButtsMassKg: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).nullable().optional(),
    cigaretteButtsVolumeLiters: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).nullable().optional(),
    cigaretteButtsCondition: z
      .enum(["propre", "humide", "mouille"])
      .nullable()
      .optional(),
    // Hint of the field manually observed in the form. The server computes
    // the final provenance and conversion from this bounded value.
    cigaretteButtsInputSource: z
      .enum(["count", "mass", "mass_kg", "volume_l", "unknown"])
      .nullable()
      .optional(),
    cigaretteButtsLots: cigaretteButtsLotsSchema
      .nullable()
      .optional(),
  })
  .nullable()
  .optional();

export const commonActionCigaretteButtSchemaFields = {
  cigaretteButtsMassKg: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).nullable().optional(),
  cigaretteButtsVolumeLiters: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).nullable().optional(),
  cigaretteButtsCondition: z.enum(["propre", "humide", "mouille"]).nullable().optional(),
  cigaretteButtsKg: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG).nullable().optional(),
  cigaretteButts: z.number().int().min(0).max(MAX_CIGARETTE_BUTTS_COUNT).nullable().optional(),
  cigaretteButtsLots: cigaretteButtsLotsSchema.nullable().optional(),
};

const volunteerParticipationInputSchema = z
  .object({
    childrenCount: z.number().int().min(0).max(500).nullable().optional(),
    adultCount: z.number().int().min(0).max(500).nullable().optional(),
    retiredCount: z.number().int().min(0).max(500).nullable().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.childrenCount !== null &&
      value.childrenCount !== undefined &&
      value.adultCount !== null &&
      value.adultCount !== undefined &&
      value.retiredCount !== null &&
      value.retiredCount !== undefined &&
      value.childrenCount + value.adultCount + value.retiredCount > 500
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Le total des catégories de bénévoles ne peut pas dépasser 500.",
      });
    }
  });

export const volunteerParticipationSchema = volunteerParticipationInputSchema
  .nullable()
  .transform((value) =>
    value === null ? value : normalizeVolunteerParticipation(value),
  )
  .optional();

export const visionEstimateSchema = z.object({
  modelVersion: z.string().min(1).max(80),
  source: z.enum(["heuristic", "hybrid", "vision"]),
  provisional: z.boolean(),
  bagsCount: z.object({
    value: z.number().int().min(0).max(1000),
    confidence: z.number().min(0).max(1),
    interval: z.tuple([z.number(), z.number()]).nullable().optional(),
  }).strict(),
  fillLevel: z.object({
    value: z.number().min(0).max(100),
    confidence: z.number().min(0).max(1),
    interval: z.tuple([z.number(), z.number()]).nullable().optional(),
  }).strict(),
  density: z.object({
    value: z.enum(["sec", "humide_dense", "mouille"]),
    confidence: z.number().min(0).max(1),
    interval: z.tuple([z.number(), z.number()]).nullable().optional(),
  }).strict(),
  wasteKg: z.object({
    value: z.number().min(0).max(ACTION_MEASUREMENT_MAX_KG),
    confidence: z.number().min(0).max(1),
    interval: z.tuple([z.number(), z.number()]).nullable().optional(),
  }).strict(),
}).strict();

const commonActionMeasurementSchemaFields = {
  wasteKg: wasteMassSchema.nullable().optional(),
  cigaretteButtsMeasurements: cigaretteButtsMeasurementsSchema,
  ...commonActionCigaretteButtSchemaFields,
};

/**
 * Shared measurement fields for the legacy and contract action payloads.
 * Keeping this object in the canonical measurement owner lets the client
 * reuse the exact same bounds before opening the confirmation dialog.
 */
export const actionMeasurementSchemaFields = {
  ...commonActionMeasurementSchemaFields,
  cigaretteButtsCount: z.number().int().min(0).max(MAX_CIGARETTE_BUTTS_COUNT).nullable().optional(),
  wasteBreakdown: wasteBreakdownSchema.optional(),
  wasteMeasurementMethod: wasteMeasurementMethodSchema,
};

export const wasteCategorySlugSchema = z
  .string()
  .refine(isWasteCategorySlug, "Catégorie de déchet inconnue.");
