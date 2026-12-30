import {
  findAiModel,
  findAiModelArchitectureReference,
  type AiModelArchitectureScenario,
} from "./model-catalog";
import { resolveEcologitsModelReference, resolveEcologitsReferenceIdentity } from "./ecologits-model-reference";
import type { PersonalAiFootprintInput } from "./personal-ai-estimator";

export type RepresentativeRequestProfile = {
  readonly count: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedTokens?: number;
  readonly reasoningTokensIncluded?: number;
  readonly qualification?: "OBSERVED" | "ASSUMPTION";
};

export type ScenarioUsageProfile = {
  readonly id: "OBSERVED_RECONSTRUCTION" | "U1" | "U2" | "U3";
  readonly qualification: "OBSERVED" | "ASSUMPTION";
  readonly profiles: readonly RepresentativeRequestProfile[];
};

export type ScenarioHostingAssumption = {
  readonly id: string;
  readonly region: PersonalAiFootprintInput["region"];
  readonly pue: number;
  readonly datacenterWue?: number | null;
  readonly qualification?: "DECLARED" | "ASSUMPTION";
  readonly source?: string;
};

export function defaultHostingScenario(input: PersonalAiFootprintInput): ScenarioHostingAssumption {
  const declaredPue = input.pue;
  return {
    id: "DECLARED_OR_UNKNOWN_HOSTING",
    region: input.region ?? "UNKNOWN",
    pue: declaredPue ?? (input.executionEnvironment === "local_device" ? 1 : 1.15),
    datacenterWue: input.datacenterWue,
    qualification: declaredPue === undefined ? "ASSUMPTION" : "DECLARED",
    source: declaredPue === undefined ? "Default PUE générique historique EcoLogits/CleanMyMap" : "Déclaration de l'entrée",
  };
}

const DEFAULT_USAGE_PROFILES = [
  { id: "U1" as const, input: 5_000, output: 500, cached: 0, reasoning: 0 },
  { id: "U2" as const, input: 5_000, output: 2_000, cached: 2_500, reasoning: 1_000 },
  { id: "U3" as const, input: 5_000, output: 8_000, cached: 4_500, reasoning: 6_000 },
];

function numericBounds(value: number | { readonly min: number; readonly max: number } | null): { low: number; high: number } | null {
  if (typeof value === "number") return { low: value, high: value };
  if (value && Number.isFinite(value.min) && Number.isFinite(value.max)) return { low: value.min, high: value.max };
  return null;
}

function exactScenario(
  active: number | { readonly min: number; readonly max: number } | null,
  total: number | { readonly min: number; readonly max: number } | null,
  source: string,
  sourceUrls?: readonly string[],
): AiModelArchitectureScenario | null {
  const activeValue = numericBounds(active);
  const totalValue = numericBounds(total);
  if (!activeValue || !totalValue || activeValue.low !== activeValue.high || totalValue.low !== totalValue.high) return null;
  return {
    activeParametersBillion: activeValue.low,
    totalParametersBillion: totalValue.low,
    evidence: "ECOLOGITS_EXACT",
    source,
    sourceUrls,
    notes: [],
  };
}

function evenlyDistribute(total: number, count: number): { count: number; value: number }[] {
  if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(count) || count < 1) {
    throw new Error("Une ventilation agrégée exige des tokens entiers et un nombre de requêtes positif.");
  }
  const base = Math.floor(total / count);
  const remainder = total % count;
  const result = [{ count: remainder, value: base + 1 }, { count: count - remainder, value: base }];
  return result.filter((item) => item.count > 0);
}

type TokenDimension = readonly { count: number; value: number }[];

function cohortBoundaries(dimensions: readonly TokenDimension[], count: number): readonly number[] {
  const cuts = new Set([0, count]);
  for (const dimension of dimensions) cuts.add(dimension[0]?.count ?? 0);
  return [...cuts].sort((left, right) => left - right);
}

function dimensionValue(dimension: TokenDimension, index: number): number {
  const first = dimension[0];
  const last = dimension[dimension.length - 1];
  if (!last) throw new Error("Une cohorte doit contenir au moins une ventilation de tokens.");
  return first && index < first.count ? first.value : last.value;
}

