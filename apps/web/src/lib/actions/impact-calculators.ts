import { buildActionCollectionBalance, type ActionCollectionBalance } from "./action-collection-balance";
import type {
  ActionCigaretteButtsMeasurements,
  CigaretteButtsRecalculationStatus,
} from "@/lib/waste/cigarette-butts";
import { isPersistedCigaretteButtsLotSnapshotForInputs } from "@/lib/waste/cigarette-butts-lot-snapshot";
import { resolveCigaretteButtsLotsMassProvenance } from "@/lib/waste/cigarette-butts";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import {
  BUTTS_PER_KG_REFERENCE,
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
  CIGARETTE_BUTTS_MASS_FACTORS_G_PER_BUTT,
  computeImpactTerrain2026StreetCleaningSavings,
  isCigaretteButtsMassConversionVersion,
  STREET_CLEANING_EUROS_PER_WASTE_KG,
  type ImpactTerrain2026StreetCleaningSavings,
  VOLUNTEER_ACTION_EUROS_PER_HOUR,
} from "@/lib/impact/impact-terrain-2026";

export {
  BUTTS_PER_KG_REFERENCE,
} from "@/lib/impact/impact-terrain-2026";

export type ActionImpactInput = {
  metadata: {
    actionPhase?: string | null;
    wasteKg?: number | null;
    cigaretteButts?: number | null;
    cigaretteButtsMeasurements?: ActionCigaretteButtsMeasurements | null;
    volunteersCount?: number | null;
    durationMinutes?: number | null;
    collectorsCount?: number | null;
    collectorsCountProvenance?: string | null;
    wasteBreakdown?: ActionWasteBreakdown | null;
  };
};

export type ActionWasteKgSource =
  | "declared"
  | "none";

export type ActionImpactKpis = {
  wasteKg: number;
  wasteKnown: boolean;
  wasteKgSource: ActionWasteKgSource;
  butts: number;
  buttsKnown: boolean;
  buttsCounted: number | null;
  buttsEstimated: number | null;
  buttsCompositionKnown: boolean;
  buttsMassKg: number | null;
  buttsMassProvenance: "measured" | "estimated" | "mixed" | "unknown" | null;
  buttsMassConversionVersions: string[];
  buttsRecalculationStatus: CigaretteButtsRecalculationStatus | null;
  volunteers: number;
  volunteersKnown: boolean;
  /** Historical proxy only. Never add this to collectionBalance.climate. */
  co2AvoidedKg: number;
  waterSavedLiters: number;
  streetCleaningSavings: ImpactTerrain2026StreetCleaningSavings;
  collectionBalance: ActionCollectionBalance | null;
  /** Legacy mass-only facade retained for report/export consumers. */
  euroSaved: number;
};

type ActionImpactRecalculationStatus =
  | CigaretteButtsRecalculationStatus
  | "mixed";

export type ActionImpactTotals = Omit<
  ActionImpactKpis,
  | "wasteKgSource"
  | "buttsCounted"
  | "buttsEstimated"
  | "buttsCompositionKnown"
  | "buttsRecalculationStatus"
  | "collectionBalance"
> & {
  wasteKnownActions: number;
  wasteActionCount: number;
  wasteCoverageRate: number;
  buttsKnownActions: number;
  buttsActionCount: number;
  buttsCoverageRate: number;
  buttsCounted: number;
  buttsEstimated: number;
  buttsCompositionKnownActions: number;
  buttsCompositionActionCount: number;
  buttsCountedShare: number | null;
  buttsEstimatedShare: number | null;
  buttsRecalculationStatus: ActionImpactRecalculationStatus | null;
  volunteersKnownActions: number;
  volunteersActionCount: number;
  volunteersCoverageRate: number;
};

export type ActionImpactMethodology = {
  version: string;
  scope: string;
  sources: typeof IMPACT_PROXY_CONFIG.sources;
  factors: typeof IMPACT_PROXY_CONFIG.factors;
  buttsPerKg: number;
  buttsMassConversionVersion: string;
  buttsMassFactorsGPerButt: Record<"propre" | "humide" | "mouille", number>;
  formulas: {
    wasteKg: string;
    butts: string;
    volunteers: string;
    co2e: string;
    water: string;
    euro: string;
    surface: string;
  };
};

