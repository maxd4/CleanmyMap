import { getCurrentUserActiveRole } from "@/lib/authz";
import { loadAccountCompletionGateState } from "@/lib/auth/account-completion-gate";
import { fetchCachedReferralSummary } from "@/lib/gamification/referrals/referrals-cache";
import { loadUserLevelRankingSummary } from "@/lib/gamification/progression/progression-ranking-data";
import { loadPilotageOverview } from "@/lib/pilotage/overview";
import { getServerDisplayMode } from "@/lib/server-preferences";
import { toProfile } from "@/lib/profiles";
import { listCurrentUserMissions } from "@/lib/missions/mission-access";

type DashboardOverviewResult =
  | {
      status: "ok";
      overview: Awaited<ReturnType<typeof loadPilotageOverview>>;
    }
  | {
      status: "error";
      message: string;
    };

export async function loadDashboardOverviewResult(
  locale: "fr" | "en",
): Promise<DashboardOverviewResult> {
  try {
    const overview = await loadPilotageOverview({
      periodDays: 30,
      limit: 1800,
    });
    return { status: "ok", overview };
  } catch {
    return {
      status: "error",
      message:
        locale === "fr"
          ? "Les données de Mon espace sont momentanément indisponibles."
          : "Dashboard data is temporarily unavailable.",
    };
  }
}

export async function loadDashboardPageData({
  userId,
  clerkReachable,
}: {
  userId: string;
  clerkReachable: boolean;
}) {
  const accountCompletion = await loadAccountCompletionGateState({
    userId,
    clerkReachable,
  }).catch(() => null);

  const [role, displayMode] = await Promise.all([
    accountCompletion
      ? Promise.resolve(accountCompletion.role)
      : getCurrentUserActiveRole().catch(() => "benevole" as const),
    getServerDisplayMode(),
  ]);
  return {
    accountCompletion,
    displayMode,
    profile: accountCompletion?.currentProfile ?? toProfile(role),
  };
}

export async function loadDashboardEngagementData(userId: string) {
  const [userLevelRanking, referralSummary, ownedMissionResult] = await Promise.all([
    loadUserLevelRankingSummary(userId).catch(() => null),
    fetchCachedReferralSummary(userId).catch(() => null),
    listCurrentUserMissions().then((items) => ({ status: "available" as const, items }))
      .catch(() => ({ status: "unavailable" as const, items: [] })),
  ]);
  return { userLevelRanking, referralSummary, ownedMissions: ownedMissionResult };
}

/** Existing display components consume the available engagement projections. */
export type DashboardPageData = {
  userLevelRanking: Awaited<ReturnType<typeof loadUserLevelRankingSummary>>;
  referralSummary: Awaited<ReturnType<typeof fetchCachedReferralSummary>> | null;
  ownedMissions: Awaited<ReturnType<typeof loadDashboardEngagementData>>["ownedMissions"];
};
