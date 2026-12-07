import { estimatePersonalAiScenarioMatrix, type PersonalAiScenarioMatrix } from "./personal-ai-scenario-estimator";
import type { PersonalAiFootprintEstimate, PersonalAiFootprintInput } from "./personal-ai-estimator";
import type { PersonalAiProductIdentity } from "./personal-ai-product-identity";

export type PersonalAiUsageSegment = {
  id: string;
  platform: string;
  productIdentity: PersonalAiProductIdentity | null;
  model: string | null;
  profile: "ALL_SCENARIOS";
  periodStartUtc: string | null;
  periodEndUtc: string | null;
  volume: number | null;
  status: "DOCUMENTED" | "DECLARED" | "ESTIMATED";
  provenance: string;
  uncertainty: string;
  estimatorInput?: PersonalAiFootprintInput;
  sourceRegion?: string | null;
  isolatedExample?: boolean;
};

export type PersonalAiUsageCoverage = {
  documentedTokens: number | null;
  declaredTokens: number | null;
  estimatedTokens: number | null;
  consolidatedTokens: number | null;
  potentiallyMissing: "UNKNOWN";
  correctionPercent: number | null;
  segments: readonly { segment: PersonalAiUsageSegment; scenarios: PersonalAiScenarioMatrix | null; compatibilityIssue: string | null }[];
  aggregates: readonly { profile: string; scenario: "low" | "central" | "high"; physicalTotals: PersonalAiFootprintEstimate["physicalTotals"] }[];
  performanceLimitReached: boolean;
  warning: string;
};

export const MAX_COVERAGE_TRACE_SEGMENTS = 100;

export const HISTORICAL_CLEANMYMAP_USAGE: readonly PersonalAiUsageSegment[] = [
  { id: "codex-declared", platform: "Codex", productIdentity: "openai:assistant-allocation", model: null, profile: "ALL_SCENARIOS", periodStartUtc: null, periodEndUtc: null, volume: 15_000_000_000, status: "DECLARED", provenance: "Déclaration historique CleanMyMap", uncertainty: "Déclaré, non vérifié par compteur exhaustif", isolatedExample: true },
  { id: "chatgpt-estimated", platform: "ChatGPT", productIdentity: "openai:assistant-allocation", model: null, profile: "ALL_SCENARIOS", periodStartUtc: null, periodEndUtc: null, volume: 5_000_000_000, status: "ESTIMATED", provenance: "Hypothèse GPT-6.2 Sol, raisonnement élevé, 2026-12-04", uncertainty: "Hypothèse illustrative; modèles et ventilation non établis", isolatedExample: true },
];

function sumKnown(values: readonly (number | null)[]): number | null {
  return values.length > 0 && values.every((value): value is number => value !== null)
    ? values.reduce((sum, value) => sum + value, 0) : null;
}

function asInput(segment: PersonalAiUsageSegment): PersonalAiFootprintInput | null {
  if (segment.estimatorInput) return segment.estimatorInput;
  if (segment.volume === null) return null;
  return {
    ...(segment.model ? { modelId: segment.model } : {}),
    region: "UNKNOWN", executionEnvironment: "cloud_api",
    textUsage: { totalTokens: segment.volume, granularity: "AGGREGATE" },
  };
}

function validBounds(segment: PersonalAiUsageSegment): [number, number] | null {
  if (!segment.periodStartUtc || !segment.periodEndUtc) return null;
  const start = Date.parse(segment.periodStartUtc);
  const end = Date.parse(segment.periodEndUtc);
  return Number.isFinite(start) && Number.isFinite(end) && start < end ? [start, end] : null;
}

function overlaps(left: PersonalAiUsageSegment, right: PersonalAiUsageSegment): boolean {
  if (left.productIdentity !== right.productIdentity || (left.isolatedExample && right.isolatedExample)) return false;
  const a = validBounds(left);
  const b = validBounds(right);
  return !a || !b || (a[0] < b[1] && b[0] < a[1]);
}

function hasEstimableInput(input: PersonalAiFootprintInput): boolean {
  return Boolean(input.energyMeasurement || input.localPower || input.measuredEnergyKwh != null
    || input.textUsage && [input.textUsage.totalTokens, input.textUsage.inputTokens, input.textUsage.outputTokens].some((value) => value != null)
    || input.imageUsage?.imageCount != null || input.audioUsage?.durationMinutes != null || input.videoUsage?.durationSeconds != null);
}