function cohortProfile(
  start: number,
  end: number,
  dimensions: readonly TokenDimension[],
  hasCached: boolean,
  hasReasoning: boolean,
): RepresentativeRequestProfile {
  const input = dimensions[0];
  const output = dimensions[1];
  if (!input || !output) throw new Error("Les ventilations entrée/sortie sont obligatoires.");
  const cached = hasCached ? dimensions[2] : undefined;
  const reasoning = hasReasoning ? dimensions[hasCached ? 3 : 2] : undefined;
  return {
    count: end - start,
    inputTokens: dimensionValue(input, start),
    outputTokens: dimensionValue(output, start),
    ...(cached ? { cachedTokens: dimensionValue(cached, start) } : {}),
    ...(reasoning ? { reasoningTokensIncluded: dimensionValue(reasoning, start) } : {}),
  };
}

function cohortProfiles(
  count: number,
  input: number,
  output: number,
  cached?: number,
  reasoning?: number,
): readonly RepresentativeRequestProfile[] {
  const dimensions: TokenDimension[] = [evenlyDistribute(input, count), evenlyDistribute(output, count)];
  if (cached !== undefined) dimensions.push(evenlyDistribute(cached, count));
  if (reasoning !== undefined) dimensions.push(evenlyDistribute(reasoning, count));
  const boundaries = cohortBoundaries(dimensions, count);
  const cohorts: RepresentativeRequestProfile[] = [];
  for (let index = 0; index + 1 < boundaries.length; index += 1) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    if (start === undefined || end === undefined) throw new Error("Les bornes de cohortes sont incohérentes.");
    if (end > start) cohorts.push(cohortProfile(start, end, dimensions, cached !== undefined, reasoning !== undefined));
  }
  return cohorts;
}

type UsageProfile = (typeof DEFAULT_USAGE_PROFILES)[number];
type TokenDirection = { inputTokens: number; outputTokens: number };

function directionFromTotal(total: number, profile: UsageProfile): TokenDirection {
  const inputTokens = Math.floor(total * profile.input / (profile.input + profile.output));
  return { inputTokens, outputTokens: total - inputTokens };
}

function directionFromPartial(
  input: number | undefined,
  output: number | undefined,
  profile: UsageProfile,
): TokenDirection | null {
  if (input === undefined && output !== undefined) {
    return { inputTokens: Math.round(output * profile.input / profile.output), outputTokens: output };
  }
  if (output === undefined && input !== undefined) {
    return { inputTokens: input, outputTokens: Math.round(input * profile.output / profile.input) };
  }
  if (input === undefined || output === undefined) return null;
  return { inputTokens: input, outputTokens: output };
}

function resolveProfileDirection(
  input: number | undefined,
  output: number | undefined,
  total: number | undefined,
  profile: UsageProfile,
): TokenDirection | null {
  if (total !== undefined && input === undefined && output === undefined) return directionFromTotal(total, profile);
  if (total !== undefined && input === undefined && output !== undefined) return { inputTokens: total - output, outputTokens: output };
  if (total !== undefined && output === undefined && input !== undefined) return { inputTokens: input, outputTokens: total - input };
  return directionFromPartial(input, output, profile);
}

type UsageCounters = {
  input: number | undefined;
  output: number | undefined;
  total: number | undefined;
  cached: number | undefined;
  reasoning: number | undefined;
  requestCount: number | undefined;
  hasDirectionalCounters: boolean;
  isPerRequest: boolean;
};

function resolveDeclaredUsageTotal(
  declared: number | undefined,
  input: number | undefined,
  output: number | undefined,
): number | undefined {
  if (declared !== undefined) return declared;
  if (input === undefined || output === undefined) return undefined;
  return input + output;
}

function validateUsageTotals(
  total: number | undefined,
  input: number | undefined,
  output: number | undefined,
): boolean {
  const hasDirectionalCounters = input !== undefined && output !== undefined;
  if (total !== undefined && hasDirectionalCounters && input + output !== total) {
    throw new Error("Les tokens d'entrée et de sortie ne reconstituent pas le total déclaré.");
  }
  return hasDirectionalCounters;
}

function hasNoUsableUsageCounters(total: number | undefined, input: number | undefined, output: number | undefined): boolean {
  const noCounters = total === undefined && input === undefined && output === undefined;
  const onlyObservedZero = total === undefined && ((input === 0 && output === undefined) || (output === 0 && input === undefined));
  return noCounters || onlyObservedZero;
}

