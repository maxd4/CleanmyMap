import { findAiModelArchitectureReference, type AiModelArchitectureScenario } from "./model-catalog";
import { evaluateAntiDoubleCountingCompliance, resolveMarketBasedDisclosure } from "./personal-ai-estimator-derived";
import {
  architectureScenarios,
  defaultHostingScenario,
  targetUsageProfiles,
  type RepresentativeRequestProfile,
  type ScenarioHostingAssumption,
  type ScenarioUsageProfile,
} from "./personal-ai-scenario-profiles";
import {
  estimatePersonalAiFootprint,
  type PersonalAiFootprintEstimate,
  type PersonalAiFootprintInput,
} from "./personal-ai-estimator";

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
      : null];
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

type PersonalAiScenarioParams = {
  readonly input: PersonalAiFootprintInput;
  readonly hostingScenarios?: readonly ScenarioHostingAssumption[];
  readonly requestProfiles?: readonly RepresentativeRequestProfile[];
  /** Opt-in only: evaluate undocumented architecture centers and CMM sensitivity hypotheses in an explicit simulation. */
  readonly includeArchitectureHypotheses?: boolean;
  readonly nativeReasoningSetting?: Omit<NonNullable<PersonalAiScenarioMatrix["nativeReasoningSetting"]>, "physicalMultiplierApplied">;
};

function resolveUsageProfiles(params: PersonalAiScenarioParams, measuredEnergy: boolean): readonly ScenarioUsageProfile[] {
  if (measuredEnergy) return [{ id: "OBSERVED_RECONSTRUCTION", qualification: "OBSERVED", profiles: [] }];
  if (params.requestProfiles) {
    const qualification = params.requestProfiles.every((profile) => profile.qualification === "OBSERVED") ? "OBSERVED" : "ASSUMPTION";
    return [{ id: "OBSERVED_RECONSTRUCTION", qualification, profiles: params.requestProfiles }];
  }
  const targetProfiles = targetUsageProfiles(params.input);
  return targetProfiles.length
    ? targetProfiles
    : [{ id: "OBSERVED_RECONSTRUCTION", qualification: "OBSERVED", profiles: [] }];
}

function resolveHostingScenarios(params: PersonalAiScenarioParams): readonly ScenarioHostingAssumption[] {
  const scenarios = params.hostingScenarios ?? [defaultHostingScenario(params.input)];
  return scenarios.map((scenario) => ({
    ...scenario,
    qualification: scenario.qualification ?? "ASSUMPTION",
    source: scenario.source ?? "Hypothèse d'hébergement fournie sans référence",
  }));
}

function validateRequestProfile(profile: RepresentativeRequestProfile): void {
  if (!Number.isSafeInteger(profile.count) || profile.count < 1) {
    throw new Error("Chaque profil de requêtes requiert un compte entier positif.");
  }
  for (const [name, value] of Object.entries(profile)) {
    if (name === "qualification" || name === "count") continue;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      throw new Error(`Valeur de profil de requêtes invalide (${name}).`);
    }
  }
  if ((profile.cachedTokens ?? 0) > profile.inputTokens || (profile.reasoningTokensIncluded ?? 0) > profile.outputTokens) {
    throw new Error("Les tokens en cache et de raisonnement doivent rester des sous-ensembles de l'entrée et de la sortie.");
  }
}

function validateScenarioParameters(params: PersonalAiScenarioParams, hostingScenarios: readonly ScenarioHostingAssumption[]): void {
  for (const host of hostingScenarios) {
    if (!Number.isFinite(host.pue) || host.pue < 1 || host.pue > 5) {
      throw new Error("Chaque hypothèse d'hébergement requiert un PUE dans [1, 5].");
    }
  }
  const setting = params.nativeReasoningSetting;
  if (setting && setting.modelId.toLowerCase() !== (params.input.modelId ?? "").toLowerCase()) {
    throw new Error("Le niveau de raisonnement doit référencer le même modèle que la simulation.");
  }
  for (const profile of params.requestProfiles ?? []) validateRequestProfile(profile);
}

function resolveScenarioMatrixInputs(params: PersonalAiScenarioParams) {
  const { input } = params;
  const architecture = architectureScenarios(input, params.includeArchitectureHypotheses === true);
  const measuredEnergy = Boolean(input.energyMeasurement || input.localPower || typeof input.measuredEnergyKwh === "number");
  const usageProfiles = resolveUsageProfiles(params, measuredEnergy);
  const hostingScenarios = resolveHostingScenarios(params);
  validateScenarioParameters(params, hostingScenarios);
  return {
    architecture,
    measuredEnergy,
    usageProfiles,
    hostingScenarios,
    unresolvedArchitectureReference: findAiModelArchitectureReference(input.modelId),
  };
}

