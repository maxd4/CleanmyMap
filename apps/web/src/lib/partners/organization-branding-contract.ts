import { z } from "zod";

const httpsUrl = z.string().trim().min(1).max(2048).url().refine((value) => {
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}, "HTTPS required");

export const organizationBrandingMetadataSchema = z.object({
  websiteHttps: httpsUrl.nullable(),
  publicContact: z.object({
    label: z.string().trim().min(1).max(80).optional(),
    email: z.string().trim().email().max(254).optional(),
    phone: z.string().trim().min(5).max(32).optional(),
  }).strict(),
  publicContactConsent: z.boolean(),
  socialLinks: z.object({
    instagram: httpsUrl.optional(),
    facebook: httpsUrl.optional(),
    linkedin: httpsUrl.optional(),
    mastodon: httpsUrl.optional(),
    youtube: httpsUrl.optional(),
  }).strict(),
  requestId: z.string().uuid(),
}).strict().superRefine((value, context) => {
  if (!value.publicContactConsent && Object.keys(value.publicContact).length > 0) {
    context.addIssue({ code: "custom", path: ["publicContactConsent"], message: "Explicit public contact consent is required." });
  }
});

export const organizationBrandingReviewSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("validate"), brandingId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("revoke"), brandingId: z.string().uuid(), reason: z.string().trim().min(3).max(500) }).strict(),
]);

export const organizationBrandingVersionSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  partnerEntryId: z.string().min(1),
  version: z.number().int().positive(),
  logoStoragePath: z.string().nullable(),
  logoMime: z.enum(["image/jpeg", "image/png", "image/webp"]).nullable(),
  websiteHttps: z.string().nullable(),
  publicContact: z.object({ label: z.string().optional(), email: z.string().optional(), phone: z.string().optional() }).strict(),
  publicContactConsent: z.boolean(),
  socialLinks: z.record(z.string(), z.string()),
  status: z.enum(["draft", "active", "revoked"]),
  createdByClerkId: z.string().min(1),
  createdAt: z.string().datetime(),
  validatedByClerkId: z.string().nullable(),
  validatedAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
}).strict();
export type OrganizationBrandingVersion = z.infer<typeof organizationBrandingVersionSchema>;

export const verifiedOrganizationBrandingSchema = z.object({
  organizationId: z.string().uuid(),
  kind: z.literal("verified_organizer"),
  organizationName: z.string().trim().min(1).max(180),
  logoDataUrl: z.string().max(180_000).regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
  logoMime: z.enum(["image/jpeg", "image/png", "image/webp"]),
  version: z.number().int().positive(),
  websiteHttps: httpsUrl.nullable(),
  publicContact: organizationBrandingMetadataSchema.shape.publicContact,
  socialLinks: organizationBrandingMetadataSchema.shape.socialLinks,
}).strict();
export type VerifiedOrganizationBranding = z.infer<typeof verifiedOrganizationBrandingSchema>;

export type ActionBrandingProjection = {
  actionId: string;
  kind: "unattributed" | "referenced" | "verified_organizer";
  organizations: VerifiedOrganizationBranding[];
};