function readUsageCounters(input: PersonalAiFootprintInput): UsageCounters | null {
  const usage = input.textUsage;
  if (!usage) return null;
  const inputTokens = typeof usage.inputTokens === "number" ? usage.inputTokens : undefined;
  const outputTokens = typeof usage.outputTokens === "number" ? usage.outputTokens : undefined;
  const declaredTotal = typeof usage.totalTokens === "number" ? usage.totalTokens : undefined;
  const total = resolveDeclaredUsageTotal(declaredTotal, inputTokens, outputTokens);
  const hasDirectionalCounters = validateUsageTotals(total, inputTokens, outputTokens);
  if (hasNoUsableUsageCounters(total, inputTokens, outputTokens)) return null;
  const cached = typeof usage.cachedTokens === "number" ? usage.cachedTokens : undefined;
  const reasoning = typeof usage.reasoningTokensIncluded === "number" ? usage.reasoningTokensIncluded : undefined;
  const requestCount = typeof input.requestCount === "number" ? input.requestCount : undefined;
  return {
    input: inputTokens, output: outputTokens, total, cached, reasoning, requestCount, hasDirectionalCounters,
    isPerRequest: usage.granularity === "PER_REQUEST" && (requestCount ?? 1) === 1 && hasDirectionalCounters,
  };
}

function observedUsageProfiles(counters: UsageCounters): readonly ScenarioUsageProfile[] | null {
  const { input, output, cached, reasoning, requestCount, hasDirectionalCounters, isPerRequest } = counters;
  if (!hasDirectionalCounters || input === undefined || output === undefined || cached === undefined || reasoning === undefined) return null;
  const profile: RepresentativeRequestProfile = { count: 1, inputTokens: input, outputTokens: output, cachedTokens: cached, reasoningTokensIncluded: reasoning };
  if (isPerRequest) return [{ id: "OBSERVED_RECONSTRUCTION", qualification: "OBSERVED", profiles: [profile] }];
  if (!requestCount) return null;
  return [{
    id: "OBSERVED_RECONSTRUCTION", qualification: "ASSUMPTION",
    profiles: cohortProfiles(requestCount, input, output, cached, reasoning),
  }];
}

function assumedUsageProfile(counters: UsageCounters, profile: (typeof DEFAULT_USAGE_PROFILES)[number]): ScenarioUsageProfile {
  const direction = resolveProfileDirection(counters.input, counters.output, counters.total, profile);
  if (!direction) throw new Error("Les compteurs de tokens ne permettent pas de construire un profil directionnel.");
  const { inputTokens, outputTokens } = direction;
  const profileTotal = inputTokens + outputTokens;
  if (counters.total !== undefined && profileTotal !== counters.total) {
    throw new Error("Les tokens d'entrée et de sortie ne reconstituent pas le total déclaré.");
  }
  const count = counters.requestCount ?? (counters.isPerRequest
    ? 1
    : Math.max(1, Math.round(profileTotal / (profile.input + profile.output))));
  return {
    id: profile.id,
    qualification: "ASSUMPTION",
    profiles: cohortProfiles(
      count, inputTokens, outputTokens,
      counters.cached ?? Math.min(inputTokens, Math.floor(count * profile.cached)),
      counters.reasoning ?? Math.min(outputTokens, Math.floor(count * profile.reasoning)),
    ),
  };
}

export function targetUsageProfiles(input: PersonalAiFootprintInput): readonly ScenarioUsageProfile[] {
  const counters = readUsageCounters(input);
  if (!counters) return [];
  const observed = observedUsageProfiles(counters);
  if (observed) return observed;
  return DEFAULT_USAGE_PROFILES.map((profile) => assumedUsageProfile(counters, profile));
}

type ArchitectureComparison = {
  id: string;
  source: string;
  architecture: AiModelArchitectureScenario;
};

type ArchitectureScenarioSet = {
  low: AiModelArchitectureScenario | null;
  central: AiModelArchitectureScenario | null;
  high: AiModelArchitectureScenario | null;
  comparisons: readonly ArchitectureComparison[];
  range: boolean;
};

const emptyArchitectureScenarios = (): ArchitectureScenarioSet => ({ low: null, central: null, high: null, comparisons: [], range: false });

