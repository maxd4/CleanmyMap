import { findAiModelSelection, type AiModelArchitectureScenario, type AiModelRecord, type ExecutionEnvironment } from "./model-catalog";
import { ECOLOGITS_METADATA, type EcologitsImpactsResult } from "./ecologits-adapter";
import { buildTraceEquations, buildTraceFactors, buildTraceIndicators, resolveTraceMethod, resolveTraceQualification } from "./personal-ai-trace";
import type { EnvironmentalDataQualityDiagnostic } from "./scientific-registry";
import type {
  AccountingRegion,
  AiFootprintScientificTrace,
  EnergyScenario,
  ModalityEstimate,
  PersonalAiFootprintEstimate,
  PersonalAiFootprintInput,
} from "./personal-ai-estimator.types";

function buildArchitectureTrace(
  modelRecord: AiModelRecord | undefined,
  architecture: AiModelArchitectureScenario | undefined,
): AiFootprintScientificTrace["architecture"] {
  return {
    type: modelRecord?.architecture.type ?? null,
    isReasoningModel: modelRecord?.architecture.isReasoningModel ?? null,
    ...buildArchitectureEvidenceTrace(architecture),
  };
}

function buildArchitectureEvidenceTrace(
  architecture: AiModelArchitectureScenario | undefined,
): Pick<AiFootprintScientificTrace["architecture"], "evidence" | "activeParametersBillion" | "totalParametersBillion" | "source" | "sourceUrls" | "reviewedOn" | "confidence" | "notes"> {
  return {
    evidence: architecture?.evidence ?? null,
    activeParametersBillion: architecture?.activeParametersBillion ?? null,
    totalParametersBillion: architecture?.totalParametersBillion ?? null,
    source: architecture?.source ?? null,
    sourceUrls: architecture?.sourceUrls ?? [],
    reviewedOn: architecture?.reviewedOn ?? null,
    confidence: architecture?.confidence ?? null,
    notes: architecture?.notes ?? [],
  };
}

function buildTraceMeasurementDetails(input: PersonalAiFootprintInput) {
  return {
    measuredEnergyKwh: input.energyMeasurement?.kwh ?? input.measuredEnergyKwh ?? null,
    measurementBoundary: input.energyMeasurement?.boundary ?? null,
    measurementEvidence: input.energyMeasurement?.evidence ?? null,
    localWatts: input.localPower?.watts ?? null,
    localIdleWatts: input.localPower?.idleWatts ?? null,
    localDurationSeconds: input.localPower?.durationSeconds ?? null,
    durationSeconds: input.measuredDurationSeconds ?? null,
  };
}

function buildTraceDeploymentDetails(
  input: PersonalAiFootprintInput,
  ecologitsTrace?: EcologitsImpactsResult["calculationTrace"],
) {
  return {
    batchSize: ecologitsTrace?.deployment.batchSize ?? input.batchSize ?? null,
    quantizationBits: ecologitsTrace?.deployment.quantizationBits ?? null,
    gpuMemoryGb: ecologitsTrace?.deployment.gpuMemoryGb ?? null,
    tokensPerSecond: ecologitsTrace?.deployment.tokensPerSecond ?? input.tps ?? null,
    timeToFirstTokenSeconds: ecologitsTrace?.deployment.timeToFirstTokenSeconds ?? input.ttftSeconds ?? null,
  };
}

function buildTraceUsage(input: PersonalAiFootprintInput, scenario: EnergyScenario, activityCount: number | null): AiFootprintScientificTrace["usage"] {
  const usage = input.textUsage;
  const inputTokens = usage?.inputTokens;
  const cachedTokens = usage?.cachedTokens;
  return {
    totalTokens: usage?.totalTokens ?? activityCount,
    inputTokens: inputTokens ?? null,
    outputTokens: usage?.outputTokens ?? null,
    cachedInputTokens: cachedTokens ?? null,
    uncachedInputTokens: typeof inputTokens === "number" && typeof cachedTokens === "number" ? inputTokens - cachedTokens : null,
    reasoningTokensIncludedInOutput: usage?.reasoningTokensIncluded ?? null,
    granularity: usage?.granularity ?? null,
    requestCount: input.requestCount ?? null,
    energyScenario: scenario,
    aggregation: null,
  };
}

