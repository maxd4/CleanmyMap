import type { AiModelPublisher, AiModelArchitectureScenario, ExecutionEnvironment, WeightsAvailability } from "./model-catalog";
import type { EcologitsUsageGranularity } from "./ecologits-adapter";
import type { AccountingScopeType, EnvironmentalDataQualityDiagnostic, MultimodalCategory, ScientificFactorRegion } from "./scientific-registry";
import type { AiEnergyBoundary, AiEnergyEvidence } from "./ai-cleanwalk-science";

export type EnergyScenario = "low" | "central" | "high";
export type AccountingRegion = ScientificFactorRegion;

export type PersonalAiFootprintInput = {
  periodLabel?: string;
  modelId?: string | null;
  executionEnvironment?: ExecutionEnvironment;
  hosterOperator?: string | null;
  textUsage?: {
    totalTokens?: number | null;
    inputTokens?: number | null;
    outputTokens?: number | null;
    cachedTokens?: number | null;
    reasoningTokensIncluded?: number | null;
    /** Granularité de la donnée : seuls les tokens d'une requête identifiée peuvent alimenter EcoLogits. */
    granularity?: EcologitsUsageGranularity;
  };
  imageUsage?: { imageCount?: number | null };
  audioUsage?: { durationMinutes?: number | null; requestCount?: number | null };
  videoUsage?: { durationSeconds?: number | null; generationCount?: number | null };
  requestCount?: number | null;
  measuredDurationSeconds?: number | null;
  tps?: number | null;
  ttftSeconds?: number | null;
  batchSize?: number | null;
  measuredEnergyKwh?: number | null;
  energyMeasurement?: { kwh: number; boundary: AiEnergyBoundary; evidence: AiEnergyEvidence };
  localPower?: { watts: number; durationSeconds: number; idleWatts?: number };
  datacenterWue?: number | null;
  marketBasedDeclaration?: { claimedKgCo2ePerKwh?: number | null; providerCertificateNote?: string };
  energyScenario?: "low" | "central" | "high";
  region?: ScientificFactorRegion;
  /** Opt-in factor version. Omitting it preserves the historical regional default. */
  electricityFactorId?: string;
  pue?: number;
  /** Source-qualified internal scenario; never populated from an untrusted declaration. */
  architectureScenario?: AiModelArchitectureScenario;
  /** Prevent automatic reference selection for a central value with no qualified architecture. */
  architectureResolutionMode?: "AUTO" | "GENERIC_FALLBACK";
};

export type ModalityEstimate = {
  category: MultimodalCategory;
  hasSourcedPhysicalMethod: boolean;
  activityCount: number | null;
  activityUnit: string;
  energyKwh: number | null;
  operationalKgCo2e: number | null;
  indirectWaterLiters: number | null;
  partialLcaKgCo2e: number | null;
  qualityDiagnostic: EnvironmentalDataQualityDiagnostic;
  methodologyNote: string;
};

/** Unrounded source amounts reserved for pedagogical reference comparisons; never physical output. */
export type PersonalAiEducationalComparisonAmounts = Readonly<{
  residentialElectricityKwh: number | null;
  consumptionCarbonKgCo2e: number | null;
  waterLiters: number | null;
  waterDirectLiters: number | null;
  waterIndirectLiters: number | null;
}>;

