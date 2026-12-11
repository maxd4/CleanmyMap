import {
  findAiModel,
  findAiModelArchitectureReference,
  type AiModelArchitectureScenario,
} from "./model-catalog";
import { resolveEcologitsModelReference, resolveEcologitsReferenceIdentity } from "./ecologits-model-reference";
import { evaluateAntiDoubleCountingCompliance, resolveMarketBasedDisclosure } from "./personal-ai-estimator-derived";
import {
  estimatePersonalAiFootprint,
  type PersonalAiFootprintEstimate,
  type PersonalAiFootprintInput,
} from "./personal-ai-estimator";

export type RepresentativeRequestProfile = {
  readonly count: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedTokens?: number;
  readonly reasoningTokensIncluded?: number;
  readonly qualification?: "OBSERVED" | "ASSUMPTION";
};

type ScenarioUsageProfile = {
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

export type PersonalAiScenarioMatrix = {
  readonly modelId: string | null;
  readonly interpretation: "SENSITIVITY_NOT_CONFIDENCE_INTERVAL";
  readonly scientificTrace: {
    readonly schemaVersion: "ai-footprint-scenario-matrix-trace-v1";
    readonly chain: "AI_ENVIRONMENTAL_FOOTPRINT";
    readonly input: PersonalAiFootprintInput;
    readonly nativeReasoningSetting?: PersonalAiScenarioMatrix["nativeReasoningSetting"];
    readonly usageProfiles: readonly ScenarioUsageProfile[];
    readonly hostingScenarios: readonly ScenarioHostingAssumption[];
    readonly architectureScenarios: PersonalAiScenarioMatrix["cases"][number]["architectures"];
    readonly comparableModelWeighting: "NONE_UNLESS_DOCUMENTED";
    readonly outputCaseIds: readonly string[];
  };
  readonly nativeReasoningSetting?: {
    readonly value: string;
    readonly provider: string;
    readonly modelId: string;
    readonly source: string;
    readonly qualification: "DOCUMENTED" | "OBSERVED_NEEDS_API_CHECK" | "UNVERIFIED";
    readonly physicalMultiplierApplied: false;
  };
  readonly cases: readonly {
    readonly usageProfile: ScenarioUsageProfile;
    readonly hosting: ScenarioHostingAssumption;
    readonly architectures: {
      readonly low: AiModelArchitectureScenario | null;
      readonly central: AiModelArchitectureScenario | null;
      readonly high: AiModelArchitectureScenario | null;
    };
    readonly results: {
      readonly low: PersonalAiFootprintEstimate;
      readonly central: PersonalAiFootprintEstimate;
      readonly high: PersonalAiFootprintEstimate;
    };
    readonly centralIsIndependentReference: boolean;
    readonly individualComparisons: readonly {
      readonly id: string;
      readonly source: string;
      readonly result: PersonalAiFootprintEstimate;
    }[];
    readonly limits: readonly string[];
  }[];
  readonly references: readonly string[];
  readonly limits: readonly string[];
};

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

function evenlyDistribute(total: number, count: number): { count: number; value: number }[] {
  if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(count) || count < 1) {
    throw new Error("Une ventilation agrégée exige des tokens entiers et un nombre de requêtes positif.");
  }
  const base = Math.floor(total / count);
  const remainder = total % count;
  const result = [{ count: remainder, value: base + 1 }, { count: count - remainder, value: base }];
  return result.filter((item) => item.count > 0);
}

function cohortProfiles(
  count: number,
  input: number,
  output: number,
  cached?: number,
  reasoning?: number,
): readonly RepresentativeRequestProfile[] {
  const dimensions = [evenlyDistribute(input, count), evenlyDistribute(output, count)];
  if (cached !== undefined) dimensions.push(evenlyDistribute(cached, count));
  if (reasoning !== undefined) dimensions.push(evenlyDistribute(reasoning, count));
  const cuts = new Set([0, count]);
  for (const dimension of dimensions) cuts.add(dimension[0]?.count ?? 0);
  const boundaries = [...cuts].sort((a, b) => a - b);
  const valueAt = (dimension: readonly { count: number; value: number }[], index: number) =>
    dimension[0] && index < dimension[0].count ? dimension[0].value : dimension.at(-1)!.value;
  const cohorts: RepresentativeRequestProfile[] = [];
  for (let i = 0; i < boundaries.length - 1; i += 1) {
    const start = boundaries[i]!;
    const cohortCount = boundaries[i + 1]! - start;
    if (!cohortCount) continue;
    const profile: RepresentativeRequestProfile = {
      count: cohortCount,
      inputTokens: valueAt(dimensions[0]!, start),
      outputTokens: valueAt(dimensions[1]!, start),
      ...(cached === undefined ? {} : { cachedTokens: valueAt(dimensions[2]!, start) }),
      ...(reasoning === undefined ? {} : { reasoningTokensIncluded: valueAt(dimensions[cached === undefined ? 2 : 3]!, start) }),
    };
    cohorts.push(profile);
  }
  return cohorts;
}

