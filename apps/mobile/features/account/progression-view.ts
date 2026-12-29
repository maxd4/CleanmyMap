import type { MobileAccountPayload } from "./mobile-account-service";
function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}
function ratio(value: unknown, max: number): number | null {
  const n = finite(value);
  return n !== null && n <= max ? n : null;
}
export function progressionView(account: MobileAccountPayload) {
  const stats = account.progression ?? {};
  const validated = finite(stats.validatedActions),
    known = finite(stats.wasteKnownActions);
  return {
    validated,
    verified: finite(stats.verifiedContributions),
    diversity: finite(stats.diversityTypes),
    collective: finite(stats.collectiveEvents),
    validationRatio: ratio(stats.validationRatio, 1),
    coverage: ratio(stats.wasteCoverageRate, 100),
    known,
    total: finite(stats.totalActions),
    // The canonical projection sums available masses, not necessarily weighed masses or personal individual impact.
    mass: known !== null && known > 0 ? finite(stats.totalKg) : null,
    measured: finite(stats.measuredKg),
    estimated: finite(stats.estimatedKg),
    measuredActions: finite(stats.measuredWasteActions),
    estimatedActions: finite(stats.estimatedWasteActions),
    unclassifiedActions: finite(stats.unclassifiedWasteActions),
  };
}
export function recentMissionMonths(
  missions: MobileAccountPayload["missions"],
) {
  const groups = new Map<
    string,
    {
      month: string;
      distanceM: number;
      known: number;
      count: number;
    }
  >();
  const completedDated = missions
    .filter(
      (mission) =>
        mission.status === "completed" &&
        mission.started_at &&
        Number.isFinite(Date.parse(mission.started_at)),
    )
    .slice(0, 30);
  for (const mission of completedDated) {
    if (!mission.started_at) continue;
    const date = new Date(mission.started_at);
    if (!Number.isFinite(date.getTime())) continue;
    const month = date.toISOString().slice(0, 7);
    const group = groups.get(month) ?? {
      month,
      distanceM: 0,
      known: 0,
      count: 0,
    };
    group.count++;
    const distance = finite(mission.distance_m);
    if (distance !== null) {
      group.distanceM += distance;
      group.known++;
    }
    groups.set(month, group);
  }
  return [...groups.values()]
    .sort((a, b) => b.month.localeCompare(a.month))
    .slice(0, 6)
    .reverse();
}
