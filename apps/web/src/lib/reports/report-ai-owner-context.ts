import { getSupabaseServerClient } from "@/lib/supabase/server";

export type ReportAiOwnerContext = {
  publicName: { value: string | null; status: "PUBLIC" | "UNAVAILABLE"; provenance: string | null };
  progressionLevel: { value: number | null; status: "AVAILABLE" | "UNAVAILABLE"; provenance: string | null };
  generatedAt: { value: string; status: "SERVER_GENERATED"; provenance: "server_clock" };
};

function safeText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= 120 &&
    !/\S+@\S+\.\S+/.test(normalized) &&
    !/^(?:user_[\w-]+|[0-9a-f]{8}-[0-9a-f-]{27,})$/i.test(normalized)
    ? normalized
    : null;
}

export function projectReportAiOwnerContext(params: {
  profile: { display_name?: unknown; display_name_mode?: unknown; handle?: unknown } | null;
  progression: { current_level?: unknown } | null;
  generatedAt: string;
}): ReportAiOwnerContext {
  const mode = params.profile?.display_name_mode;
  const publicName = mode === "pseudo"
    ? safeText(params.profile?.handle)
    : mode === "full_name"
      ? safeText(params.profile?.display_name)
      : null;
  const level = params.progression?.current_level;
  const progressionLevel = typeof level === "number" && Number.isInteger(level) && level >= 1
    ? level
    : typeof level === "string" && /^\d+$/.test(level) && Number(level) >= 1
      ? Number(level)
      : null;
  return {
    publicName: {
      value: publicName,
      status: publicName ? "PUBLIC" : "UNAVAILABLE",
      provenance: publicName ? "profiles.public_name_mode" : null,
    },
    progressionLevel: {
      value: progressionLevel,
      status: progressionLevel === null ? "UNAVAILABLE" : "AVAILABLE",
      provenance: progressionLevel === null ? null : "progression_profiles.current_level",
    },
    generatedAt: { value: params.generatedAt, status: "SERVER_GENERATED", provenance: "server_clock" },
  };
}

/** Reads only the authenticated account's explicit public profile and progression row. */
export async function loadReportAiOwnerContext(userId: string, generatedAt: string): Promise<ReportAiOwnerContext> {
  let profile: { display_name?: unknown; display_name_mode?: unknown; handle?: unknown } | null = null;
  let progression: { current_level?: unknown } | null = null;
  try {
    const supabase = getSupabaseServerClient(true);
    const [profileResult, progressionResult] = await Promise.all([
      supabase.from("profiles").select("display_name, display_name_mode, handle").eq("id", userId).maybeSingle(),
      supabase.from("progression_profiles").select("current_level").eq("user_id", userId).maybeSingle(),
    ]);
    profile = profileResult.error ? null : profileResult.data;
    progression = progressionResult.error ? null : progressionResult.data;
  } catch {
    // Sharing fields fail closed; the already server-generated report date remains available.
  }
  return projectReportAiOwnerContext({
    profile,
    progression,
    generatedAt,
  });
}
