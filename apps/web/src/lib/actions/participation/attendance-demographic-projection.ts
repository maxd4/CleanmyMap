import type { SupabaseClient } from "@supabase/supabase-js";

export type AttendanceAccountDemographicCategory = "child" | "adult" | "retired";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectAccountPreferenceUserIds(value: unknown, userIds: Set<string>): void {
  if (Array.isArray(value)) {
    value.forEach((item) => collectAccountPreferenceUserIds(item, userIds));
    return;
  }
  if (!isRecord(value)) return;

  if (value.demographic_category_source === "account_preference" && typeof value.clerk_user_id === "string" && value.clerk_user_id) {
    userIds.add(value.clerk_user_id);
  }
  Object.values(value).forEach((item) => collectAccountPreferenceUserIds(item, userIds));
}

function projectCurrentAccountPreferences(value: unknown, categoriesByUser: Map<string, AttendanceAccountDemographicCategory>): unknown {
  if (Array.isArray(value)) return value.map((item) => projectCurrentAccountPreferences(item, categoriesByUser));
  if (!isRecord(value)) return value;

  const projected = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, projectCurrentAccountPreferences(item, categoriesByUser)]));
  if (value.demographic_category_source !== "account_preference") return projected;

  const userId = typeof value.clerk_user_id === "string" ? value.clerk_user_id : "";
  const currentCategory = categoriesByUser.get(userId) ?? null;
  return {
    ...projected,
    demographic_category: currentCategory,
    demographic_category_source: currentCategory ? "account_preference" : null,
  };
}

/** Projects personal categories only when this action's consent and the current private preference both still exist. */
export async function projectAttendanceAccountDemographics<T>(
  supabase: SupabaseClient,
  actionId: string,
  value: T,
): Promise<T> {
  const userIds = new Set<string>();
  collectAccountPreferenceUserIds(value, userIds);
  if (!userIds.size) return value;

  const consentResult = await supabase.from("action_attendance_demographic_share_consents")
    .select("user_id")
    .eq("action_id", actionId)
    .in("user_id", [...userIds])
    .not("consented_at", "is", null)
    .is("revoked_at", null);
  if (consentResult.error) throw new Error("Could not resolve contextual demographic share consent.");

  const consentedUserIds = [...new Set((consentResult.data ?? []).map(({ user_id }) => user_id))];
  if (!consentedUserIds.length) return projectCurrentAccountPreferences(value, new Map()) as T;

  const preferenceResult = await supabase.from("private_profile_demographic_preferences")
    .select("user_id,demographic_category")
    .in("user_id", consentedUserIds);
  if (preferenceResult.error) throw new Error("Could not resolve current private demographic preferences.");

  const categoriesByUser = new Map<string, AttendanceAccountDemographicCategory>();
  for (const preference of preferenceResult.data ?? []) {
    const category = preference.demographic_category;
    if (category === "child" || category === "adult" || category === "retired") {
      categoriesByUser.set(preference.user_id, category);
    }
  }
  return projectCurrentAccountPreferences(value, categoriesByUser) as T;
}
