import { estimatePersonalAiScenarioMatrix, type PersonalAiScenarioMatrix } from "./personal-ai-scenario-estimator";
import type { PersonalAiFootprintEstimate, PersonalAiFootprintInput } from "./personal-ai-estimator";

export type PersonalAiUsageSegment = {
  id: string;
  platform: string;
  model: string | null;
  profile: "ALL_SCENARIOS";
  period: string;
  volume: number | null;
  status: "DOCUMENTED" | "DECLARED" | "ESTIMATED";
  provenance: string;
  uncertainty: string;
};

export type PersonalAiUsageCoverage = {
  documentedTokens: number | null;
  declaredTokens: number;
  estimatedTokens: number;
  consolidatedTokens: number | null;
  potentiallyMissing: "UNKNOWN";
  correctionPercent: number | null;
  segments: readonly { segment: PersonalAiUsageSegment; scenarios: PersonalAiScenarioMatrix | null }[];
  aggregates: readonly { profile: string; scenario: "low" | "central" | "high"; physicalTotals: PersonalAiFootprintEstimate["physicalTotals"] }[];
  warning: string;
};

export const HISTORICAL_CLEANMYMAP_USAGE: readonly PersonalAiUsageSegment[] = [
  { id: "codex-declared", platform: "Codex", model: null, profile: "ALL_SCENARIOS", period: "Historique; période exacte inconnue", volume: 15_000_000_000, status: "DECLARED", provenance: "Déclaration historique CleanMyMap", uncertainty: "Déclaré, non vérifié par compteur exhaustif" },
  { id: "chatgpt-estimated", platform: "ChatGPT", model: null, profile: "ALL_SCENARIOS", period: "Historique; période exacte inconnue", volume: 5_000_000_000, status: "ESTIMATED", provenance: "Hypothèse GPT-6.2 Sol, raisonnement élevé, 2026-12-04", uncertainty: "Hypothèse illustrative; modèles et ventilation non établis" },
];

function sumKnown(values: readonly (number | null)[]): number | null {
  return values.length > 0 && values.every((value): value is number => value !== null)
    ? values.reduce((sum, value) => sum + value, 0) : null;
}

function asInput(segment: PersonalAiUsageSegment): PersonalAiFootprintInput | null {
  if (segment.volume === null) return null;
  return {
    ...(segment.model ? { modelId: segment.model } : {}),
    region: "UNKNOWN", executionEnvironment: "cloud_api",
    textUsage: { totalTokens: segment.volume, granularity: "AGGREGATE" },
  };
}

export function calculatePersonalAiUsageCoverage(segments: readonly PersonalAiUsageSegment[]): PersonalAiUsageCoverage {
  const documented = segments.filter((segment) => segment.status === "DOCUMENTED");
  const declared = segments.filter((segment) => segment.status === "DECLARED");
  const estimated = segments.filter((segment) => segment.status === "ESTIMATED");
  const documentedTokens = sumKnown(documented.map((segment) => segment.volume));
  const declaredTokens = sumKnown(declared.map((segment) => segment.volume)) ?? 0;
  const estimatedTokens = sumKnown(estimated.map((segment) => segment.volume)) ?? 0;
  const allKnown = sumKnown(segments.map((segment) => segment.volume));
  const baseline = sumKnown([...documented, ...declared].map((segment) => segment.volume));
  const calculated = segments.map((segment) => {
    const input = asInput(segment);
    return { segment, scenarios: input ? estimatePersonalAiScenarioMatrix({ input }) : null };
  });
  const profileIds = [...new Set(calculated.flatMap(({ scenarios }) => scenarios?.cases.map((item) => item.usageProfile.id) ?? []))];
  const indicators = Object.keys(calculated.find(({ scenarios }) => scenarios)?.scenarios?.cases[0]?.results.central.physicalTotals ?? {}) as (keyof PersonalAiFootprintEstimate["physicalTotals"])[];
  const aggregates = profileIds.flatMap((profile) => (["low", "central", "high"] as const).map((scenario) => ({
    profile, scenario,
    physicalTotals: Object.fromEntries(indicators.map((indicator) => {
      const values = calculated.map(({ scenarios }) => scenarios?.cases.find((item) => item.usageProfile.id === profile)?.results[scenario].physicalTotals[indicator] ?? null);
      return [indicator, sumKnown(values)];
    })) as PersonalAiFootprintEstimate["physicalTotals"],
  })));
  return {
    documentedTokens, declaredTokens, estimatedTokens, consolidatedTokens: allKnown,
    potentiallyMissing: "UNKNOWN",
    correctionPercent: baseline !== null && baseline > 0 && allKnown !== null ? (allKnown - baseline) / baseline * 100 : null,
    segments: calculated, aggregates,
    warning: "Les compteurs, quotas et exports commerciaux ne prouvent pas une couverture exhaustive de l'activité physique. Les usages manquants potentiels restent inconnus.",
  };
}

export function historicalCleanMyMapCoverage(): PersonalAiUsageCoverage {
  return calculatePersonalAiUsageCoverage(HISTORICAL_CLEANMYMAP_USAGE);
}