export type PersonalAiFootprintEstimate = {
  referenceSensitivity?: { qualification: "GEOMETRIC_SENSITIVITY_NOT_CONFIDENCE_INTERVAL";
    lower: Readonly<Record<string, number | null>>; upper: Readonly<Record<string, number | null>> };
  physicalRefinement?: { status: "APPLIED" | "UNAVAILABLE" | "MEASUREMENT_PRIORITY"; reasons: readonly string[];
    components?: Readonly<Record<string, number>>; memory?: { scenarioBatchFits: boolean | null; estimatedMeanScenarioBatchFits: boolean } };
  /** Financial comparison, independent of the environmental calculation. */
  apiEquivalent?: import("./ai-api-equivalent").ApiEquivalent;
  accountingScope: AccountingScopeType;
  version: string;
  generatedAt: string;
  scenario: "low" | "central" | "high";
  region: ScientificFactorRegion;
  pue: number;
  pueApplied: boolean;
  dataQuality: EnvironmentalDataQualityDiagnostic;
  executionEnvironment: ExecutionEnvironment;
  modelDetails?: {
    id: string;
    name: string;
    publisher: AiModelPublisher;
    hoster: string;
    weightsAvailability: WeightsAvailability;
    architectureType: string;
    totalParametersBillion: number | null;
    activeParametersBillion: number | null;
    isReasoningModel: boolean;
  };
  modalities: { text: ModalityEstimate; image: ModalityEstimate; audio: ModalityEstimate; video: ModalityEstimate };
  educationalComparisonAmounts: PersonalAiEducationalComparisonAmounts;
  physicalTotals: {
    itEnergyKwh: number | null;
    facilityEnergyKwh: number | null;
    localWallEnergyKwh?: number | null;
    localIncrementalEnergyKwh?: number | null;
    operationalKgCo2e: number | null;
    directWaterLiters: number | null;
    indirectWaterLiters: number | null;
    totalWaterLiters: number | null;
    embodiedKgCo2e: number | null;
    partialLcaKgCo2e: number | null;
    primaryEnergyMj?: number | null;
    abioticDepletionKgSbEq?: number | null;
  };
  marketBasedDisclosure?: { isReported: boolean; claimedKgCo2e: number | null; note: string };
  modalityCoverage: {
    status: "NONE" | "TEXT_ONLY" | "PARTIAL_MULTIMODAL";
    calculableModalities: MultimodalCategory[];
    nonCalculableDeclaredModalities: MultimodalCategory[];
    coversAllDeclaredActivity: boolean;
  };
  antiDoubleCountingCompliance: {
    status: "VERIFIED" | "PARTIAL" | "UNPROVEN";
    compliant: boolean;
    verifiedRules: string[];
    notApplicableRules: string[];
    unverifiableLimits: string[];
    ruleEvaluations: Array<{ id: string; status: "ENFORCED" | "NOT_APPLICABLE" | "UNVERIFIABLE_EXTERNAL"; reason: string }>;
  };
  methodologyTrace: { formula: string; sources: readonly string[]; date: string; version: string; limitations: readonly string[] };
  scientificTrace: AiFootprintScientificTrace;
  methodologyNotes: string[];
};