function targetUsageProfiles(input: PersonalAiFootprintInput): readonly ScenarioUsageProfile[] {
  const usage = input.textUsage;
  if (!usage) return [];
  const inputTotal = typeof usage.inputTokens === "number" ? usage.inputTokens : undefined;
  const outputTotal = typeof usage.outputTokens === "number" ? usage.outputTokens : undefined;
  const declaredTotal = typeof usage.totalTokens === "number" ? usage.totalTokens : undefined;
  const hasDirectionalCounters = inputTotal !== undefined && outputTotal !== undefined;
  const total = declaredTotal ?? (hasDirectionalCounters ? inputTotal + outputTotal : undefined);
  if (total === undefined && inputTotal === undefined && outputTotal === undefined) return [];
  if (total !== undefined && hasDirectionalCounters && inputTotal + outputTotal !== total) {
    throw new Error("Les tokens d'entrée et de sortie ne reconstituent pas le total déclaré.");
  }
  if (total === undefined && ((inputTotal === 0 && outputTotal === undefined) || (outputTotal === 0 && inputTotal === undefined))) {
    return [];
  }

  const cachedTotal = typeof usage.cachedTokens === "number" ? usage.cachedTokens : undefined;
  const reasoningTotal = typeof usage.reasoningTokensIncluded === "number" ? usage.reasoningTokensIncluded : undefined;
  const requestCount = typeof input.requestCount === "number" ? input.requestCount : undefined;
  const isPerRequest = usage.granularity === "PER_REQUEST" && (requestCount ?? 1) === 1 && hasDirectionalCounters;
  if (isPerRequest && cachedTotal !== undefined && reasoningTotal !== undefined) {
    return [{
      id: "OBSERVED_RECONSTRUCTION",
      qualification: "OBSERVED",
      profiles: [{
        count: 1,
        inputTokens: inputTotal!,
        outputTokens: outputTotal!,
        cachedTokens: cachedTotal,
        reasoningTokensIncluded: reasoningTotal,
      }],
    }];
  }

  if (requestCount && hasDirectionalCounters && cachedTotal !== undefined && reasoningTotal !== undefined) {
    return [{
      id: "OBSERVED_RECONSTRUCTION",
      qualification: "ASSUMPTION",
      profiles: cohortProfiles(requestCount, inputTotal!, outputTotal!, cachedTotal, reasoningTotal),
    }];
  }

  return DEFAULT_USAGE_PROFILES.map((profile) => {
    let profileInput = inputTotal;
    let profileOutput = outputTotal;
    if (total !== undefined) {
      if (profileInput === undefined && profileOutput === undefined) {
        profileInput = Math.floor(total * profile.input / (profile.input + profile.output));
        profileOutput = total - profileInput;
      } else if (profileInput === undefined) profileInput = total - profileOutput!;
      else if (profileOutput === undefined) profileOutput = total - profileInput;
    } else if (profileInput === undefined) {
      profileInput = Math.round(profileOutput! * profile.input / profile.output);
    } else if (profileOutput === undefined) {
      profileOutput = Math.round(profileInput * profile.output / profile.input);
    }
    const profileTotal = profileInput! + profileOutput!;
    const count = requestCount ?? (isPerRequest ? 1 : Math.max(1, Math.round(profileTotal / (profile.input + profile.output))));
    if (total !== undefined && profileTotal !== total) {
      throw new Error("Les tokens d'entrée et de sortie ne reconstituent pas le total déclaré.");
    }
    return {
      id: profile.id,
      qualification: "ASSUMPTION" as const,
      profiles: cohortProfiles(
        count,
        profileInput!,
        profileOutput!,
        cachedTotal ?? Math.min(profileInput!, Math.floor(count * profile.cached)),
        reasoningTotal ?? Math.min(profileOutput!, Math.floor(count * profile.reasoning)),
      ),
    };
  });
}