export function calculatePersonalAiUsageCoverage(segments: readonly PersonalAiUsageSegment[]): PersonalAiUsageCoverage {
  const compatible = new Set<string>();
  const compatibilityIssues = new Map<string, string>();
  const accepted: PersonalAiUsageSegment[] = [];
  for (const segment of segments) {
    if (segment.status === "DOCUMENTED") {
      compatible.add(segment.id);
      accepted.push(segment);
      continue;
    }
    const conflict = accepted.find((prior) => overlaps(segment, prior));
    if (conflict) compatibilityIssues.set(segment.id, `Chevauchement possible avec ${conflict.platform}; complément exclu des agrégats.`);
    else {
      compatible.add(segment.id);
      accepted.push(segment);
    }
  }

  const included = segments.filter((segment) => compatible.has(segment.id));
  const documented = included.filter((segment) => segment.status === "DOCUMENTED");
  const declared = included.filter((segment) => segment.status === "DECLARED");
  const estimated = included.filter((segment) => segment.status === "ESTIMATED");
  const documentedTokens = sumKnown(documented.map((segment) => segment.volume));
  const declaredTokens = sumKnown(declared.map((segment) => segment.volume));
  const estimatedTokens = sumKnown(estimated.map((segment) => segment.volume));
  const allKnown = sumKnown(included.map((segment) => segment.volume));
  const baseline = sumKnown([...documented, ...declared].map((segment) => segment.volume));
  const estimable = included.filter((segment) => {
    const input = asInput(segment);
    return input !== null && hasEstimableInput(input);
  });
  const performanceLimitReached = estimable.length > MAX_COVERAGE_TRACE_SEGMENTS;
  const calculated = segments.map((segment) => {
    const input = asInput(segment);
    const canCalculate = compatible.has(segment.id) && !performanceLimitReached && input !== null && hasEstimableInput(input);
    return {
      segment,
      scenarios: canCalculate ? estimatePersonalAiScenarioMatrix({ input }) : null,
      compatibilityIssue: compatibilityIssues.get(segment.id) ?? (performanceLimitReached && compatible.has(segment.id) && input !== null && hasEstimableInput(input)
        ? `Traces non calculées : limite de ${MAX_COVERAGE_TRACE_SEGMENTS} lignes sélectionnées dépassée.` : null),
    };
  });
  const profileIds = [...new Set(calculated.flatMap(({ scenarios }) => scenarios?.cases.map((item) => item.usageProfile.id) ?? []))];
  const indicators = Object.keys(calculated.find(({ scenarios }) => scenarios)?.scenarios?.cases[0]?.results.central.physicalTotals ?? {}) as (keyof PersonalAiFootprintEstimate["physicalTotals"])[];
  const compatibleCalculations = calculated.filter(({ segment }) => compatible.has(segment.id));
  const aggregates = performanceLimitReached ? [] : profileIds.flatMap((profile) => (["low", "central", "high"] as const).map((scenario) => ({
    profile, scenario,
    physicalTotals: Object.fromEntries(indicators.map((indicator) => {
      const values = compatibleCalculations.map(({ scenarios }) => scenarios?.cases.find((item) => item.usageProfile.id === profile)?.results[scenario].physicalTotals[indicator] ?? null);
      return [indicator, sumKnown(values)];
    })) as PersonalAiFootprintEstimate["physicalTotals"],
  })));
  return {
    documentedTokens, declaredTokens, estimatedTokens, consolidatedTokens: allKnown,
    potentiallyMissing: "UNKNOWN",
    correctionPercent: baseline !== null && baseline > 0 && allKnown !== null ? (allKnown - baseline) / baseline * 100 : null,
    segments: calculated, aggregates, performanceLimitReached,
    warning: "Les compteurs, quotas et exports commerciaux ne prouvent pas une couverture exhaustive de l'activité physique. Les usages manquants potentiels restent inconnus.",
  };
}

export function historicalCleanMyMapCoverage(): PersonalAiUsageCoverage {
  return calculatePersonalAiUsageCoverage(HISTORICAL_CLEANMYMAP_USAGE);
}
