import "server-only";

import { getUserOptionalConsentEligibility } from "@/lib/minor-consent-server";
import { isOptionalConsentTreatmentAllowed } from "@/lib/minor-consent";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { loadGamificationCatalog } from "@/lib/gamification/progression/gamification-catalog-loader";
import { listCurrentLeaderboardBadges } from "@/lib/gamification/progression/leaderboard-badges";
import { loadUserProgressionStats } from "@/lib/gamification/progression/progression-user-stats";
import type { VerifiedContributionFamily } from "@/lib/gamification/progression/progression-rules";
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
  share_gamification: z.boolean(),
  gamification_level: z.number().int().positive().nullable(),
  gamification_xp_validated: z.number().nonnegative().nullable(),
  share_activity: z.boolean(),
  activity_confirmed_actions: z.number().int().nonnegative().nullable(),
  activity_actions: z.array(z.object({
    date: z.string().min(1).max(10),
    type: z.string().min(1).max(80),
  }).strict()).max(10),
  activity_actions_has_more: z.boolean(),
  territory_label: z.literal("Paris").nullable(),
}).strict();

type PublicContributionFamily = Exclude<VerifiedContributionFamily, "moderation">;

const publicContributionFamilies = new Set<PublicContributionFamily>([
  "participation", "organisation", "clean_zones", "learning", "cartography",
]);

function isPublicContributionFamily(family: VerifiedContributionFamily): family is PublicContributionFamily {
  return family !== "moderation" && publicContributionFamilies.has(family);
}

type PublicMemberProfile = {
  profileId: string;
  displayName: string;
  handle: string;
  previousHandle: string | null;
  avatarUrl: string | null;
  bio: string | null;
  gamification: { level: number | null; xpValidated: number | null; badges: Array<{ id: string; title: string; kind: "grade" | "one-shot" }> } | null;
  activity: {
    confirmedActions: number;
    actions: Array<{ date: string; type: string }>;
    page: number;
    hasMore: boolean;
    contributions: Array<Exclude<VerifiedContributionFamily, "moderation">>;
  } | null;
  territory: string | null;
};

class PublicMemberProfileUnavailableError extends Error {
  constructor() {
    super("public_member_profile_unavailable");
    this.name = "PublicMemberProfileUnavailableError";
  }
}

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

export async function loadPublicMemberProfile(handle: string, actionsPage = 0): Promise<PublicMemberProfile | null> {
  const normalizedHandle = handle.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(normalizedHandle)
    || normalizedHandle.length < 3
    || normalizedHandle.length > 30) return null;

  const rpcResponse = await getSupabaseAdminClient()
    .rpc("read_public_member_profile_v2", {
      p_handle: normalizedHandle,
      p_actions_page: Number.isInteger(actionsPage) ? Math.min(Math.max(actionsPage, 0), 100) : 0,
    });
  const response = z.object({
    data: z.unknown(),
    error: z.object({ message: z.string() }).nullable(),
  }).safeParse(rpcResponse);
  if (!response.success || response.data.error) throw new PublicMemberProfileUnavailableError();
  const rawProfileRow = asSingleRow(response.data.data);
  if (rawProfileRow === null) return null;
  const parsed = publicMemberProfileRowSchema.safeParse(rawProfileRow);
  if (!parsed.success) throw new PublicMemberProfileUnavailableError();

  let eligibility: Awaited<ReturnType<typeof getUserOptionalConsentEligibility>>;
  try {
    eligibility = await getUserOptionalConsentEligibility(parsed.data.profile_id);
  } catch {
    throw new PublicMemberProfileUnavailableError();
  }
  if (eligibility.status !== "verified" || !isOptionalConsentTreatmentAllowed(eligibility)) {
    return null;
  }

  const supabase = getSupabaseAdminClient();
  const [catalog, stats] = await Promise.all([
    parsed.data.share_gamification ? loadGamificationCatalog(supabase, parsed.data.profile_id) : Promise.resolve(null),
    parsed.data.share_activity ? loadUserProgressionStats(supabase, parsed.data.profile_id) : Promise.resolve(null),
  ]).catch(() => { throw new PublicMemberProfileUnavailableError(); });
  const badges = catalog ? listCurrentLeaderboardBadges(catalog) : [];
  const verifiedFamilies = new Set<PublicContributionFamily>(
    (stats?.verifiedContributionFamilies ?? []).filter((family): family is PublicContributionFamily =>
      isPublicContributionFamily(family) && family !== "participation" && family !== "organisation",
    ),
  );
  if ((parsed.data.activity_confirmed_actions ?? 0) > 0) verifiedFamilies.add("participation");
  const families = [...publicContributionFamilies].filter((family) => verifiedFamilies.has(family));

  return {
    profileId: parsed.data.profile_id,
    displayName: parsed.data.display_name?.trim() || parsed.data.handle,
    handle: parsed.data.handle,
    previousHandle: parsed.data.previous_handle,
    avatarUrl: safeAvatarUrl(parsed.data.avatar_url),
    bio: parsed.data.bio,
    gamification: parsed.data.share_gamification
      ? {
          level: parsed.data.gamification_level,
          xpValidated: parsed.data.gamification_xp_validated,
          badges,
        }
      : null,
    activity: parsed.data.share_activity && parsed.data.activity_confirmed_actions !== null
      ? {
          confirmedActions: parsed.data.activity_confirmed_actions,
          actions: parsed.data.activity_actions.map((action) => ({
            date: action.date,
            type: action.type.slice(0, 80),
          })),
          page: Number.isInteger(actionsPage) ? Math.min(Math.max(actionsPage, 0), 100) : 0,
          hasMore: parsed.data.activity_actions_has_more,
          contributions: families,
        }
      : null,
    territory: parsed.data.territory_label,
  };
}