function architectureScenarios(input: PersonalAiFootprintInput, includeArchitectureHypotheses: boolean): {
  low: AiModelArchitectureScenario | null;
  central: AiModelArchitectureScenario | null;
  high: AiModelArchitectureScenario | null;
  comparisons: readonly { id: string; source: string; architecture: AiModelArchitectureScenario }[];
  range: boolean;
} {
  const record = findAiModel(input.modelId);
  if (record) {
    const resolution = resolveEcologitsModelReference(record);
    if (resolution.status === "EXACT_SCALAR") {
      const exact: AiModelArchitectureScenario = {
        activeParametersBillion: resolution.architecture.activeParametersBillion!,
        totalParametersBillion: resolution.architecture.totalParametersBillion!,
        evidence: "ECOLOGITS_EXACT", source: resolution.source, sourceUrls: resolution.sourceUrls, notes: [],
      };
      return { low: exact, central: exact, high: exact, comparisons: [{ id: record.id, source: resolution.source, architecture: exact }], range: false };
    }
    if (record.architecture.type !== "unreleased_proprietary" &&
      typeof record.architecture.activeParametersBillion === "number" && typeof record.architecture.totalParametersBillion === "number") {
      const documented: AiModelArchitectureScenario = {
        activeParametersBillion: record.architecture.activeParametersBillion,
        totalParametersBillion: record.architecture.totalParametersBillion,
        evidence: "EXTERNAL_DOCUMENTED", source: record.verifiableSources[0] ?? "Catalogue historique CleanMyMap", notes: [],
      };
      return { low: documented, central: documented, high: documented, comparisons: [{ id: record.id, source: documented.source, architecture: documented }], range: false };
    }
    if (resolution.status === "RANGE_OR_WARNING") {
      const active = numericBounds(resolution.architecture.activeParametersBillion);
      const total = numericBounds(resolution.architecture.totalParametersBillion);
      if (!active || !total || (active.low === active.high && total.low === total.high)) return { low: null, central: null, high: null, comparisons: [], range: false };
      const low: AiModelArchitectureScenario = {
        activeParametersBillion: active.low,
        totalParametersBillion: total.low,
        evidence: "ECOLOGITS_ESTIMATE", source: resolution.source, notes: resolution.details,
        sourceUrls: resolution.sourceUrls,
        reviewedOn: "2026-12-11",
        confidence: resolution.architecture.confidence,
      };
      const central: AiModelArchitectureScenario | null = includeArchitectureHypotheses ? {
        activeParametersBillion: (active.low + active.high) / 2,
        totalParametersBillion: (total.low + total.high) / 2,
        evidence: "CMM_HYPOTHESIS", source: resolution.source,
        notes: [...resolution.details, "Centre arithmétique choisi explicitement pour cette simulation CleanMyMap; ce n'est ni une médiane statistique, ni une valeur observée ou estimée par le fournisseur."],
        sourceUrls: resolution.sourceUrls,
        reviewedOn: "2026-12-11",
        confidence: resolution.architecture.confidence,
      } : null;
      const high: AiModelArchitectureScenario = { ...low, activeParametersBillion: active.high, totalParametersBillion: total.high };
      return { low, central, high, comparisons: [{ id: record.id, source: resolution.source, architecture: low }, { id: `${record.id}:high`, source: resolution.source, architecture: high }], range: true };
    }
  }

  const reference = findAiModelArchitectureReference(input.modelId);
  if (reference?.evidence === "ECOLOGITS_REFERENCE") {
    const resolution = resolveEcologitsReferenceIdentity(reference.ecologitsReference);
    if (resolution.status === "EXACT_SCALAR") {
      const exact: AiModelArchitectureScenario = {
        activeParametersBillion: resolution.architecture.activeParametersBillion!,
        totalParametersBillion: resolution.architecture.totalParametersBillion!,
        evidence: "ECOLOGITS_EXACT", source: resolution.source, sourceUrls: resolution.sourceUrls, notes: [],
      };
      return { low: exact, central: exact, high: exact, comparisons: [{ id: reference.id, source: resolution.source, architecture: exact }], range: false };
    }
    if (resolution.status === "RANGE_OR_WARNING") {
      const active = numericBounds(resolution.architecture.activeParametersBillion);
      const total = numericBounds(resolution.architecture.totalParametersBillion);
      if (!active || !total || (active.low === active.high && total.low === total.high)) return { low: null, central: null, high: null, comparisons: [], range: false };
      const low: AiModelArchitectureScenario = {
        activeParametersBillion: active.low,
        totalParametersBillion: total.low,
        evidence: "ECOLOGITS_ESTIMATE", source: resolution.source, notes: resolution.details,
        sourceUrls: resolution.sourceUrls,
        reviewedOn: "2026-12-11",
        confidence: resolution.architecture.confidence,
      };
      const central: AiModelArchitectureScenario | null = includeArchitectureHypotheses ? {
        activeParametersBillion: (active.low + active.high) / 2,
        totalParametersBillion: (total.low + total.high) / 2,
        evidence: "CMM_HYPOTHESIS", source: resolution.source,
        notes: [...resolution.details, "Centre arithmétique choisi explicitement pour cette simulation CleanMyMap; ce n'est ni une médiane statistique, ni une valeur observée ou estimée par le fournisseur."],
        sourceUrls: resolution.sourceUrls,
        reviewedOn: "2026-12-11",
        confidence: resolution.architecture.confidence,
      } : null;
      const high: AiModelArchitectureScenario = { ...low, activeParametersBillion: active.high, totalParametersBillion: total.high };
      return { low, central, high, comparisons: [{ id: reference.id, source: resolution.source, architecture: low }, { id: `${reference.id}:high`, source: resolution.source, architecture: high }], range: true };
    }
  }
  if (reference?.evidence === "EXTERNAL_DOCUMENTED") {
    const documented: AiModelArchitectureScenario = {
      activeParametersBillion: reference.architecture.active,
      totalParametersBillion: reference.architecture.total,
      evidence: "EXTERNAL_DOCUMENTED", source: reference.source, notes: reference.limitations,
      sourceUrls: reference.sourceUrls ?? [reference.source],
      reviewedOn: reference.reviewedOn, confidence: reference.confidence,
    };
    return { low: documented, central: documented, high: documented, comparisons: [{ id: reference.id, source: reference.source, architecture: documented }], range: false };
  }
  if (reference?.evidence === "EXTERNAL_DOCUMENTED_ASYMMETRIC") {
    const documented: AiModelArchitectureScenario = {
      activeParametersBillion: reference.architecture.outputActive,
      totalParametersBillion: reference.architecture.total,
      evidence: "EXTERNAL_DOCUMENTED", source: reference.source,
      sourceUrls: reference.sourceUrls ?? [reference.source],
      notes: [...reference.limitations, `Architecture asymétrique documentée: ${reference.architecture.inputActive} B actifs sur les tokens d'entrée et ${reference.architecture.outputActive} B sur les tokens générés; seul ce dernier compte alimente le scénario de génération.`],
      confidence: "HIGH",
      reviewedOn: reference.reviewedOn,
    };
    return { low: documented, central: documented, high: documented, comparisons: [{ id: reference.id, source: reference.source, architecture: documented }], range: false };
  }
  if (reference?.evidence === "CMM_HYPOTHESIS" && includeArchitectureHypotheses) {
    const scenario = (level: "low" | "central" | "high"): AiModelArchitectureScenario => ({
      activeParametersBillion: reference.scenarios[level].active,
      totalParametersBillion: reference.scenarios[level].total,
      evidence: "CMM_HYPOTHESIS", source: reference.source,
      notes: [reference.comparability, ...reference.criteria, ...reference.limitations],
      sourceUrls: reference.sourceUrls,
      reviewedOn: reference.reviewedOn,
      confidence: reference.confidence,
    });
    return { low: scenario("low"), central: scenario("central"), high: scenario("high"), comparisons: [], range: true };
  }
  return { low: null, central: null, high: null, comparisons: [], range: false };
}

