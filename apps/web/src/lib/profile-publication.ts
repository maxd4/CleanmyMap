import "server-only";

import { getUserOptionalConsentEligibility } from "@/lib/minor-consent-server";
import { isOptionalConsentTreatmentAllowed } from "@/lib/minor-consent";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { z } from "zod";
import { DEFAULT_PROFILE_PUBLICATION_SETTINGS, type ProfilePublicationSettings } from "@/lib/profile-publication-contract";

const profilePublicationSettingsRowSchema = z.object({
  page_enabled: z.boolean(),
  bio: z.string().max(500).nullable(),
  share_gamification: z.boolean(),
  share_activity: z.boolean(),
  share_affiliations: z.boolean(),
  share_territory: z.boolean(),
}).strict();

const publicMemberProfileRowSchema = z.object({
  profile_id: z.string().min(1),
  display_name: z.string().nullable(),
  handle: z.string().min(1),
  previous_handle: z.string().nullable(),
  avatar_url: z.string().nullable(),
  bio: z.string().max(500).nullable(),
  gamification_level: z.number().int().positive().nullable(),
  gamification_xp_validated: z.number().nonnegative().nullable(),
  activity_confirmed_actions: z.number().int().nonnegative().nullable(),
  territory_label: z.literal("Paris").nullable(),
}).strict();

type PublicMemberProfile = {
  profileId: string;
  displayName: string;
  handle: string;
  previousHandle: string | null;
  avatarUrl: string | null;
  bio: string | null;
  gamification: { level: number; xpValidated: number } | null;
  activity: { confirmedActions: number } | null;
  territory: string | null;
};

function mapSettingsRow(value: unknown): ProfilePublicationSettings | null {
  const parsed = profilePublicationSettingsRowSchema.safeParse(value);
  if (!parsed.success) return null;
  return {
    pageEnabled: parsed.data.page_enabled,
    bio: parsed.data.bio,
    shareGamification: parsed.data.share_gamification,
    shareActivity: parsed.data.share_activity,
    shareAffiliations: parsed.data.share_affiliations,
    shareTerritory: parsed.data.share_territory,
  };
}

export async function getProfilePublicationSettings(
  userId: string,
): Promise<ProfilePublicationSettings> {
  const { data, error } = await getSupabaseAdminClient()
    .from("profile_publication_preferences")
    .select("page_enabled, bio, share_gamification, share_activity, share_affiliations, share_territory")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (data === null) return DEFAULT_PROFILE_PUBLICATION_SETTINGS;
  const settings = mapSettingsRow(data);
  if (!settings) throw new Error("profile_publication_settings_invalid");
  return settings;
}

export async function saveProfilePublicationSettings(
  userId: string,
  settings: ProfilePublicationSettings,
): Promise<ProfilePublicationSettings> {
  const bio = settings.bio?.trim() ? settings.bio : null;
  const { data, error } = await getSupabaseAdminClient()
    .from("profile_publication_preferences")
    .upsert({
      user_id: userId,
      page_enabled: settings.pageEnabled,
      bio,
      share_gamification: settings.shareGamification,
      share_activity: settings.shareActivity,
      share_affiliations: settings.shareAffiliations,
      share_territory: settings.shareTerritory,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" })
    .select("page_enabled, bio, share_gamification, share_activity, share_affiliations, share_territory")
    .single();
  if (error) throw error;
  const saved = mapSettingsRow(data);
  if (!saved) throw new Error("profile_publication_settings_invalid");
  return saved;
}

function asSingleRow(value: unknown): unknown | null {
  if (Array.isArray(value)) return value.length === 1 ? value[0] : null;
  return value;
}

function safeAvatarUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function loadPublicMemberProfile(handle: string): Promise<PublicMemberProfile | null> {
  const normalizedHandle = handle.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(normalizedHandle)
    || normalizedHandle.length < 3
    || normalizedHandle.length > 30) return null;

  const rpcResponse = await getSupabaseAdminClient()
    .rpc("read_public_member_profile", { p_handle: normalizedHandle });
  const response = z.object({
    data: z.unknown(),
    error: z.object({ message: z.string() }).nullable(),
  }).safeParse(rpcResponse);
  if (!response.success) throw new Error("public_member_profile_rpc_response_invalid");
  if (response.data.error) throw new Error(response.data.error.message);
  const parsed = publicMemberProfileRowSchema.safeParse(asSingleRow(response.data.data));
  if (!parsed.success) return null;

  const eligibility = await getUserOptionalConsentEligibility(parsed.data.profile_id);
  if (eligibility.status !== "verified" || !isOptionalConsentTreatmentAllowed(eligibility)) {
    return null;
  }

  return {
    profileId: parsed.data.profile_id,
    displayName: parsed.data.display_name?.trim() || parsed.data.handle,
    handle: parsed.data.handle,
    previousHandle: parsed.data.previous_handle,
    avatarUrl: safeAvatarUrl(parsed.data.avatar_url),
    bio: parsed.data.bio,
    gamification: parsed.data.gamification_level === null
      || parsed.data.gamification_xp_validated === null
      ? null
      : {
          level: parsed.data.gamification_level,
          xpValidated: parsed.data.gamification_xp_validated,
        },
    activity: parsed.data.activity_confirmed_actions === null
      ? null
      : { confirmedActions: parsed.data.activity_confirmed_actions },
    territory: parsed.data.territory_label,
  };
}