function buildTraceInfrastructure(
  input: PersonalAiFootprintInput,
  executionEnvironment: ExecutionEnvironment,
  region: AccountingRegion,
  pue: number,
  totals: PersonalAiFootprintEstimate["physicalTotals"],
  ecologitsTrace?: EcologitsImpactsResult["calculationTrace"],
): AiFootprintScientificTrace["infrastructure"] {
  return {
    executionEnvironment,
    region,
    pue,
    pueApplied: executionEnvironment === "cloud_api" && totals.itEnergyKwh !== null && totals.facilityEnergyKwh !== null,
    datacenterWueLitersPerKwhIt: input.datacenterWue ?? null,
    ...buildTraceMeasurementDetails(input),
    ...buildTraceDeploymentDetails(input, ecologitsTrace),
  };
}

function resolveAvailableArchitecture(
  modelRecord: AiModelRecord | undefined,
  architectureScenario: AiModelArchitectureScenario | undefined,
  availableArchitectureScenario: AiModelArchitectureScenario | undefined,
): AiModelArchitectureScenario | undefined {
  if (architectureScenario) return architectureScenario;
  if (availableArchitectureScenario) return availableArchitectureScenario;
  if (!modelRecord || typeof modelRecord.architecture.activeParametersBillion !== "number" || typeof modelRecord.architecture.totalParametersBillion !== "number") return undefined;
  return {
    activeParametersBillion: modelRecord.architecture.activeParametersBillion,
    totalParametersBillion: modelRecord.architecture.totalParametersBillion,
    evidence: "EXTERNAL_DOCUMENTED",
    source: modelRecord.verifiableSources[0] ?? "catalogue historique CleanMyMap",
    notes: [],
  };
}

function buildAvailableArchitectureTrace(architecture: AiModelArchitectureScenario | undefined) {
  if (!architecture) return null;
  return {
    evidence: architecture.evidence,
    activeParametersBillion: architecture.activeParametersBillion,
    totalParametersBillion: architecture.totalParametersBillion,
    source: architecture.source,
    sourceUrls: architecture.sourceUrls ?? [],
    reviewedOn: architecture.reviewedOn ?? null,
    confidence: architecture.confidence ?? null,
    notes: architecture.notes,
  };
}

function buildPhysicalEngine(
  usedOfficialEcologitsFormula: boolean,
  method: AiFootprintScientificTrace["method"],
): AiFootprintScientificTrace["physicalEngine"] {
  const id = usedOfficialEcologitsFormula
    ? "ecologits-official-dag"
    : method === "GENERIC_FALLBACK" ? "cleanmymap-historical-fallback" : "none";
  return {
    id,
    packageVersion: usedOfficialEcologitsFormula ? ECOLOGITS_METADATA.version : null,
    coreVersion: usedOfficialEcologitsFormula ? ECOLOGITS_METADATA.coreVersion : null,
    sourceCommit: usedOfficialEcologitsFormula ? ECOLOGITS_METADATA.sourceCommit : null,
  };
}

function buildTraceLimits(usedOfficialEcologitsFormula: boolean, method: AiFootprintScientificTrace["method"], qualification: AiFootprintScientificTrace["qualification"]) {
  return [
    "Cette trace décrit uniquement la chaîne d'empreinte environnementale IA; elle ne contient aucune hypothèse de collecte.",
    "Les valeurs nulles sont indisponibles physiquement, jamais des zéros.",
    ...(usedOfficialEcologitsFormula ? ["Le DAG officiel EcoLogits calcule les impacts physiques de l'inférence; les tokens d'entrée, cache et raisonnement sont consignés comme données de qualification et ne deviennent pas des multiplicateurs non documentés."] : []),
    ...(method === "GENERIC_FALLBACK" ? ["Les facteurs génériques CleanMyMap ne sont pas des paramètres EcoLogits et ne décrivent pas une architecture de modèle."] : []),
    ...(qualification === "PROXY" ? ["Cette sortie est une sensibilité hypothétique et non un intervalle de confiance statistique."] : []),
  ];
}