function sumEstimates(
  input: PersonalAiFootprintInput,
  requests: readonly RepresentativeRequestProfile[],
  qualification: ScenarioUsageProfile["qualification"],
  architecture: AiModelArchitectureScenario | null,
  hosting: ScenarioHostingAssumption,
  energyScenario: "low" | "central" | "high",
): PersonalAiFootprintEstimate {
  if (input.energyMeasurement || input.localPower || typeof input.measuredEnergyKwh === "number") {
    return estimatePersonalAiFootprint({
      ...input,
      region: hosting.region ?? "UNKNOWN",
      pue: hosting.pue,
      datacenterWue: hosting.datacenterWue,
      energyScenario,
    });
  }
  if (!requests.length) return estimatePersonalAiFootprint(input);
  const rows = requests.map((request) => ({
    count: request.count,
    estimate: estimatePersonalAiFootprint({
      ...input,
      architectureScenario: architecture ?? undefined,
      architectureResolutionMode: architecture ? "AUTO" : "GENERIC_FALLBACK",
      requestCount: 1,
      region: hosting.region ?? "UNKNOWN",
      pue: hosting.pue,
      datacenterWue: hosting.datacenterWue,
      energyScenario,
      textUsage: {
        inputTokens: request.inputTokens,
        outputTokens: request.outputTokens,
        totalTokens: request.inputTokens + request.outputTokens,
        ...(request.cachedTokens === undefined ? {} : { cachedTokens: request.cachedTokens }),
        ...(request.reasoningTokensIncluded === undefined ? {} : { reasoningTokensIncluded: request.reasoningTokensIncluded }),
        granularity: "PER_REQUEST",
      },
    }),
  }));
  const first = rows[0]!.estimate;
  const keys = Object.keys(first.physicalTotals) as (keyof PersonalAiFootprintEstimate["physicalTotals"])[];
  const physicalTotals = Object.fromEntries(keys.map((key) => {
    const values = rows.map(({ estimate }) => estimate.physicalTotals[key]);
    return [key, values.every((value) => typeof value === "number")
      ? values.reduce<number>((sum, value, index) => sum + value! * rows[index]!.count, 0)
      : values.some((value) => value !== null && value !== undefined) ? null : null];
  })) as PersonalAiFootprintEstimate["physicalTotals"];
  const comparisonKeys = Object.keys(first.educationalComparisonAmounts) as (keyof PersonalAiFootprintEstimate["educationalComparisonAmounts"])[];
  const educationalComparisonAmounts = Object.fromEntries(comparisonKeys.map((key) => {
    const values = rows.map(({ estimate }) => estimate.educationalComparisonAmounts[key]);
    return [key, values.every((value) => typeof value === "number")
      ? values.reduce<number>((sum, value, index) => sum + value! * rows[index]!.count, 0)
      : null];
  })) as PersonalAiFootprintEstimate["educationalComparisonAmounts"];
  const declaredModalities = [...new Set(rows.flatMap(({ estimate }) => estimate.modalityCoverage.nonCalculableDeclaredModalities))];
  const calculableModalities = [...new Set(rows.flatMap(({ estimate }) => estimate.modalityCoverage.calculableModalities))];
  const modalityCoverage: PersonalAiFootprintEstimate["modalityCoverage"] = {
    status: declaredModalities.length > 0
      ? calculableModalities.length > 0 ? "PARTIAL_MULTIMODAL" : "NONE"
      : calculableModalities.length > 0 ? "TEXT_ONLY" : "NONE",
    calculableModalities,
    nonCalculableDeclaredModalities: declaredModalities,
    coversAllDeclaredActivity: rows.every(({ estimate }) => estimate.modalityCoverage.coversAllDeclaredActivity),
  };
  const isAssumption = qualification === "ASSUMPTION" || architecture?.evidence === "ECOLOGITS_ESTIMATE" || architecture?.evidence === "CMM_HYPOTHESIS";
  const diagnostic = isAssumption && physicalTotals.itEnergyKwh !== null ? "PROXY_SCENARIO" : first.modalities.text.qualityDiagnostic;
  const totalTokens = requests.reduce((sum, request) => sum + request.count * (request.inputTokens + request.outputTokens), 0);
  const inputTokens = requests.reduce((sum, request) => sum + request.count * request.inputTokens, 0);
  const outputTokens = requests.reduce((sum, request) => sum + request.count * request.outputTokens, 0);
  const cachedInputTokens = requests.every((request) => request.cachedTokens !== undefined)
    ? requests.reduce((sum, request) => sum + request.count * (request.cachedTokens ?? 0), 0)
    : null;
  const reasoningTokensIncludedInOutput = requests.every((request) => request.reasoningTokensIncluded !== undefined)
    ? requests.reduce((sum, request) => sum + request.count * (request.reasoningTokensIncluded ?? 0), 0)
    : null;
  const isObservedProfile = qualification === "OBSERVED";
  const declaredInputTokens = input.textUsage?.inputTokens ?? (isObservedProfile ? inputTokens : null);
  const declaredOutputTokens = input.textUsage?.outputTokens ?? (isObservedProfile ? outputTokens : null);
  const declaredTotalTokens = input.textUsage?.totalTokens ?? (declaredInputTokens !== null && declaredOutputTokens !== null
    ? declaredInputTokens + declaredOutputTokens
    : isObservedProfile ? totalTokens : null);
  const declaredCachedTokens = input.textUsage?.cachedTokens ?? (isObservedProfile ? cachedInputTokens : null);
  const declaredReasoningTokens = input.textUsage?.reasoningTokensIncluded ?? (isObservedProfile ? reasoningTokensIncludedInOutput : null);
  const methodologyNotes = [
    ...new Set(rows.flatMap(({ estimate }) => estimate.methodologyNotes)),
    `${requests.length} profils représentatifs ont été évalués séparément puis agrégés (${totalTokens} tokens conservés; ${qualification}).`,
    "La ventilation uniforme des agrégats est une reconstruction reproductible, pas une distribution individuelle observée.",
    ...(isAssumption ? ["Résultat qualifié de scénario de sensibilité/proxy; il ne constitue pas un intervalle de confiance statistique."] : []),
  ];
  const marketBasedDisclosure = resolveMarketBasedDisclosure(input, physicalTotals.facilityEnergyKwh, methodologyNotes);
  const antiDoubleCountingCompliance = evaluateAntiDoubleCountingCompliance({ input, totals: physicalTotals, hasTextActivity: totalTokens > 0 });
  const distinctMethods = [...new Set(rows.map(({ estimate }) => estimate.scientificTrace.method))];
  const aggregateMethod = distinctMethods.length === 1 ? distinctMethods[0]! : "AGGREGATED_MIXED" as const;
  const aggregateFactorMap = new Map<string, PersonalAiFootprintEstimate["scientificTrace"]["factors"][number]>();
  for (const { estimate } of rows) {
    for (const factor of estimate.scientificTrace.factors) {
      const key = `${factor.id}@${factor.version}@${factor.role}`;
      const existing = aggregateFactorMap.get(key);
      aggregateFactorMap.set(key, existing ? {
        ...existing,
        appliedToIndicators: [...new Set([...existing.appliedToIndicators, ...factor.appliedToIndicators])],
      } : factor);
    }
  }
  const aggregateEquations = [...new Map(rows.flatMap(({ estimate }) => estimate.scientificTrace.equations).map((equation) => [equation.id, equation])).values()];
  const indicatorKeys = Object.keys(first.scientificTrace.indicators);
  const aggregateIndicators = Object.fromEntries(indicatorKeys.map((indicatorId) => {
    const indicatorRows = rows.map(({ estimate }) => estimate.scientificTrace.indicators[indicatorId]);
    const methods = [...new Set(indicatorRows.map((entry) => entry.method))];
    const value = physicalTotals[indicatorId as keyof typeof physicalTotals] ?? null;
    return [indicatorId, {
      ...indicatorRows[0]!,
      value,
      method: value === null ? "UNAVAILABLE" : methods.length === 1 ? methods[0]! : "AGGREGATED_MIXED",
      attemptedMethod: methods.length === 1 ? methods[0]! : "AGGREGATED_MIXED",
      qualification: value === null ? "NA" : isAssumption ? "ASSUMPTION" : [...new Set(indicatorRows.map((entry) => entry.qualification))].length === 1 ? indicatorRows[0]!.qualification : "MIXED",
      factorIds: [...new Set(indicatorRows.flatMap((entry) => entry.factorIds))],
    }];
  })) as PersonalAiFootprintEstimate["scientificTrace"]["indicators"];
  const profileCalculations = rows.map(({ count, estimate }) => ({
    count,
    method: estimate.scientificTrace.method,
    qualification: estimate.scientificTrace.qualification,
    physicalEngine: estimate.scientificTrace.physicalEngine,
    architecture: estimate.scientificTrace.architecture,
    availableArchitecture: estimate.scientificTrace.availableArchitecture,
    infrastructure: estimate.scientificTrace.infrastructure,
    factors: estimate.scientificTrace.factors,
    indicators: estimate.scientificTrace.indicators,
  }));
  const uniqueValue = <T,>(values: readonly T[]): T | null => values.every((value) => JSON.stringify(value) === JSON.stringify(values[0])) ? values[0] ?? null : null;
  const usedArchitecture = rows.map(({ estimate }) => estimate.scientificTrace.architecture);
  const availableArchitectures = rows.map(({ estimate }) => estimate.scientificTrace.availableArchitecture);
  const aggregateArchitecture = uniqueValue(usedArchitecture) ?? {
    ...first.scientificTrace.architecture,
    evidence: "MIXED",
    activeParametersBillion: null,
    totalParametersBillion: null,
    source: null,
    notes: ["Les architectures utilisées diffèrent entre profils; voir profileCalculations."],
  };
  const aggregateAvailableArchitecture = uniqueValue(availableArchitectures);
  const aggregateQualifications = [...new Set(rows.map(({ estimate }) => estimate.scientificTrace.qualification))];
  const traceInfrastructure = rows.map(({ estimate }) => estimate.scientificTrace.infrastructure);
  const aggregateInfrastructure: PersonalAiFootprintEstimate["scientificTrace"]["infrastructure"] = {
    executionEnvironment: uniqueValue(traceInfrastructure.map(({ executionEnvironment }) => executionEnvironment)) ?? "MIXED",
    region: hosting.region ?? "UNKNOWN",
    pue: hosting.pue,
    pueApplied: traceInfrastructure.every(({ pueApplied }) => pueApplied),
    datacenterWueLitersPerKwhIt: hosting.datacenterWue ?? uniqueValue(traceInfrastructure.map(({ datacenterWueLitersPerKwhIt }) => datacenterWueLitersPerKwhIt)),
    measuredEnergyKwh: uniqueValue(traceInfrastructure.map(({ measuredEnergyKwh }) => measuredEnergyKwh)),
    measurementBoundary: uniqueValue(traceInfrastructure.map(({ measurementBoundary }) => measurementBoundary)),
    measurementEvidence: uniqueValue(traceInfrastructure.map(({ measurementEvidence }) => measurementEvidence)),
    localWatts: uniqueValue(traceInfrastructure.map(({ localWatts }) => localWatts)),
    localIdleWatts: uniqueValue(traceInfrastructure.map(({ localIdleWatts }) => localIdleWatts)),
    localDurationSeconds: uniqueValue(traceInfrastructure.map(({ localDurationSeconds }) => localDurationSeconds)),
    batchSize: uniqueValue(traceInfrastructure.map(({ batchSize }) => batchSize)),
    quantizationBits: uniqueValue(traceInfrastructure.map(({ quantizationBits }) => quantizationBits)),
    gpuMemoryGb: uniqueValue(traceInfrastructure.map(({ gpuMemoryGb }) => gpuMemoryGb)),
    tokensPerSecond: uniqueValue(traceInfrastructure.map(({ tokensPerSecond }) => tokensPerSecond)),
    timeToFirstTokenSeconds: uniqueValue(traceInfrastructure.map(({ timeToFirstTokenSeconds }) => timeToFirstTokenSeconds)),
    durationSeconds: uniqueValue(traceInfrastructure.map(({ durationSeconds }) => durationSeconds)),
  };
  return {
    ...first,
    scenario: energyScenario,
    region: hosting.region ?? "UNKNOWN",
    pue: hosting.pue,
    pueApplied: physicalTotals.itEnergyKwh !== null && physicalTotals.facilityEnergyKwh !== null,
      dataQuality: rows.some(({ estimate }) => estimate.dataQuality === "NOT_CALCULABLE") ? "NOT_CALCULABLE" : diagnostic,
    physicalTotals,
    educationalComparisonAmounts,
      marketBasedDisclosure,
      modalityCoverage,
      antiDoubleCountingCompliance,
    scientificTrace: {
      ...first.scientificTrace,
      method: aggregateMethod,
      qualification: isAssumption ? "ASSUMPTION" : aggregateQualifications.length === 1 ? aggregateQualifications[0]! : "MIXED",
      physicalEngine: {
        id: [...new Set(rows.map(({ estimate }) => estimate.scientificTrace.physicalEngine.id))].length === 1
          ? first.scientificTrace.physicalEngine.id : "mixed-per-request",
        packageVersion: uniqueValue(rows.map(({ estimate }) => estimate.scientificTrace.physicalEngine.packageVersion)),
        coreVersion: uniqueValue(rows.map(({ estimate }) => estimate.scientificTrace.physicalEngine.coreVersion)),
        sourceCommit: uniqueValue(rows.map(({ estimate }) => estimate.scientificTrace.physicalEngine.sourceCommit)),
      },
      architecture: aggregateArchitecture,
      availableArchitecture: aggregateAvailableArchitecture,
      infrastructure: aggregateInfrastructure,
      factors: [...aggregateFactorMap.values()],
      equations: aggregateEquations,
      indicators: aggregateIndicators,
      limits: [...new Set(rows.flatMap(({ estimate }) => estimate.scientificTrace.limits))],
      profileCalculations,
      usage: {
        ...first.scientificTrace.usage,
        totalTokens: declaredTotalTokens,
        inputTokens: declaredInputTokens,
        outputTokens: declaredOutputTokens,
        cachedInputTokens: declaredCachedTokens,
        uncachedInputTokens: declaredInputTokens !== null && declaredCachedTokens !== null ? declaredInputTokens - declaredCachedTokens : null,
        reasoningTokensIncludedInOutput: declaredReasoningTokens,
        granularity: "AGGREGATE",
        requestCount: input.requestCount ?? (isObservedProfile ? requests.reduce((sum, request) => sum + request.count, 0) : null),
        aggregation: {
          qualification,
          totalTokens,
          inputTokens,
          outputTokens,
          cachedInputTokens,
          reasoningTokensIncludedInOutput,
          requestProfiles: structuredClone(requests),
        },
      },
    },
    modalities: {
      ...first.modalities,
      text: {
        ...first.modalities.text,
        activityCount: totalTokens,
        energyKwh: physicalTotals.facilityEnergyKwh ?? physicalTotals.itEnergyKwh,
        operationalKgCo2e: physicalTotals.operationalKgCo2e,
        indirectWaterLiters: physicalTotals.indirectWaterLiters,
        partialLcaKgCo2e: physicalTotals.partialLcaKgCo2e,
        qualityDiagnostic: diagnostic,
      },
    },
    methodologyNotes,
  };
}

