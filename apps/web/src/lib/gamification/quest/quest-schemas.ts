import { z } from "zod";

const questItemCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/i, "Identifiant de slot invalide");

const questHintLevelSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);

const questHintScopeSchema = z.enum([
  "location",
  "final_item",
  "final_global",
]);

export const questUnlockHintSchema = z
  .object({
    scope: questHintScopeSchema,
    itemCode: questItemCodeSchema.optional(),
    level: questHintLevelSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.scope === "final_global" && value.itemCode !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["itemCode"],
        message: "itemCode ne doit pas être fourni pour final_global",
      });
    }
    if (value.scope !== "final_global" && value.itemCode === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["itemCode"],
        message: "itemCode est requis pour cet indice",
      });
    }
  });

export const questDiscoverySchema = z
  .object({
    itemCode: questItemCodeSchema,
    proof: z.string().trim().min(1).max(256),
  })
  .strict();

export const questGeoCheckSchema = z
  .object({
    itemCode: questItemCodeSchema,
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    zoom: z.number().finite().min(0).max(30),
    maxZoom: z.number().finite().min(0).max(30),
  })
  .strict();

export const questIntroSeenSchema = z.object({}).strict();
export const questClaimLevelKeysSchema = z.object({}).strict();

export const questFinalSolutionSchema = z
  .object({ proof: z.string().trim().min(1).max(256) })
  .strict();

export const questPhaseTwoSlugSchema = z
  .string()
  .trim()
  .min(4)
  .max(128)
  .regex(/^[a-z0-9][a-z0-9_-]*$/i, "Segment d'URL invalide");

export type QuestUnlockHintInput = z.infer<typeof questUnlockHintSchema>;
export type QuestDiscoveryInput = z.infer<typeof questDiscoverySchema>;