/** Retourne la mesure de déchets déclarée, sans convertir les mégots en déchets. */
export function estimateActionWasteKg(
  contract: ActionImpactInput,
): number | null {
  const value = contract.metadata.wasteKg;
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function resolveActionWasteKgSource(
  contract: ActionImpactInput,
): ActionWasteKgSource {
  const wasteKg = estimateActionWasteKg(contract);
  if (wasteKg === null) {
    return "none";
  }
  if (wasteKg >= 0) {
    return "declared";
  }
  return "none";
}

function resolveButtsMassProvenance(
  measurements: ActionCigaretteButtsMeasurements | null | undefined,
  massKg: number | null,
): ActionImpactKpis["buttsMassProvenance"] {
  if (!measurements) return null;
  const lotResults = measurements?.cigaretteButtsLotResults;
  if (lotResults) {
    const lots = measurements.cigaretteButtsLots;
    const snapshotIsComplete = lots !== undefined &&
      isPersistedCigaretteButtsLotSnapshotForInputs(lots, {
        cigaretteButtsLotResults: lotResults,
        cigaretteButtsLotsSummary: measurements.cigaretteButtsLotsSummary,
      });
    if (!snapshotIsComplete || measurements.cigaretteButtsMassProvenance === "unknown") {
      return "unknown";
    }
    return resolveCigaretteButtsLotsMassProvenance(lotResults);
  }

  const declaredProvenance = measurements?.cigaretteButtsMassProvenance;
  if (massKg === null) return "unknown";
  if (declaredProvenance === "measured") return "measured";
  if (
    declaredProvenance === "estimated" ||
    declaredProvenance === "weight_converted" ||
    declaredProvenance === "volume_converted"
  ) {
    return isCigaretteButtsMassConversionVersion(
      measurements.cigaretteButtsConversionFormulaVersion,
    ) ? "estimated" : "unknown";
  }
  return "unknown";
}

export function computeActionImpactKpis(
  contract: ActionImpactInput,
): ActionImpactKpis {
  const measuredWasteKg = estimateActionWasteKg(contract);
  const wasteKnown = measuredWasteKg !== null;
  const wasteKg = measuredWasteKg ?? 0;
  const rawButts = contract.metadata.cigaretteButts;
  const buttsKnown =
    rawButts !== null &&
    rawButts !== undefined &&
    Number.isFinite(Number(rawButts)) &&
    Number(rawButts) >= 0;
  const butts = buttsKnown ? Number(rawButts) : 0;
  const cigaretteButtsMeasurements = contract.metadata.cigaretteButtsMeasurements;
  const lotSummary = cigaretteButtsMeasurements?.cigaretteButtsLotsSummary;
  const buttsMassKg = cigaretteButtsMeasurements?.cigaretteButtsMassKg ?? null;
  const buttsMassProvenance = resolveButtsMassProvenance(
    cigaretteButtsMeasurements,
    buttsMassKg,
  );
  const buttsMassConversionVersions = [
    ...new Set(
      cigaretteButtsMeasurements?.cigaretteButtsLotResults
        ?.map((result) => result.massConversionFormulaVersion)
        .filter((version): version is string => Boolean(version)) ??
        (cigaretteButtsMeasurements?.cigaretteButtsConversionFormulaVersion
          ? [cigaretteButtsMeasurements.cigaretteButtsConversionFormulaVersion]
          : []),
    ),
  ];
  const buttsRecalculationStatus =
    cigaretteButtsMeasurements?.cigaretteButtsRecalculationStatus ?? null;
  const volunteersKnown =
    contract.metadata.volunteersCount !== null &&
    contract.metadata.volunteersCount !== undefined &&
    Number.isFinite(Number(contract.metadata.volunteersCount)) &&
    Number(contract.metadata.volunteersCount) >= 0;
  const volunteers = volunteersKnown
    ? Math.max(0, Number(contract.metadata.volunteersCount))
    : 0;
  const streetCleaningSavings =
    computeImpactTerrain2026StreetCleaningSavings({
      wasteKg,
      durationMinutes: Number(contract.metadata.durationMinutes || 0),
    });

  return {
    wasteKg,
    wasteKnown,
    wasteKgSource: resolveActionWasteKgSource(contract),
    butts,
    buttsKnown,
    buttsCounted: lotSummary?.countedCount ?? null,
    buttsEstimated: lotSummary?.estimatedCount ?? null,
    buttsCompositionKnown: lotSummary !== undefined,
    buttsMassKg,
    buttsMassProvenance,
    buttsMassConversionVersions,
    buttsRecalculationStatus,
    volunteers,
    volunteersKnown,
    co2AvoidedKg: wasteKg * IMPACT_PROXY_CONFIG.factors.co2KgPerWasteKg,
    waterSavedLiters: Math.round(
      butts * IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt,
    ),
    streetCleaningSavings,
    collectionBalance: buildActionCollectionBalance({
      ...contract.metadata, cigaretteButts: buttsKnown ? butts : null,
    }),
    euroSaved: Math.round(streetCleaningSavings.massEstimateEuros),
  };
}

function accumulateActionImpactTotals(
  totals: ActionImpactTotals,
  impact: ActionImpactKpis,
): { wasteKnown: boolean; buttsKnown: boolean; volunteersKnown: boolean } {
  totals.wasteKg += impact.wasteKg;
  totals.butts += impact.butts;
  if (impact.buttsMassProvenance === "unknown" || totals.buttsMassProvenance === "unknown") {
    totals.buttsMassKg = null;
  } else if (impact.buttsMassKg !== null) {
    totals.buttsMassKg = (totals.buttsMassKg ?? 0) + impact.buttsMassKg;
  }
  if (impact.buttsMassProvenance !== null) {
    totals.buttsMassProvenance = mergeButtsMassProvenance(
      totals.buttsMassProvenance,
      impact.buttsMassProvenance,
    );
  }
  if (impact.buttsRecalculationStatus !== null) {
    const current = totals.buttsRecalculationStatus;
    totals.buttsRecalculationStatus = current === null
      ? impact.buttsRecalculationStatus
      : current === impact.buttsRecalculationStatus
        ? current
        : "mixed";
  }
  totals.buttsMassConversionVersions = [
    ...new Set([
      ...totals.buttsMassConversionVersions,
      ...impact.buttsMassConversionVersions,
    ]),
  ];
  if (impact.buttsCompositionKnown) {
    totals.buttsCounted += impact.buttsCounted ?? 0;
    totals.buttsEstimated += impact.buttsEstimated ?? 0;
    totals.buttsCompositionKnownActions += 1;
  }
  totals.volunteers += impact.volunteers;
  return {
    wasteKnown: impact.wasteKnown,
    buttsKnown: impact.buttsKnown,
    volunteersKnown: impact.volunteersKnown,
  };
}

function mergeButtsMassProvenance(
  current: ActionImpactTotals["buttsMassProvenance"],
  incoming: NonNullable<ActionImpactKpis["buttsMassProvenance"]>,
): ActionImpactTotals["buttsMassProvenance"] {
  if (current === null) return incoming;
  if (current === "unknown" || incoming === "unknown") return "unknown";
  return current === incoming ? current : "mixed";
}

function finalizeActionImpactTotals(
  totals: ActionImpactTotals,
  counts: { wasteKnown: number; wasteTotal: number; buttsKnown: number; buttsTotal: number; volunteersKnown: number; volunteersTotal: number },
  totalDurationMinutes: number,
): ActionImpactTotals {
  totals.co2AvoidedKg = totals.wasteKg * IMPACT_PROXY_CONFIG.factors.co2KgPerWasteKg;
  totals.waterSavedLiters = Math.round(totals.butts * IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt);
  totals.streetCleaningSavings = computeImpactTerrain2026StreetCleaningSavings({ wasteKg: totals.wasteKg, durationMinutes: totalDurationMinutes });
  totals.euroSaved = Math.round(totals.streetCleaningSavings.massEstimateEuros);
  totals.wasteKnownActions = counts.wasteKnown;
  totals.wasteActionCount = counts.wasteTotal;
  totals.wasteCoverageRate = counts.wasteTotal > 0 ? (counts.wasteKnown / counts.wasteTotal) * 100 : 0;
  totals.wasteKnown = counts.wasteKnown > 0;
  totals.buttsKnownActions = counts.buttsKnown;
  totals.buttsActionCount = counts.buttsTotal;
  totals.buttsCoverageRate = counts.buttsTotal > 0 ? (counts.buttsKnown / counts.buttsTotal) * 100 : 0;
  totals.buttsCompositionActionCount = counts.buttsTotal;
  const compositionTotal = totals.buttsCounted + totals.buttsEstimated;
  totals.buttsCountedShare = compositionTotal > 0
    ? totals.buttsCounted / compositionTotal
    : null;
  totals.buttsEstimatedShare = compositionTotal > 0
    ? totals.buttsEstimated / compositionTotal
    : null;
  totals.buttsKnown = counts.buttsKnown > 0;
  totals.volunteersKnownActions = counts.volunteersKnown;
  totals.volunteersActionCount = counts.volunteersTotal;
  totals.volunteersCoverageRate = counts.volunteersTotal > 0 ? (counts.volunteersKnown / counts.volunteersTotal) * 100 : 0;
  totals.volunteersKnown = counts.volunteersKnown > 0;
  return totals;
}

export function sumActionImpactKpis(
  contracts: Iterable<ActionImpactInput>,
): ActionImpactTotals {
  const totals: ActionImpactTotals = {
    wasteKg: 0,
    wasteKnown: false,
    wasteKnownActions: 0,
    wasteActionCount: 0,
    wasteCoverageRate: 0,
    buttsKnownActions: 0,
    buttsActionCount: 0,
    buttsCoverageRate: 0,
    buttsCounted: 0,
    buttsEstimated: 0,
    buttsCompositionKnownActions: 0,
    buttsCompositionActionCount: 0,
    buttsCountedShare: null,
    buttsEstimatedShare: null,
    buttsKnown: false,
    volunteersKnownActions: 0,
    volunteersActionCount: 0,
    volunteersCoverageRate: 0,
    butts: 0,
    buttsMassKg: null,
    buttsMassProvenance: null,
    buttsMassConversionVersions: [],
    buttsRecalculationStatus: null,
    volunteers: 0,
    volunteersKnown: false,
    co2AvoidedKg: 0,
    waterSavedLiters: 0,
    streetCleaningSavings: computeImpactTerrain2026StreetCleaningSavings({
      wasteKg: 0,
      durationMinutes: 0,
    }),
    euroSaved: 0,
  };
  let totalDurationMinutes = 0;
  const counts = { wasteKnown: 0, wasteTotal: 0, buttsKnown: 0, buttsTotal: 0, volunteersKnown: 0, volunteersTotal: 0 };

  for (const contract of contracts) {
    counts.wasteTotal += 1;
    const impact = computeActionImpactKpis(contract);
    const known = accumulateActionImpactTotals(totals, impact);
    counts.buttsTotal += 1;
    counts.volunteersTotal += 1;
    if (known.wasteKnown) counts.wasteKnown += 1;
    if (known.buttsKnown) counts.buttsKnown += 1;
    if (known.volunteersKnown) counts.volunteersKnown += 1;
    const durationMinutes = Number(contract.metadata.durationMinutes ?? 0);
    totalDurationMinutes += Number.isFinite(durationMinutes)
      ? Math.max(0, durationMinutes)
      : 0;
  }

  return finalizeActionImpactTotals(totals, counts, totalDurationMinutes);
}

/**
 * Descripteur public de la méthode affichée par /methodologie.
 * Les facteurs et la version viennent du même runtime que les KPI.
 */
export function buildActionImpactMethodology(): ActionImpactMethodology {
  const { factors, sources, version } = IMPACT_PROXY_CONFIG;

  return {
    version,
    scope: "Actions approuvees et filtrees par la surface concernee.",
    sources,
    factors,
    buttsPerKg: BUTTS_PER_KG_REFERENCE,
    buttsMassConversionVersion: CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
    buttsMassFactorsGPerButt:
      CIGARETTE_BUTTS_MASS_FACTORS_G_PER_BUTT[
        CIGARETTE_BUTTS_MASS_CONVERSION_VERSION
      ],
    formulas: {
      wasteKg: "wasteKg = valeur déclarée de déchets; null = métrique non renseignée; les mégots restent une composante distincte",
      butts: "butts = max(0, cigaretteButts)",
      volunteers: "volunteers = somme des volunteersCount connus; une valeur inconnue est exclue du total et suivie par la couverture de mesure",
      co2e: `co2e_kg = wasteKg * ${factors.co2KgPerWasteKg}`,
      water: `eau_L = butts * ${factors.waterLitersPerCigaretteButt}`,
      euro: `economie_dechets = totalWasteKg * ${STREET_CLEANING_EUROS_PER_WASTE_KG}; heures_action = somme(durationMinutes) / 60; economie_temps = heures_action * ${VOLUNTEER_ACTION_EUROS_PER_HOUR}; economie_min = min(economie_dechets, economie_temps); economie_max = max(economie_dechets, economie_temps)`,
      surface: `surface_m2 = wasteKg * ${factors.surfaceM2PerWasteKg} + volunteerUnits * durationMinutes * ${factors.surfaceM2PerVolunteerMinute}`,
    },
  };
}
import type { ActionWasteBreakdown } from "./types";