export function buildScientificTrace(params: {
  readonly input: PersonalAiFootprintInput;
  readonly scenario: EnergyScenario;
  readonly region: AccountingRegion;
  readonly executionEnv: ExecutionEnvironment;
  readonly pue: number;
  readonly modelRecord?: AiModelRecord;
  readonly architectureScenario?: AiModelArchitectureScenario;
  readonly availableArchitectureScenario?: AiModelArchitectureScenario;
  readonly textDiagnostic: EnvironmentalDataQualityDiagnostic;
  readonly totals: PersonalAiFootprintEstimate["physicalTotals"];
  readonly textModality: ModalityEstimate;
  readonly usedOfficialEcologitsFormula: boolean;
  readonly ecologitsCalculationTrace?: EcologitsImpactsResult["calculationTrace"];
}): AiFootprintScientificTrace {
  const { input, scenario, region, executionEnv, pue, modelRecord, architectureScenario, availableArchitectureScenario, textDiagnostic, totals, textModality, usedOfficialEcologitsFormula, ecologitsCalculationTrace } = params;
  const method = resolveTraceMethod({ textDiagnostic, usedOfficialEcologitsFormula, architectureScenario, totals });
  const qualification = resolveTraceQualification(textDiagnostic);
  const modelSelection = findAiModelSelection(input.modelId);
  const architectureAvailable = resolveAvailableArchitecture(modelRecord, architectureScenario, availableArchitectureScenario);
  const architectureUsed = usedOfficialEcologitsFormula ? architectureAvailable : undefined;
  const appliedFactors = buildTraceFactors({ input, scenario, region, method, activityCount: textModality.activityCount, totals, ecologitsCalculationTrace });
  const indicatorIds = ["itEnergyKwh", "facilityEnergyKwh", "localWallEnergyKwh", "localIncrementalEnergyKwh", "operationalKgCo2e", "embodiedKgCo2e", "partialLcaKgCo2e", "directWaterLiters", "indirectWaterLiters", "totalWaterLiters", "primaryEnergyMj", "abioticDepletionKgSbEq"];
  const equations = buildTraceEquations(method, indicatorIds);
  const scientificTrace: AiFootprintScientificTrace = {
    schemaVersion: "ai-footprint-calculation-trace-v1",
    chain: "AI_ENVIRONMENTAL_FOOTPRINT",
    method,
    qualification,
    estimator: { id: "personal-ai-estimator", version: "personal-ai-estimator-2026.11-v4" },
    physicalEngine: buildPhysicalEngine(usedOfficialEcologitsFormula, method),
    model: {
      id: input.modelId ?? null,
      name: modelRecord?.name ?? modelSelection?.name ?? null,
      publisher: modelRecord?.publisher ?? modelSelection?.publisher ?? null,
      version: modelRecord?.version ?? modelSelection?.version ?? null,
    },
    architecture: buildArchitectureTrace(modelRecord, architectureUsed),
    availableArchitecture: buildAvailableArchitectureTrace(architectureAvailable),
    usage: buildTraceUsage(input, scenario, textModality.activityCount),
    infrastructure: buildTraceInfrastructure(input, executionEnv, region, pue, totals, ecologitsCalculationTrace),
    factors: appliedFactors,
    equations,
    indicators: buildTraceIndicators(totals, method, qualification, appliedFactors),
    scenario: { id: scenario, interpretation: "SENSITIVITY_NOT_CONFIDENCE_INTERVAL", alternatives: ["low", "central", "high"] },
    limits: buildTraceLimits(usedOfficialEcologitsFormula, method, qualification),
  };
  return scientificTrace;
}
