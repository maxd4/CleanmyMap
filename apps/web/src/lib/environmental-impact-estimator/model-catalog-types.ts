import type { AiModelSelectionDetails } from "./model-selection-types";
import type { AiModelDocumentedConfiguration, MultimodalCategory, ScientificConfidenceLevel } from "./scientific-registry";
import type { AiModelContextLimits } from "./ai-model-context-limits-types";

export type AiModelPublisher = "OpenAI" | "Anthropic" | "Mistral AI" | "Meta" | "BigScience" | "DeepSeek" | "Google" | "Alibaba" | "Moonshot AI" | "Z.ai" | "Microsoft" | "Other";

export type WeightsAvailability = "open_source" | "open_weights" | "proprietary";

export type ExecutionEnvironment = "cloud_api" | "local_device";

type ArchitectureType = "dense" | "moe" | "unreleased_proprietary";

export type AiModelArchitecture = {
  readonly type: ArchitectureType;
  /** Nombre total de paramètres en milliards (Billion) si documenté, ou null */
  readonly totalParametersBillion: number | null;
  /** Nombre de paramètres actifs par token en milliards (Billion) si documenté, ou null */
  readonly activeParametersBillion: number | null;
  /** Indique si le modèle est un modèle de raisonnement (reasoning / thinking model) */
  readonly isReasoningModel: boolean; /** Exact documented shape for cache-aware estimation, when available. */
  readonly cacheEnergyArchitecture?: Readonly<{ layers: number; modelDimension: number; queryHeads: number; kvHeads: number; headDimension: number; attentionMechanism: "MHA" | "GQA" | "MQA"; source: string; sourceVersion?: string; reviewedOn?: string; contextLengthTokens?: number; maxInputTokens?: number | null; maxOutputTokens?: number | null; weightPrecisionBits?: number | null; kvPrecisionBits?: number | null }>;
  readonly documentedConfiguration?: AiModelDocumentedConfiguration;
};

export type AiModelHoster = {
  readonly id: string;
  readonly name: string;
  readonly defaultRegion?: string;
  readonly defaultPue?: number;
  readonly isSelfHosted?: boolean;
};

export type AiModelRecord = {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly publisher: AiModelPublisher;
  readonly supportedModalities: readonly MultimodalCategory[];
  readonly weightsAvailability: WeightsAvailability;
  readonly license: string;
  readonly architecture: AiModelArchitecture;
  /** Exact upstream EcoLogits identity for reference lookup; does not replace the stable CMM ID. */
  readonly ecologitsReference?: {
    readonly provider: "openai" | "mistralai" | "huggingface_hub";
    readonly name: string;
    /** Family-only references may expose ranges/warnings, never usable scalar architecture. */
    readonly exactVersion: boolean;
  };
  readonly possibleHosters: readonly AiModelHoster[];
  readonly verifiableSources: readonly string[];
  readonly notes?: string;
};

export type AiModelArchitectureReference = (
  | {
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "ECOLOGITS_REFERENCE";
      readonly ecologitsReference: { readonly provider: string; readonly name: string; readonly exactVersion?: true }; readonly contextLimits?: AiModelContextLimits;
      readonly supersededHypothesis?: Readonly<{ source: string; scenarios: Readonly<Record<"low" | "central" | "high", { readonly active: number; readonly total: number }>>; limitations: readonly string[] }>;
    }
  | {
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "EXTERNAL_DOCUMENTED"; readonly contextLimits?: AiModelContextLimits;
      readonly version?: string;
      readonly reviewedOn?: string;
      readonly confidence?: ScientificConfidenceLevel;
      readonly architecture: { readonly type: "dense" | "moe"; readonly active: number; readonly total: number };
      readonly configuration?: AiModelDocumentedConfiguration;
      readonly source: string;
      readonly sourceUrls?: readonly string[];
      readonly limitations: readonly string[];
    }
  | {
      /** CleanMyMap sensitivity hypotheses; never an assertion about provider architecture. */
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "CMM_HYPOTHESIS";
      readonly contextLimits?: never;
      readonly source: string;
      readonly sourceUrls: readonly string[];
      readonly reviewedOn: string;
      readonly confidence: ScientificConfidenceLevel;
      readonly comparability: string;
      readonly criteria: readonly string[];
      readonly limitations: readonly string[];
      readonly scenarios: Readonly<Record<"low" | "central" | "high", {
        readonly active: number;
        readonly total: number;
      }>>;
    }
  | {
      /** Published asymmetric active counts; the simulator consumes output-token counts. */
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "EXTERNAL_DOCUMENTED_ASYMMETRIC"; readonly contextLimits?: AiModelContextLimits;
      readonly version?: string;
      readonly reviewedOn?: string;
      readonly confidence?: ScientificConfidenceLevel;
      readonly architecture: { readonly type: "asymmetric"; readonly inputActive: number; readonly outputActive: number; readonly total: number };
      readonly configuration?: AiModelDocumentedConfiguration;
      readonly source: string;
      readonly sourceUrls?: readonly string[];
      readonly limitations: readonly string[];
    }
  | {
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "CONFLICTING_SOURCES";
      readonly contextLimits?: never;
      readonly source: string;
      readonly limitations: readonly string[];
    }
  | {
      /** Selectable identity only; no architecture or EcoLogits match is asserted. */
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "SELECTION_ONLY"; readonly contextLimits?: AiModelContextLimits;
      readonly source: string;
      readonly limitations: readonly string[];
    }
) & { readonly selectionDetails?: AiModelSelectionDetails };

export type AiModelSelection = { readonly id: string; readonly name: string; readonly publisher: string; readonly version: string; readonly selectionDetails?: AiModelSelectionDetails };
