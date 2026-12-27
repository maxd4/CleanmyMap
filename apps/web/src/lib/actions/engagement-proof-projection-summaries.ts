import { availableField, unavailableField } from "./engagement-proof-projection.helpers";
import type {
  EngagementProofAttestedMission,
  EngagementProofDistinctSections,
  EngagementProofOrganizationSummary,
  EngagementProofParticipationItem,
  EngagementProofPeriodItem,
  EngagementProofVerifiedHours,
} from "./engagement-proof-projection.types";

export const OVERALL_VERIFIED_HOURS_UNAVAILABLE: EngagementProofVerifiedHours = {
  status: "unavailable",
  totalHours: null,
  reason: "individual_attendance_duration_not_measured",
};

export function buildPeriodSummaries(
  participations: readonly EngagementProofParticipationItem[],
  kind: "year" | "month",
): EngagementProofPeriodItem[] {
  const groups = new Map<
    string,
    {
      startDate: string;
      endDate: string;
      confirmedParticipationsCount: number;
      attestedMissionsCount: number;
      organizationKeys: Set<string>;
    }
  >();

  for (const item of participations) {
    const datePrefix = item.actionDate.slice(0, 10);
    const periodKey = kind === "year" ? datePrefix.slice(0, 4) : datePrefix.slice(0, 7);
    if (!periodKey) continue;
    const current = groups.get(periodKey) ?? {
      startDate: datePrefix,
      endDate: datePrefix,
      confirmedParticipationsCount: 0,
      attestedMissionsCount: 0,
      organizationKeys: new Set<string>(),
    };
    if (datePrefix < current.startDate) current.startDate = datePrefix;
    if (datePrefix > current.endDate) current.endDate = datePrefix;
    current.confirmedParticipationsCount += 1;
    current.attestedMissionsCount += item.attestedMissions.length;
    if (item.organization.value) {
      current.organizationKeys.add(item.organization.value.organizationKey);
    }
    groups.set(periodKey, current);
  }

  return [...groups.entries()]
    .sort(([leftKey], [rightKey]) => rightKey.localeCompare(leftKey))
    .map(([periodKey, summary]) => ({
      periodKey,
      periodKind: kind,
      startDate: summary.startDate,
      endDate: summary.endDate,
      confirmedParticipationsCount: summary.confirmedParticipationsCount,
      attestedMissionsCount: summary.attestedMissionsCount,
      distinctOrganizationsCount: summary.organizationKeys.size,
      verifiedHours: OVERALL_VERIFIED_HOURS_UNAVAILABLE,
    }));
}

export function buildOrganizationSummaries(
  participations: readonly EngagementProofParticipationItem[],
): EngagementProofOrganizationSummary[] {
  const byKey = new Map<
    string,
    {
      organizationKey: string;
      name: string;
      organizerType: EngagementProofOrganizationSummary["organizerType"];
      organizerTypeLabel: string;
      confirmedParticipationsCount: number;
      attestedMissionsCount: number;
      firstActionDate: string;
      lastActionDate: string;
      actionIds: string[];
    }
  >();

  for (const item of participations) {
    const org = item.organization.value;
    if (!org) continue;
    const datePrefix = item.actionDate.slice(0, 10);
    const current = byKey.get(org.organizationKey);
    if (!current) {
      byKey.set(org.organizationKey, {
        organizationKey: org.organizationKey,
        name: org.name,
        organizerType: org.organizerType,
        organizerTypeLabel: org.organizerTypeLabel,
        confirmedParticipationsCount: 1,
        attestedMissionsCount: item.attestedMissions.length,
        firstActionDate: datePrefix,
        lastActionDate: datePrefix,
        actionIds: [item.actionId],
      });
      continue;
    }
    current.confirmedParticipationsCount += 1;
    current.attestedMissionsCount += item.attestedMissions.length;
    if (datePrefix < current.firstActionDate) current.firstActionDate = datePrefix;
    if (datePrefix > current.lastActionDate) current.lastActionDate = datePrefix;
    current.actionIds.push(item.actionId);
  }

  return [...byKey.values()].sort((left, right) =>
    `${right.lastActionDate}:${left.name}`.localeCompare(`${left.lastActionDate}:${right.name}`),
  );
}

export function buildDistinctSections(
  participations: readonly EngagementProofParticipationItem[],
  allMissions: readonly EngagementProofAttestedMission[],
): EngagementProofDistinctSections {
  const dates = participations.map((item) => item.actionDate.slice(0, 10)).sort();
  const firstActionDate = dates[0] ?? null;
  const lastActionDate = dates[dates.length - 1] ?? null;

  const declaredItems = participations
    .map((item) => item.personalDeclaration.value)
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const actionsWithMissionsCount = participations.filter(
    (item) => item.attestedMissions.length > 0,
  ).length;

  const durationValues = participations
    .map((item) => item.collectiveResults.actionDurationMinutes.value)
    .filter((val): val is number => val !== null);
  const wasteValues = participations
    .map((item) => item.collectiveResults.collectiveWasteKg.value)
    .filter((val): val is number => val !== null);
  const buttsValues = participations
    .map((item) => item.collectiveResults.collectiveCigaretteButtsCount.value)
    .filter((val): val is number => val !== null);

  const actionsWithCollectiveDataCount = participations.filter(
    (item) =>
      item.collectiveResults.actionDurationMinutes.value !== null ||
      item.collectiveResults.collectiveWasteKg.value !== null ||
      item.collectiveResults.collectiveCigaretteButtsCount.value !== null,
  ).length;

  return {
    presenceConfirmed: availableField({
      confirmedActionCount: participations.length,
      firstActionDate,
      lastActionDate,
    }),
    attestedMissions: availableField({
      attestedMissionCount: allMissions.length,
      actionsWithAttestedMissionCount: actionsWithMissionsCount,
      items: [...allMissions],
    }),
    verifiedHours: OVERALL_VERIFIED_HOURS_UNAVAILABLE,
    personalDeclarations:
      declaredItems.length > 0
        ? availableField({
            declaredActionCount: declaredItems.length,
            items: declaredItems,
            disclaimer:
              "Mesures ou déclarations individuelles enregistrées sur la fiche participant ; elles restent distinctes d’une attestation officielle de mission ou de compétences.",
          })
        : unavailableField("no_individual_declarations_recorded"),
    collectiveResults:
      actionsWithCollectiveDataCount > 0
        ? availableField({
            actionsWithCollectiveDataCount,
            collectiveActionDurationMinutesTotal:
              durationValues.length > 0
                ? availableField(durationValues.reduce((sum, val) => sum + val, 0))
                : unavailableField("no_collective_action_durations_recorded"),
            collectiveWasteKgTotal:
              wasteValues.length > 0
                ? availableField(
                    Math.round(wasteValues.reduce((sum, val) => sum + val, 0) * 1000) / 1000,
                  )
                : unavailableField("no_collective_waste_kg_recorded"),
            collectiveCigaretteButtsTotal:
              buttsValues.length > 0
                ? availableField(buttsValues.reduce((sum, val) => sum + val, 0))
                : unavailableField("no_collective_cigarette_butts_recorded"),
            disclaimer:
              "Résultats collectifs de l’action à laquelle la présence est confirmée ; ces totaux ne constituent ni un temps de présence individuel ni une collecte individuelle.",
          })
        : unavailableField("no_collective_results_recorded"),
  };
}