export type AiFootprintScientificTrace = {
  readonly schemaVersion: "ai-footprint-calculation-trace-v1";
  readonly chain: "AI_ENVIRONMENTAL_FOOTPRINT";
  readonly tokenAllocation?: { readonly input: import("./personal-ai-token-percentages").PersonalAiTokenAllocation;
    readonly derived: readonly ("total" | "processed" | "read" | "output")[] };
  readonly method: "MEASURED" | "ECOLOGITS_DOCUMENTED_ARCHITECTURE" | "ECOLOGITS_ESTIMATED_ARCHITECTURE" | "ECOLOGITS_GEOMETRIC_SENSITIVITY" | "CLEANMYMAP_EQUIVALENCE" | "CLEANMYMAP_CACHE_HYBRID" | "GENERIC_FALLBACK" | "AGGREGATED_MIXED" | "UNAVAILABLE";
  readonly qualification: "OBSERVED" | "DECLARED" | "DERIVED" | "ASSUMPTION" | "PROXY" | "NA" | "MIXED";
  readonly estimator: { readonly id: "personal-ai-estimator"; readonly version: string };
  readonly physicalEngine: { readonly id: "ecologits-official-dag" | "cleanmymap-cache-hybrid" | "cleanmymap-historical-fallback" | "mixed-per-request" | "none"; readonly packageVersion: string | null; readonly coreVersion: string | null; readonly sourceCommit: string | null };
  readonly model: { readonly id: string | null; readonly name: string | null; readonly publisher: string | null; readonly version: string | null };
  readonly architecture: { readonly type: string | null; readonly isReasoningModel: boolean | null; readonly evidence: string | null; readonly activeParametersBillion: number | null; readonly totalParametersBillion: number | null; readonly source: string | null; readonly sourceUrls: readonly string[]; readonly reviewedOn: string | null; readonly confidence: string | null; readonly notes: readonly string[] };
  readonly availableArchitecture: { readonly evidence: string | null; readonly activeParametersBillion: number | null; readonly totalParametersBillion: number | null; readonly source: string | null; readonly sourceUrls: readonly string[]; readonly reviewedOn: string | null; readonly confidence: string | null; readonly notes: readonly string[] } | null;
  readonly usage: { readonly totalTokens: number | null; readonly inputTokens: number | null; readonly outputTokens: number | null; readonly cachedInputTokens: number | null; readonly uncachedInputTokens: number | null; readonly reasoningTokensIncludedInOutput: number | null; readonly granularity: EcologitsUsageGranularity | null; readonly requestCount: number | null; readonly energyScenario: EnergyScenario; readonly aggregation: { readonly qualification: "OBSERVED" | "ASSUMPTION" | null; readonly totalTokens: number; readonly inputTokens: number; readonly outputTokens: number; readonly cachedInputTokens: number | null; readonly reasoningTokensIncludedInOutput: number | null; readonly requestProfiles: readonly { readonly count: number; readonly inputTokens: number; readonly outputTokens: number; readonly cachedTokens?: number; readonly reasoningTokensIncluded?: number }[] } | null };
  readonly infrastructure: { readonly executionEnvironment: ExecutionEnvironment | "MIXED"; readonly region: ScientificFactorRegion; readonly pue: number | null; readonly pueApplied: boolean; readonly datacenterWueLitersPerKwhIt: number | null; readonly measuredEnergyKwh: number | null; readonly measurementBoundary: string | null; readonly measurementEvidence: string | null; readonly localWatts: number | null; readonly localIdleWatts: number | null; readonly localDurationSeconds: number | null; readonly batchSize: number | null; readonly quantizationBits: number | null; readonly gpuMemoryGb: number | null; readonly tokensPerSecond: number | null; readonly timeToFirstTokenSeconds: number | null; readonly durationSeconds: number | null };
  readonly factors: readonly { readonly id: string; readonly version: string; readonly value: number | null; readonly unit: string; readonly source: string; readonly sourceUrls: readonly string[]; readonly proofStatus: string; readonly role: string; readonly appliedToIndicators: readonly string[] }[];
  readonly equations: readonly { readonly id: string; readonly expression: string; readonly indicators: readonly string[] }[];
  readonly indicators: Readonly<Record<string, { readonly value: number | null; readonly unit: string; readonly method: AiFootprintScientificTrace["method"] | "UNAVAILABLE"; readonly attemptedMethod: AiFootprintScientificTrace["method"]; readonly qualification: AiFootprintScientificTrace["qualification"]; readonly factorIds: readonly string[] }>>;
  readonly profileCalculations?: readonly { readonly count: number; readonly method: AiFootprintScientificTrace["method"]; readonly qualification: AiFootprintScientificTrace["qualification"]; readonly physicalEngine: AiFootprintScientificTrace["physicalEngine"]; readonly architecture: AiFootprintScientificTrace["architecture"]; readonly availableArchitecture: AiFootprintScientificTrace["availableArchitecture"]; readonly infrastructure: AiFootprintScientificTrace["infrastructure"]; readonly factors: AiFootprintScientificTrace["factors"]; readonly indicators: AiFootprintScientificTrace["indicators"] }[];
  /** Endpoint evidence for a derived sensitivity point. Shared factors are in the parent trace. */
  readonly sensitivityEndpoints?: {
    readonly lower: AiSensitivityEndpointTrace;
    readonly upper: AiSensitivityEndpointTrace;
  };
  readonly scenario: { readonly id: EnergyScenario; readonly interpretation: "SENSITIVITY_NOT_CONFIDENCE_INTERVAL"; readonly alternatives: readonly EnergyScenario[] };
  readonly limits: readonly string[];
};

export type AiSensitivityEndpointTrace = Pick<AiFootprintScientificTrace,
  "method" | "qualification" | "physicalEngine" | "architecture" | "factors" | "equations" | "indicators">;