function architectureForModel(
  record: NonNullable<ReturnType<typeof findAiModel>>,
  includeArchitectureHypotheses: boolean,
): ArchitectureScenarioSet | null {
  const resolution = resolveEcologitsModelReference(record);
  if (resolution.status === "EXACT_SCALAR") {
    const exact = exactScenario(resolution.architecture.activeParametersBillion, resolution.architecture.totalParametersBillion, resolution.source, resolution.sourceUrls);
    if (!exact) return emptyArchitectureScenarios();
    return {
      low: exact,
      central: exact,
      high: exact,
      comparisons: [{ id: record.id, source: resolution.source, architecture: exact }],
      range: false,
    };
  }
  const { activeParametersBillion: activeValue, totalParametersBillion: totalValue } = record.architecture;
  if (record.architecture.type !== "unreleased_proprietary" && typeof activeValue === "number" && typeof totalValue === "number") {
    const documented: AiModelArchitectureScenario = {
      activeParametersBillion: activeValue, totalParametersBillion: totalValue, evidence: "EXTERNAL_DOCUMENTED",
      source: record.verifiableSources[0] ?? "Catalogue historique CleanMyMap", notes: [],
    };
    return { low: documented, central: documented, high: documented, comparisons: [{ id: record.id, source: documented.source, architecture: documented }], range: false };
  }
  if (resolution.status !== "RANGE_OR_WARNING") return null;
  return rangeArchitectureScenarios(record.id, resolution, includeArchitectureHypotheses, "ECOLOGITS_ESTIMATE");
}

function rangeArchitectureScenarios(
  id: string,
  resolution: RangeArchitectureResolution,
  includeArchitectureHypotheses: boolean,
  evidence: "ECOLOGITS_ESTIMATE",
): ArchitectureScenarioSet {
  const active = numericBounds(resolution.architecture.activeParametersBillion);
  const total = numericBounds(resolution.architecture.totalParametersBillion);
  if (!active || !total || (active.low === active.high && total.low === total.high)) return emptyArchitectureScenarios();
  const low: AiModelArchitectureScenario = {
    activeParametersBillion: active.low, totalParametersBillion: total.low, evidence,
    source: resolution.source, notes: resolution.details, sourceUrls: resolution.sourceUrls,
    reviewedOn: "2026-12-11", confidence: resolution.architecture.confidence,
  };
  const central = includeArchitectureHypotheses ? {
    activeParametersBillion: (active.low + active.high) / 2,
    totalParametersBillion: (total.low + total.high) / 2,
    evidence: "CMM_HYPOTHESIS" as const, source: resolution.source,
    notes: [...resolution.details, "Centre arithmétique choisi explicitement pour cette simulation CleanMyMap; ce n'est ni une médiane statistique, ni une valeur observée ou estimée par le fournisseur."],
    sourceUrls: resolution.sourceUrls, reviewedOn: "2026-12-11", confidence: resolution.architecture.confidence,
  } : null;
  const high = { ...low, activeParametersBillion: active.high, totalParametersBillion: total.high };
  return { low, central, high, comparisons: [{ id, source: resolution.source, architecture: low }, { id: `${id}:high`, source: resolution.source, architecture: high }], range: true };
}

type RangeArchitectureResolution =
  | Extract<ReturnType<typeof resolveEcologitsModelReference>, { status: "RANGE_OR_WARNING" }>
  | Extract<ReturnType<typeof resolveEcologitsReferenceIdentity>, { status: "RANGE_OR_WARNING" }>;

function architectureForReference(
  reference: NonNullable<ReturnType<typeof findAiModelArchitectureReference>>,
  includeArchitectureHypotheses: boolean,
): ArchitectureScenarioSet {
  if (reference.evidence === "ECOLOGITS_REFERENCE") return ecologitsReferenceScenarios(reference, includeArchitectureHypotheses);
  if (reference.evidence === "EXTERNAL_DOCUMENTED") return documentedReferenceScenarios(reference);
  if (reference.evidence === "EXTERNAL_DOCUMENTED_ASYMMETRIC") return asymmetricReferenceScenarios(reference);
  if (reference.evidence === "CMM_HYPOTHESIS" && includeArchitectureHypotheses) return hypothesisReferenceScenarios(reference);
  return { low: null, central: null, high: null, comparisons: [], range: false };
}