function scenarioLimits(
  architecture: ReturnType<typeof architectureScenarios>,
  usageProfile: ScenarioUsageProfile,
  hosting: ScenarioHostingAssumption,
): readonly string[] {
  return [
    "Aucune pondération de modèles comparables n'est appliquée sans pondérations documentées.",
    ...(architecture.range && architecture.central
      ? [`La plage de paramètres comporte un scénario central ${architecture.central.evidence}; ce point de sensibilité ne constitue pas un intervalle probabiliste.`]
      : []),
    ...(usageProfile.qualification === "ASSUMPTION" ? ["Le profil d'usage et/ou la reconstruction des requêtes est une hypothèse synthétique."] : []),
    ...(hosting.region === "UNKNOWN" ? ["Région inconnue : les facteurs carbone et eau indirecte dépendants de la région restent NA."] : []),
    ...(hosting.qualification === "ASSUMPTION" ? [`PUE ${hosting.pue} classé ASSUMPTION; source : ${hosting.source ?? "non renseignée"}.`] : []),
  ];
}

function buildScenarioCase(
  input: PersonalAiFootprintInput,
  usageProfile: ScenarioUsageProfile,
  hosting: ScenarioHostingAssumption,
  architecture: ReturnType<typeof architectureScenarios>,
  measuredEnergy: boolean,
): PersonalAiScenarioMatrix["cases"][number] {
  const run = (scenario: "low" | "central" | "high", arch: AiModelArchitectureScenario | null) =>
    sumEstimates(input, usageProfile.profiles, usageProfile.qualification, arch, hosting, scenario);
  return {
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
      id: comparison.id, source: comparison.source, result: run("central", comparison.architecture),
    })),
    limits: scenarioLimits(architecture, usageProfile, hosting),
  };
}

function buildScenarioCases(
  input: PersonalAiFootprintInput,
  resolved: ReturnType<typeof resolveScenarioMatrixInputs>,
): PersonalAiScenarioMatrix["cases"] {
  const cases: PersonalAiScenarioMatrix["cases"][number][] = [];
  for (const usageProfile of resolved.usageProfiles) {
    for (const hosting of resolved.hostingScenarios) {
      cases.push(buildScenarioCase(input, usageProfile, hosting, resolved.architecture, resolved.measuredEnergy));
    }
  }
  return cases;
}

function matrixReferences(
  cases: PersonalAiScenarioMatrix["cases"],
  hostingScenarios: readonly ScenarioHostingAssumption[],
  nativeReasoningSetting: PersonalAiScenarioParams["nativeReasoningSetting"],
): readonly string[] {
  return [...new Set([
    ...cases.flatMap((item) => [item.architectures.low?.source, item.architectures.central?.source, item.architectures.high?.source]
      .filter((source): source is string => Boolean(source))),
    ...hostingScenarios.map((scenario) => scenario.source).filter((source): source is string => Boolean(source)),
    ...(nativeReasoningSetting ? [nativeReasoningSetting.source] : []),
  ])];
}

function matrixLimits(
  unresolved: ReturnType<typeof resolveScenarioMatrixInputs>["unresolvedArchitectureReference"],
): readonly string[] {
  return [
    "Le DAG officiel EcoLogits est le seul calcul physique des cas architecture/référence; le scénario générique historique reste le recours final.",
    "Les valeurs low/central/high sont des scénarios de sensibilité, jamais des intervalles de confiance statistique.",
    "Les facteurs régionaux et capacités hydriques manquants restent NA; aucune région américaine n'est ajoutée par défaut.",
    ...(unresolved?.evidence === "CONFLICTING_SOURCES" ? unresolved.limitations : []),
  ];
}

export function estimatePersonalAiScenarioMatrix(params: PersonalAiScenarioParams): PersonalAiScenarioMatrix {
  const { input } = params;
  const resolved = resolveScenarioMatrixInputs(params);
  const cases = buildScenarioCases(input, resolved);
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
      usageProfiles: structuredClone(resolved.usageProfiles),
      hostingScenarios: structuredClone(resolved.hostingScenarios),
      architectureScenarios: structuredClone(resolved.architecture),
      comparableModelWeighting: "NONE_UNLESS_DOCUMENTED",
      outputCaseIds: cases.map((item) => `${item.usageProfile.id}:${item.hosting.id}`),
    },
    cases,
    references: matrixReferences(cases, resolved.hostingScenarios, params.nativeReasoningSetting),
    limits: matrixLimits(resolved.unresolvedArchitectureReference),
  };
}