export function estimatePersonalAiScenarioMatrix(params: {
  readonly input: PersonalAiFootprintInput;
  readonly hostingScenarios?: readonly ScenarioHostingAssumption[];
  readonly requestProfiles?: readonly RepresentativeRequestProfile[];
  /** Opt-in only: evaluate undocumented architecture centers and CMM sensitivity hypotheses in an explicit simulation. */
  readonly includeArchitectureHypotheses?: boolean;
  readonly nativeReasoningSetting?: Omit<NonNullable<PersonalAiScenarioMatrix["nativeReasoningSetting"]>, "physicalMultiplierApplied">;
}): PersonalAiScenarioMatrix {
  const { input } = params;
  const architecture = architectureScenarios(input, params.includeArchitectureHypotheses === true);
  const measuredEnergy = Boolean(input.energyMeasurement || input.localPower || typeof input.measuredEnergyKwh === "number");
  const usageProfiles: readonly ScenarioUsageProfile[] = measuredEnergy
    ? [{ id: "OBSERVED_RECONSTRUCTION", qualification: "OBSERVED", profiles: [] }]
    : params.requestProfiles
      ? [{ id: "OBSERVED_RECONSTRUCTION", qualification: params.requestProfiles.every((profile) => profile.qualification === "OBSERVED") ? "OBSERVED" : "ASSUMPTION", profiles: params.requestProfiles }]
      : (targetUsageProfiles(input).length ? targetUsageProfiles(input) : [{ id: "OBSERVED_RECONSTRUCTION" as const, qualification: "OBSERVED" as const, profiles: [] }]);
  const hostingScenarios = (params.hostingScenarios ?? [{
    id: "DECLARED_OR_UNKNOWN_HOSTING",
    region: input.region ?? "UNKNOWN",
    pue: input.pue ?? (input.executionEnvironment === "local_device" ? 1 : 1.15),
    datacenterWue: input.datacenterWue,
    qualification: input.pue === undefined ? "ASSUMPTION" as const : "DECLARED" as const,
    source: input.pue === undefined ? "Default PUE générique historique EcoLogits/CleanMyMap" : "Déclaration de l'entrée",
  }]).map((scenario) => ({
    ...scenario,
    qualification: scenario.qualification ?? "ASSUMPTION" as const,
    source: scenario.source ?? "Hypothèse d'hébergement fournie sans référence",
  }));
  const unresolvedArchitectureReference = findAiModelArchitectureReference(input.modelId);
  for (const host of hostingScenarios) {
    if (!Number.isFinite(host.pue) || host.pue < 1 || host.pue > 5) throw new Error("Chaque hypothèse d'hébergement requiert un PUE dans [1, 5].");
  }
  if (params.nativeReasoningSetting && params.nativeReasoningSetting.modelId.toLowerCase() !== (input.modelId ?? "").toLowerCase()) {
    throw new Error("Le niveau de raisonnement doit référencer le même modèle que la simulation.");
  }
  for (const profile of params.requestProfiles ?? []) {
    if (!Number.isSafeInteger(profile.count) || profile.count < 1) throw new Error("Chaque profil de requêtes requiert un compte entier positif.");
    for (const [name, value] of Object.entries(profile)) {
      if (name === "qualification") continue;
      if (name !== "count" && (!Number.isSafeInteger(value) || (value as number) < 0)) throw new Error(`Valeur de profil de requêtes invalide (${name}).`);
    }
    if ((profile.cachedTokens ?? 0) > profile.inputTokens || (profile.reasoningTokensIncluded ?? 0) > profile.outputTokens) {
      throw new Error("Les tokens en cache et de raisonnement doivent rester des sous-ensembles de l'entrée et de la sortie.");
    }
  }
  const cases: Array<PersonalAiScenarioMatrix["cases"][number]> = [];
  for (const usageProfile of usageProfiles) {
    for (const hosting of hostingScenarios) {
      const run = (scenario: "low" | "central" | "high", arch: AiModelArchitectureScenario | null) =>
        sumEstimates(input, usageProfile.profiles, usageProfile.qualification, arch, hosting, scenario);
      cases.push({
        usageProfile,
        hosting,
        architectures: architecture,
        results: {
          low: run("low", architecture.low),
          central: run("central", architecture.central),
          high: run("high", architecture.high),
        },
      centralIsIndependentReference: architecture.central === null && !measuredEnergy,
        individualComparisons: architecture.comparisons.map((comparison) => ({
          id: comparison.id,
          source: comparison.source,
          result: run("central", comparison.architecture),
        })),
        limits: [
          "Aucune pondération de modèles comparables n'est appliquée sans pondérations documentées.",
          ...(architecture.range && architecture.central ? [`La plage de paramètres comporte un scénario central ${architecture.central.evidence}; ce point de sensibilité ne constitue pas un intervalle probabiliste.`] : []),
          ...(usageProfile.qualification === "ASSUMPTION" ? ["Le profil d'usage et/ou la reconstruction des requêtes est une hypothèse synthétique."] : []),
          ...(hosting.region === "UNKNOWN" ? ["Région inconnue : les facteurs carbone et eau indirecte dépendants de la région restent NA."] : []),
          ...(hosting.qualification === "ASSUMPTION" ? [`PUE ${hosting.pue} classé ASSUMPTION; source : ${hosting.source ?? "non renseignée"}.`] : []),
        ],
      });
    }
  }
  return {
    modelId: input.modelId ?? null,
    interpretation: "SENSITIVITY_NOT_CONFIDENCE_INTERVAL",
    nativeReasoningSetting: params.nativeReasoningSetting
      ? { ...params.nativeReasoningSetting, physicalMultiplierApplied: false }
      : undefined,
    scientificTrace: {
      schemaVersion: "ai-footprint-scenario-matrix-trace-v1",
      chain: "AI_ENVIRONMENTAL_FOOTPRINT",
      input: structuredClone(input),
      nativeReasoningSetting: params.nativeReasoningSetting ? { ...params.nativeReasoningSetting, physicalMultiplierApplied: false } : undefined,
      usageProfiles: structuredClone(usageProfiles),
      hostingScenarios: structuredClone(hostingScenarios),
      architectureScenarios: structuredClone(architecture),
      comparableModelWeighting: "NONE_UNLESS_DOCUMENTED",
      outputCaseIds: cases.map((item) => `${item.usageProfile.id}:${item.hosting.id}`),
    },
    cases,
    references: [...new Set([
      ...cases.flatMap((item) => [item.architectures.low?.source, item.architectures.central?.source, item.architectures.high?.source].filter((source): source is string => Boolean(source))),
      ...hostingScenarios.map((scenario) => scenario.source).filter((source): source is string => Boolean(source)),
      ...(params.nativeReasoningSetting ? [params.nativeReasoningSetting.source] : []),
    ])],
    limits: [
      "Le DAG officiel EcoLogits est le seul calcul physique des cas architecture/référence; le scénario générique historique reste le recours final.",
      "Les valeurs low/central/high sont des scénarios de sensibilité, jamais des intervalles de confiance statistique.",
      "Les facteurs régionaux et capacités hydriques manquants restent NA; aucune région américaine n'est ajoutée par défaut.",
      ...(unresolvedArchitectureReference?.evidence === "CONFLICTING_SOURCES" ? unresolvedArchitectureReference.limitations : []),
    ],
  };
}
