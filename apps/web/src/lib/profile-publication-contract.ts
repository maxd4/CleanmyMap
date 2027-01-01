import { z } from "zod";

export const profilePublicationSettingsSchema = z.object({
  pageEnabled: z.boolean(),
  bio: z.string().max(500).nullable(),
  shareGamification: z.boolean(),
  shareActivity: z.boolean(),
  shareAffiliations: z.boolean(),
  shareTerritory: z.boolean(),
}).strict();

export type ProfilePublicationSettings = z.infer<typeof profilePublicationSettingsSchema>;

export const DEFAULT_PROFILE_PUBLICATION_SETTINGS: ProfilePublicationSettings = {
  pageEnabled: false,
  bio: null,
  shareGamification: false,
  shareActivity: false,
  shareAffiliations: false,
  shareTerritory: false,
};