function ecologitsReferenceScenarios(
  reference: Extract<NonNullable<ReturnType<typeof findAiModelArchitectureReference>>, { evidence: "ECOLOGITS_REFERENCE" }>,
  includeArchitectureHypotheses: boolean,
): ArchitectureScenarioSet {
  const resolution = resolveEcologitsReferenceIdentity(reference.ecologitsReference);
  if (resolution.status === "EXACT_SCALAR") {
    const exact = exactScenario(resolution.architecture.activeParametersBillion, resolution.architecture.totalParametersBillion, resolution.source, resolution.sourceUrls);
    return exact ? { low: exact, central: exact, high: exact, comparisons: [{ id: reference.id, source: resolution.source, architecture: exact }], range: false } : emptyArchitectureScenarios();
  }
  if (resolution.status !== "RANGE_OR_WARNING") return emptyArchitectureScenarios();
  const active = numericBounds(resolution.architecture.activeParametersBillion);
  const total = numericBounds(resolution.architecture.totalParametersBillion);
  if (!active || !total || (active.low === active.high && total.low === total.high)) return emptyArchitectureScenarios();
  return rangeArchitectureScenarios(reference.id, resolution, includeArchitectureHypotheses, "ECOLOGITS_ESTIMATE");
}

function documentedReferenceScenarios(
  reference: Extract<NonNullable<ReturnType<typeof findAiModelArchitectureReference>>, { evidence: "EXTERNAL_DOCUMENTED" }>,
): ArchitectureScenarioSet {
  const scenario: AiModelArchitectureScenario = {
    activeParametersBillion: reference.architecture.active,
    totalParametersBillion: reference.architecture.total,
    evidence: "EXTERNAL_DOCUMENTED", source: reference.source, notes: reference.limitations,
    sourceUrls: reference.sourceUrls ?? [reference.source], reviewedOn: reference.reviewedOn, confidence: reference.confidence,
  };
  return { low: scenario, central: scenario, high: scenario, comparisons: [{ id: reference.id, source: reference.source, architecture: scenario }], range: false };
}

function asymmetricReferenceScenarios(
  reference: Extract<NonNullable<ReturnType<typeof findAiModelArchitectureReference>>, { evidence: "EXTERNAL_DOCUMENTED_ASYMMETRIC" }>,
): ArchitectureScenarioSet {
  const asymmetricNote = `Architecture asymétrique documentée: ${reference.architecture.inputActive} B actifs sur les tokens d'entrée et `
    + `${reference.architecture.outputActive} B sur les tokens générés; seul ce dernier compte alimente le scénario de génération.`;
  const scenario: AiModelArchitectureScenario = {
    activeParametersBillion: reference.architecture.outputActive, totalParametersBillion: reference.architecture.total,
    evidence: "EXTERNAL_DOCUMENTED", source: reference.source, sourceUrls: reference.sourceUrls ?? [reference.source],
    notes: [...reference.limitations, asymmetricNote],
    confidence: "HIGH", reviewedOn: reference.reviewedOn,
  };
  return { low: scenario, central: scenario, high: scenario, comparisons: [{ id: reference.id, source: reference.source, architecture: scenario }], range: false };
}

function hypothesisReferenceScenarios(
  reference: Extract<NonNullable<ReturnType<typeof findAiModelArchitectureReference>>, { evidence: "CMM_HYPOTHESIS" }>,
): ArchitectureScenarioSet {
  const scenario = (level: "low" | "central" | "high"): AiModelArchitectureScenario => ({
    activeParametersBillion: reference.scenarios[level].active, totalParametersBillion: reference.scenarios[level].total,
    evidence: "CMM_HYPOTHESIS", source: reference.source,
    notes: [reference.comparability, ...reference.criteria, ...reference.limitations], sourceUrls: reference.sourceUrls,
    reviewedOn: reference.reviewedOn, confidence: reference.confidence,
  });
  return { low: scenario("low"), central: scenario("central"), high: scenario("high"), comparisons: [], range: true };
}

export function architectureScenarios(
  input: PersonalAiFootprintInput,
  includeArchitectureHypotheses: boolean,
): ArchitectureScenarioSet {
  const record = findAiModel(input.modelId);
  if (record) {
    const modelScenario = architectureForModel(record, includeArchitectureHypotheses);
    if (modelScenario) return modelScenario;
  }
  const reference = findAiModelArchitectureReference(input.modelId);
  return reference ? architectureForReference(reference, includeArchitectureHypotheses) : emptyArchitectureScenarios();
}
