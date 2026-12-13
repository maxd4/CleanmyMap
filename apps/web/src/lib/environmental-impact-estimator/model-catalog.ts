import type { MultimodalCategory, ScientificConfidenceLevel } from "./scientific-registry";

/**
 * Catalogue canonique des modèles d'IA pour l'estimateur personnel d'empreinte environnementale.
 *
 * Invariants majeurs :
 * 1. Séparation stricte de l'éditeur (publisher) et de l'hébergeur effectif (hoster).
 *    Ne JAMAIS déduire l'hébergeur de l'éditeur (ex: Llama est édité par Meta mais hébergé sur AWS/Together/local).
 * 2. Séparation stricte des axes : exécution cloud/locale, disponibilité des poids (open/propriétaire), opérateur.
 * 3. Les niveaux de raisonnement sont des tokens de raisonnement (reasoning tokens),
 *    pas des multiplicateurs énergétiques arbitraires.
 */

export type AiModelPublisher = "OpenAI" | "Anthropic" | "Mistral AI" | "Meta" | "BigScience" | "DeepSeek" | "Google" | "Alibaba" | "Moonshot AI" | "Z.ai" | "Microsoft" | "Other";

export type WeightsAvailability = "open_source" | "open_weights" | "proprietary";

export type ExecutionEnvironment = "cloud_api" | "local_device";

type ArchitectureType = "dense" | "moe" | "unreleased_proprietary";

export type AiModelAttentionArchitecture = "MHA" | "GQA" | "MQA" | "MLA" | "SLIDING_WINDOW" | "LOCAL_GLOBAL_HYBRID" | "SPARSE" | "COMPRESSED" | "LINEAR" | "UNKNOWN";

/** Versioned public configuration evidence. Only global MHA/GQA/MQA enters the current cache-energy equations. */
export type AiModelDocumentedConfiguration = Readonly<{
  attention: AiModelAttentionArchitecture;
  layers: number | null;
  modelDimension: number | null;
  queryHeads: number | null;
  kvHeads: number | null;
  headDimension: number | null;
  kvCacheDimension: number | null;
  contextLengthTokens: number | null;
  weightPrecisionBits: number | null;
  kvPrecisionBits: number | null;
  expertCount: number | null;
  activeExperts: number | null;
  layerPattern?: readonly string[];
  sourceVersion: string;
  reviewedOn: string;
  confidence: ScientificConfidenceLevel;
  limitations: readonly string[];
}>;

export type AiModelArchitecture = {
  readonly type: ArchitectureType;
  /** Nombre total de paramètres en milliards (Billion) si documenté, ou null */
  readonly totalParametersBillion: number | null;
  /** Nombre de paramètres actifs par token en milliards (Billion) si documenté, ou null */
  readonly activeParametersBillion: number | null;
  /** Indique si le modèle est un modèle de raisonnement (reasoning / thinking model) */
  readonly isReasoningModel: boolean; /** Exact documented shape for cache-aware estimation, when available. */
  readonly cacheEnergyArchitecture?: Readonly<{ layers: number; modelDimension: number; queryHeads: number; kvHeads: number; headDimension: number; attentionMechanism: "MHA" | "GQA" | "MQA"; source: string; sourceVersion?: string; reviewedOn?: string; contextLengthTokens?: number; weightPrecisionBits?: number | null; kvPrecisionBits?: number | null }>;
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

export const STANDARD_HOSTERS = {
  OPENAI_DIRECT: {
    id: "openai",
    name: "OpenAI API",
    defaultRegion: "US",
    defaultPue: 1.15,
  },
  AZURE_OPENAI: {
    id: "azure",
    name: "Microsoft Azure",
    defaultRegion: "US",
    defaultPue: 1.18,
  },
  ANTHROPIC_DIRECT: {
    id: "anthropic",
    name: "Anthropic API",
    defaultRegion: "US",
    defaultPue: 1.15,
  },
  AWS_BEDROCK: {
    id: "aws_bedrock",
    name: "AWS Bedrock",
    defaultRegion: "US",
    defaultPue: 1.15,
  },
  GCP_VERTEX: {
    id: "gcp_vertex",
    name: "Google Cloud Vertex AI",
    defaultRegion: "US",
    defaultPue: 1.10,
  },
  GOOGLE_GEMINI_APPS: { id: "google_gemini_apps", name: "Google Gemini Apps service" },
  MISTRAL_DIRECT: {
    id: "mistral_plateforme",
    name: "Mistral La Plateforme",
    defaultRegion: "FR",
    defaultPue: 1.15,
  },
  SCALEWAY: {
    id: "scaleway",
    name: "Scaleway Elements",
    defaultRegion: "FR",
    defaultPue: 1.15,
  },
  DEEPSEEK_DIRECT: {
    id: "deepseek",
    name: "DeepSeek API",
    defaultRegion: "UNKNOWN",
    defaultPue: 1.15,
  },
  TOGETHER_AI: {
    id: "together_ai",
    name: "Together AI",
    defaultRegion: "US",
    defaultPue: 1.15,
  },
  GROQ: {
    id: "groq",
    name: "Groq Cloud (LPU)",
    defaultRegion: "US",
    defaultPue: 1.15,
  },
  LOCAL_SELF_HOSTED: {
    id: "local_self_hosted",
    name: "Machine locale / Serveur privé",
    defaultRegion: "UNKNOWN",
    defaultPue: 1.0,
    isSelfHosted: true,
  },
} as const satisfies Record<string, AiModelHoster>;

export const AI_MODEL_CATALOG: readonly AiModelRecord[] = [
  // 1. OPENAI
  {
    id: "openai/gpt-4o",
    name: "GPT-4o",
    version: "2024-08-06",
    publisher: "OpenAI",
    supportedModalities: ["text", "image", "audio"],
    weightsAvailability: "proprietary",
    license: "Proprietary Commercial",
    architecture: {
      type: "unreleased_proprietary",
      totalParametersBillion: null,
      activeParametersBillion: null,
      isReasoningModel: false,
    },
    ecologitsReference: { provider: "openai", name: "gpt-4o", exactVersion: false },
    possibleHosters: [STANDARD_HOSTERS.OPENAI_DIRECT, STANDARD_HOSTERS.AZURE_OPENAI],
    verifiableSources: [
      "https://openai.com/index/hello-gpt-4o/",
      "https://ecologits.ai",
    ],
    notes: "Modèle multimodal frontière d'OpenAI. Architecture exacte non publiée (statut ASSUMPTION/PROXY).",
  },
  {
    id: "openai/gpt-4o-mini",
    name: "GPT-4o mini",
    version: "2024-07-18",
    publisher: "OpenAI",
    supportedModalities: ["text", "image"],
    weightsAvailability: "proprietary",
    license: "Proprietary Commercial",
    architecture: {
      type: "unreleased_proprietary",
      totalParametersBillion: null,
      activeParametersBillion: null,
      isReasoningModel: false,
    },
    ecologitsReference: { provider: "openai", name: "gpt-4o-mini", exactVersion: false },
    possibleHosters: [STANDARD_HOSTERS.OPENAI_DIRECT, STANDARD_HOSTERS.AZURE_OPENAI],
    verifiableSources: [
      "https://openai.com/index/gpt-4o-mini-advancing-cost-efficient-intelligence/",
    ],
    notes: "Modèle compact optimisé pour le coût et la latence.",
  },
  {
    id: "openai/o1",
    name: "o1",
    version: "2024-12-17",
    publisher: "OpenAI",
    supportedModalities: ["text", "image"],
    weightsAvailability: "proprietary",
    license: "Proprietary Commercial",
    architecture: {
      type: "unreleased_proprietary",
      totalParametersBillion: null,
      activeParametersBillion: null,
      isReasoningModel: true,
    },
    ecologitsReference: { provider: "openai", name: "o1", exactVersion: false },
    possibleHosters: [STANDARD_HOSTERS.OPENAI_DIRECT, STANDARD_HOSTERS.AZURE_OPENAI],
    verifiableSources: [
      "https://openai.com/index/introducing-openai-o1/",
    ],
    notes: "Modèle de raisonnement. L'effort de réflexion est mesuré par les reasoning tokens générés.",
  },
  {
    id: "openai/o3-mini",
    name: "o3-mini",
    version: "2025-01-31",
    publisher: "OpenAI",
    supportedModalities: ["text"],
    weightsAvailability: "proprietary",
    license: "Proprietary Commercial",
    architecture: {
      type: "unreleased_proprietary",
      totalParametersBillion: null,
      activeParametersBillion: null,
      isReasoningModel: true,
    },
    ecologitsReference: { provider: "openai", name: "o3-mini", exactVersion: false },
    possibleHosters: [STANDARD_HOSTERS.OPENAI_DIRECT, STANDARD_HOSTERS.AZURE_OPENAI],
    verifiableSources: [
      "https://openai.com/index/openai-o3-mini/",
    ],
    notes: "Modèle de raisonnement compact orienté code et sciences.",
  },

  // 2. ANTHROPIC
  {
    id: "anthropic/claude-3-5-sonnet-20241022",
    name: "Claude 3.5 Sonnet",
    version: "20241022",
    publisher: "Anthropic",
    supportedModalities: ["text", "image"],
    weightsAvailability: "proprietary",
    license: "Proprietary Commercial",
    architecture: {
      type: "unreleased_proprietary",
      totalParametersBillion: null,
      activeParametersBillion: null,
      isReasoningModel: false,
    },
    possibleHosters: [
      STANDARD_HOSTERS.ANTHROPIC_DIRECT,
      STANDARD_HOSTERS.AWS_BEDROCK,
      STANDARD_HOSTERS.GCP_VERTEX,
    ],
    verifiableSources: [
      "https://www.anthropic.com/news/claude-3-5-sonnet",
    ],
    notes: "Modèle frontière Anthropic. Hébergeurs possibles : Anthropic, AWS Bedrock ou GCP Vertex AI.",
  },
  {
    id: "anthropic/claude-3-5-haiku-20241022",
    name: "Claude 3.5 Haiku",
    version: "20241022",
    publisher: "Anthropic",
    supportedModalities: ["text"],
    weightsAvailability: "proprietary",
    license: "Proprietary Commercial",
    architecture: {
      type: "unreleased_proprietary",
      totalParametersBillion: null,
      activeParametersBillion: null,
      isReasoningModel: false,
    },
    possibleHosters: [
      STANDARD_HOSTERS.ANTHROPIC_DIRECT,
      STANDARD_HOSTERS.AWS_BEDROCK,
      STANDARD_HOSTERS.GCP_VERTEX,
    ],
    verifiableSources: [
      "https://www.anthropic.com/news/claude-3-5-haiku",
    ],
  },

  // 3. MISTRAL AI
  {
    id: "mistralai/mistral-large-2407",
    name: "Mistral Large 2",
    version: "2407",
    publisher: "Mistral AI",
    supportedModalities: ["text"],
    weightsAvailability: "open_weights",
    license: "Mistral Research & Commercial License",
    architecture: {
      type: "dense",
      totalParametersBillion: 122.61,
      activeParametersBillion: 122.61,
      isReasoningModel: false,
    },
    ecologitsReference: { provider: "huggingface_hub", name: "mistralai/Mistral-Large-Instruct-2407", exactVersion: true },
    possibleHosters: [
      STANDARD_HOSTERS.MISTRAL_DIRECT,
      STANDARD_HOSTERS.AZURE_OPENAI,
      STANDARD_HOSTERS.SCALEWAY,
      STANDARD_HOSTERS.LOCAL_SELF_HOSTED,
    ],
    verifiableSources: [
      "https://mistral.ai/news/mistral-large-2407/",
    ],
    notes: "Architecture dense résolue depuis le référentiel EcoLogits exact.",
  },
  {
    id: "mistralai/mixtral-8x22b-instruct",
    name: "Mixtral 8x22B",
    version: "v0.1",
    publisher: "Mistral AI",
    supportedModalities: ["text"],
    weightsAvailability: "open_weights",
    license: "Apache-2.0",
    architecture: {
      type: "moe",
      totalParametersBillion: 140.6,
      activeParametersBillion: 39.1,
      isReasoningModel: false,
    },
    ecologitsReference: { provider: "huggingface_hub", name: "mistralai/Mixtral-8x22B-Instruct-v0.1", exactVersion: true },
    possibleHosters: [
      STANDARD_HOSTERS.MISTRAL_DIRECT,
      STANDARD_HOSTERS.SCALEWAY,
      STANDARD_HOSTERS.TOGETHER_AI,
      STANDARD_HOSTERS.LOCAL_SELF_HOSTED,
    ],
    verifiableSources: [
      "https://mistral.ai/news/mixtral-8x22b/",
    ],
    notes: "Architecture MoE résolue depuis le référentiel EcoLogits exact; paramètres actifs et totaux restent distincts.",
  },
  {
    id: "mistralai/mistral-small-2409",
    name: "Mistral Small",
    version: "2409",
    publisher: "Mistral AI",
    supportedModalities: ["text"],
    weightsAvailability: "open_weights",
    license: "Apache-2.0",
    architecture: {
      type: "dense",
      totalParametersBillion: 22,
      activeParametersBillion: 22,
      isReasoningModel: false,
    },
    possibleHosters: [
      STANDARD_HOSTERS.MISTRAL_DIRECT,
      STANDARD_HOSTERS.SCALEWAY,
      STANDARD_HOSTERS.LOCAL_SELF_HOSTED,
    ],
    verifiableSources: [
      "https://mistral.ai/news/mistral-small-2409/",
    ],
  },

  // 4. META
  { id: "bigscience/bloom", name: "BLOOM", version: "176B", publisher: "BigScience", supportedModalities: ["text"], weightsAvailability: "open_weights", license: "BigScience BLOOM RAIL 1.0", architecture: { type: "dense", totalParametersBillion: 176, activeParametersBillion: 176, isReasoningModel: false }, possibleHosters: [STANDARD_HOSTERS.LOCAL_SELF_HOSTED], verifiableSources: ["https://huggingface.co/bigscience/bloom"], notes: "Stable model identity; training evidence remains in training-impact.ts." },
  { id: "meta-llama/llama-3-8b-instruct", name: "Llama 3 8B Instruct", version: "3", publisher: "Meta", supportedModalities: ["text"], weightsAvailability: "open_weights", license: "Llama 3 Community License", architecture: { type: "dense", totalParametersBillion: 8, activeParametersBillion: 8, isReasoningModel: false }, possibleHosters: [STANDARD_HOSTERS.AWS_BEDROCK, STANDARD_HOSTERS.TOGETHER_AI, STANDARD_HOSTERS.LOCAL_SELF_HOSTED], verifiableSources: ["https://ai.meta.com/blog/meta-llama-3/"] },
  { id: "meta-llama/llama-3.2-3b-instruct", name: "Llama 3.2 3B Instruct", version: "3.2", publisher: "Meta", supportedModalities: ["text"], weightsAvailability: "open_weights", license: "Llama 3.2 Community License", architecture: { type: "dense", totalParametersBillion: 3, activeParametersBillion: 3, isReasoningModel: false }, possibleHosters: [STANDARD_HOSTERS.AWS_BEDROCK, STANDARD_HOSTERS.TOGETHER_AI, STANDARD_HOSTERS.LOCAL_SELF_HOSTED], verifiableSources: ["https://ai.meta.com/blog/meta-llama-3-2/"] },
  { id: "Qwen/Qwen2.5-Math-7B", name: "Qwen2.5-Math-7B", version: "2.5", publisher: "Alibaba", supportedModalities: ["text"], weightsAvailability: "open_weights", license: "Apache-2.0", architecture: { type: "dense", totalParametersBillion: null, activeParametersBillion: null, isReasoningModel: true }, possibleHosters: [STANDARD_HOSTERS.LOCAL_SELF_HOSTED], verifiableSources: ["https://huggingface.co/Qwen/Qwen2.5-Math-7B"] },
  { id: "deepseek-ai/deepseek-r1-distill-qwen-7b", name: "DeepSeek-R1-Distill-Qwen-7B", version: "2025-01-20", publisher: "DeepSeek", supportedModalities: ["text"], weightsAvailability: "open_weights", license: "Apache-2.0", architecture: { type: "dense", totalParametersBillion: null, activeParametersBillion: null, isReasoningModel: true }, possibleHosters: [STANDARD_HOSTERS.LOCAL_SELF_HOSTED, STANDARD_HOSTERS.TOGETHER_AI], verifiableSources: ["https://huggingface.co/deepseek-ai/DeepSeek-R1-Distill-Qwen-7B"], notes: "Stable identity for a distilled Qwen checkpoint; no training energy evidence is asserted." },
  { id: "google/gemini-apps-text", name: "Gemini Apps text serving", version: "median prompt, May 2025", publisher: "Google", supportedModalities: ["text"], weightsAvailability: "proprietary", license: "Proprietary service", architecture: { type: "unreleased_proprietary", totalParametersBillion: null, activeParametersBillion: null, isReasoningModel: false }, possibleHosters: [STANDARD_HOSTERS.GOOGLE_GEMINI_APPS], verifiableSources: ["https://gemini.google.com/"], notes: "Dated median serving identity; not an underlying model architecture claim." },
  {
    id: "meta-llama/llama-3.1-8b-instruct",
    name: "Llama 3.1 8B Instruct",
    version: "3.1",
    publisher: "Meta",
    supportedModalities: ["text"],
    weightsAvailability: "open_weights",
    license: "Llama 3.1 Community License",
    architecture: {
      type: "dense",
      totalParametersBillion: 8.03,
      activeParametersBillion: 8.03,
      isReasoningModel: false, cacheEnergyArchitecture: { layers: 32, modelDimension: 4096, queryHeads: 32, kvHeads: 8, headDimension: 128, attentionMechanism: "GQA", source: "https://huggingface.co/meta-llama/Meta-Llama-3.1-8B-Instruct/blob/main/config.json", sourceVersion: "Meta-Llama-3.1-8B-Instruct", reviewedOn: "2026-12-13", contextLengthTokens: 131072, weightPrecisionBits: 16, kvPrecisionBits: null },
    },
    ecologitsReference: { provider: "huggingface_hub", name: "meta-llama/Meta-Llama-3.1-8B-Instruct", exactVersion: true },
    possibleHosters: [
      STANDARD_HOSTERS.AWS_BEDROCK,
      STANDARD_HOSTERS.TOGETHER_AI,
      STANDARD_HOSTERS.GROQ,
      STANDARD_HOSTERS.LOCAL_SELF_HOSTED,
    ],
    verifiableSources: [
      "https://ai.meta.com/blog/meta-llama-3-1/",
    ],
    notes: "Modèle léger de 8B paramètres, déployable localement ou dans le cloud. Preuve pédagogique de pré-entraînement : meta-llama/llama-3.1-8b-instruct:pretraining.",
  },
  {
    id: "meta-llama/llama-3.1-70b-instruct",
    name: "Llama 3.1 70B Instruct",
    version: "3.1",
    publisher: "Meta",
    supportedModalities: ["text"],
    weightsAvailability: "open_weights",
    license: "Llama 3.1 Community License",
    architecture: {
      type: "dense",
      totalParametersBillion: 70.55,
      activeParametersBillion: 70.55,
      isReasoningModel: false, cacheEnergyArchitecture: { layers: 80, modelDimension: 8192, queryHeads: 64, kvHeads: 8, headDimension: 128, attentionMechanism: "GQA", source: "https://huggingface.co/meta-llama/Meta-Llama-3.1-70B-Instruct/blob/main/config.json", sourceVersion: "Meta-Llama-3.1-70B-Instruct", reviewedOn: "2026-12-13", contextLengthTokens: 131072, weightPrecisionBits: 16, kvPrecisionBits: null },
    },
    ecologitsReference: { provider: "huggingface_hub", name: "meta-llama/Meta-Llama-3.1-70B-Instruct", exactVersion: true },
    possibleHosters: [
      STANDARD_HOSTERS.AWS_BEDROCK,
      STANDARD_HOSTERS.AZURE_OPENAI,
      STANDARD_HOSTERS.TOGETHER_AI,
      STANDARD_HOSTERS.GROQ,
      STANDARD_HOSTERS.LOCAL_SELF_HOSTED,
    ],
    verifiableSources: [
      "https://ai.meta.com/blog/meta-llama-3-1/",
    ],
  },
  {
    id: "meta-llama/llama-3.1-405b-instruct",
    name: "Llama 3.1 405B Instruct",
    version: "3.1",
    publisher: "Meta",
    supportedModalities: ["text"],
    weightsAvailability: "open_weights",
    license: "Llama 3.1 Community License",
    architecture: {
      type: "dense",
      totalParametersBillion: 405.85,
      activeParametersBillion: 405.85,
      isReasoningModel: false, cacheEnergyArchitecture: { layers: 126, modelDimension: 16384, queryHeads: 128, kvHeads: 8, headDimension: 128, attentionMechanism: "GQA", source: "https://huggingface.co/meta-llama/Meta-Llama-3.1-405B-Instruct/blob/main/config.json", sourceVersion: "Meta-Llama-3.1-405B-Instruct", reviewedOn: "2026-12-13", contextLengthTokens: 131072, weightPrecisionBits: 16, kvPrecisionBits: null },
    },
    ecologitsReference: { provider: "huggingface_hub", name: "meta-llama/Meta-Llama-3.1-405B-Instruct", exactVersion: true },
    possibleHosters: [
      STANDARD_HOSTERS.AWS_BEDROCK,
      STANDARD_HOSTERS.AZURE_OPENAI,
      STANDARD_HOSTERS.TOGETHER_AI,
    ],
    verifiableSources: [
      "https://ai.meta.com/blog/meta-llama-3-1/",
    ],
    notes: "Modèle phare ouvert de 405 milliards de paramètres denses.",
  },

  // 5. DEEPSEEK
  {
    id: "deepseek-ai/deepseek-v3",
    name: "DeepSeek-V3",
    version: "2024-12",
    publisher: "DeepSeek",
    supportedModalities: ["text"],
    weightsAvailability: "open_weights",
    license: "MIT",
    architecture: {
      type: "moe",
      totalParametersBillion: 671,
      activeParametersBillion: 37,
      isReasoningModel: false,
      documentedConfiguration: { attention: "MLA", layers: 61, modelDimension: 7168, queryHeads: 128, kvHeads: null, headDimension: null, kvCacheDimension: 576, contextLengthTokens: 128000, weightPrecisionBits: 16, kvPrecisionBits: null, expertCount: 256, activeExperts: 8, sourceVersion: "DeepSeek-V3", reviewedOn: "2026-12-13", confidence: "HIGH", limitations: ["MLA uses a 512-dimensional compressed KV latent plus 64 rotary key dimensions; this is not GQA and is not accepted by the current hybrid cache equations.", "The 128K context is the published serving limit; the source config records a 4K base position length with scaling."] },
    },
    possibleHosters: [
      STANDARD_HOSTERS.DEEPSEEK_DIRECT,
      STANDARD_HOSTERS.TOGETHER_AI,
      STANDARD_HOSTERS.LOCAL_SELF_HOSTED,
    ],
    verifiableSources: [
      "https://github.com/deepseek-ai/DeepSeek-V3",
    ],
    notes: "Architecture MoE : 671B au total, 37B actifs par token (Multi-head Latent Attention).",
  },
  {
    id: "deepseek-ai/deepseek-r1",
    name: "DeepSeek-R1",
    version: "2025-01",
    publisher: "DeepSeek",
    supportedModalities: ["text"],
    weightsAvailability: "open_weights",
    license: "MIT",
    architecture: {
      type: "moe",
      totalParametersBillion: 671,
      activeParametersBillion: 37,
      isReasoningModel: true,
      documentedConfiguration: { attention: "MLA", layers: 61, modelDimension: 7168, queryHeads: 128, kvHeads: null, headDimension: null, kvCacheDimension: 576, contextLengthTokens: 128000, weightPrecisionBits: 16, kvPrecisionBits: null, expertCount: 256, activeExperts: 8, sourceVersion: "DeepSeek-R1", reviewedOn: "2026-12-13", confidence: "HIGH", limitations: ["R1 reuses the DeepSeek-V3 base architecture; MLA latent caching is not GQA and remains outside current hybrid cache equations.", "The 128K context is the published serving limit; the source config records a 4K base position length with scaling."] },
    },
    possibleHosters: [
      STANDARD_HOSTERS.DEEPSEEK_DIRECT,
      STANDARD_HOSTERS.TOGETHER_AI,
      STANDARD_HOSTERS.LOCAL_SELF_HOSTED,
    ],
    verifiableSources: [
      "https://github.com/deepseek-ai/DeepSeek-R1",
    ],
    notes: "Modèle de raisonnement open-weights sous licence MIT. Génère des tokens de réflexion.",
  },

  // 6. GOOGLE
  {
    id: "google/gemini-1.5-pro",
    name: "Gemini 1.5 Pro",
    version: "002",
    publisher: "Google",
    supportedModalities: ["text", "image", "audio", "video"],
    weightsAvailability: "proprietary",
    license: "Proprietary Commercial",
    architecture: {
      type: "unreleased_proprietary",
      totalParametersBillion: null,
      activeParametersBillion: null,
      isReasoningModel: false,
    },
    possibleHosters: [STANDARD_HOSTERS.GCP_VERTEX],
    verifiableSources: [
      "https://blog.google/technology/ai/google-gemini-next-generation-model-february-2024/",
    ],
    notes: "Modèle multimodal natif à très long contexte (jusqu'à 2 millions de tokens).",
  },
  {
    id: "google/gemini-1.5-flash",
    name: "Gemini 1.5 Flash",
    version: "002",
    publisher: "Google",
    supportedModalities: ["text", "image", "audio", "video"],
    weightsAvailability: "proprietary",
    license: "Proprietary Commercial",
    architecture: {
      type: "unreleased_proprietary",
      totalParametersBillion: null,
      activeParametersBillion: null,
      isReasoningModel: false,
    },
    possibleHosters: [STANDARD_HOSTERS.GCP_VERTEX],
    verifiableSources: [
      "https://deepmind.google/technologies/gemini/flash/",
    ],
    notes: "Modèle haute vitesse et haute efficacité énergétique.",
  },

  // 7. QWEN (ALIBABA)
  {
    id: "qwen/qwen-2.5-72b-instruct",
    name: "Qwen 2.5 72B Instruct",
    version: "2.5",
    publisher: "Alibaba",
    supportedModalities: ["text"],
    weightsAvailability: "open_weights",
    license: "Apache-2.0",
    architecture: {
      type: "dense",
      totalParametersBillion: 72,
      activeParametersBillion: 72,
      isReasoningModel: false,
    },
    possibleHosters: [
      STANDARD_HOSTERS.TOGETHER_AI,
      STANDARD_HOSTERS.LOCAL_SELF_HOSTED,
    ],
    verifiableSources: [
      "https://qwenlm.github.io/blog/qwen2.5/",
    ],
  },
] as const;

export type AiModelArchitectureReference =
  | {
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "ECOLOGITS_REFERENCE";
      readonly ecologitsReference: { readonly provider: string; readonly name: string; readonly exactVersion?: true };
      readonly supersededHypothesis?: Readonly<{ source: string; scenarios: Readonly<Record<"low" | "central" | "high", { readonly active: number; readonly total: number }>>; limitations: readonly string[] }>;
    }
  | {
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "EXTERNAL_DOCUMENTED";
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
      readonly evidence: "EXTERNAL_DOCUMENTED_ASYMMETRIC";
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
      readonly source: string;
      readonly limitations: readonly string[];
    }
  | {
      /** Selectable identity only; no architecture or EcoLogits match is asserted. */
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "SELECTION_ONLY";
      readonly source: string;
      readonly limitations: readonly string[];
    };

export type AiModelArchitectureScenario = {
  readonly activeParametersBillion: number;
  readonly totalParametersBillion: number;
  readonly evidence: "ECOLOGITS_EXACT" | "EXTERNAL_DOCUMENTED" | "ECOLOGITS_ESTIMATE" | "CMM_HYPOTHESIS" | "VALIDATED_EQUIVALENCE";
  readonly source: string;
  readonly notes: readonly string[];
  readonly confidence?: ScientificConfidenceLevel;
  readonly sourceUrls?: readonly string[];
  readonly reviewedOn?: string;
};

export type AiAcceleratorProfile = Readonly<{
  id: string;
  name: string;
  version: string;
  reviewedOn: string;
  memoryBytesPerAccelerator: number | null;
  memoryKind: "HBM" | "HBM_PLUS_HOST_MEMORY";
  memoryUnit: "decimal_GB" | "binary_GiB";
  source: string;
  confidence: ScientificConfidenceLevel;
  domain: string;
  limitations: readonly string[];
}>;

/** Capacity references only. These profiles never supply or transfer energy coefficients. */
export const AI_ACCELERATOR_PROFILES: readonly AiAcceleratorProfile[] = [
  { id: "nvidia-a100-40gb", name: "NVIDIA A100 40 GB", version: "A100 40GB PCIe/SXM", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 40_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/a100/", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["40 GB is physical memory; usable capacity is lower after runtime allocations.", "A model-fit check also needs device count, weight precision, KV precision, batch and context."] },
  { id: "nvidia-a100-80gb", name: "NVIDIA A100 80 GB", version: "A100 80GB PCIe/SXM", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 80_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/a100/", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["40 GB is a separate SKU and is not interchangeable.", "Physical memory is not all available to model weights or KV cache."] },
  { id: "nvidia-h100-80gb", name: "NVIDIA H100 80 GB", version: "H100 SXM 80GB", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 80_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://docs.nvidia.com/reference-architectures/hgx-ai-factory-h100-h200-b200/components", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["SXM profile; other H100 form factors are separate SKUs.", "Does not establish a deployed server, GPU count or available memory."] },
  { id: "nvidia-h200-141gb", name: "NVIDIA H200 141 GB", version: "H200 SXM/NVL 141GB", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 141_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/h200/", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["SXM and NVL are separate form factors; 141 GB is device memory in either listed variant.", "Not an energy coefficient and not interchangeable with H100/Hopper coefficients."] },
  { id: "nvidia-gh200-96gb-hbm", name: "NVIDIA GH200 96 GB HBM", version: "GH200 Grace Hopper Superchip", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 96_000_000_000, memoryKind: "HBM_PLUS_HOST_MEMORY", memoryUnit: "decimal_GB", source: "https://www.nvidia.com/en-us/data-center/grace-hopper-superchip/", confidence: "HIGH", domain: "HBM plus unified CPU-memory system", limitations: ["HBM capacity is 96 GB; up to 480 GB LPDDR is distinct host memory and is not added as GPU HBM.", "The Vartziotis GH200 energy reference sizing remains unchanged; this profile only qualifies capacity metadata."] },
  { id: "nvidia-b200-180gb", name: "NVIDIA B200 180 GB", version: "B200 SXM", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 180_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://docs.nvidia.com/reference-architectures/hgx-ai-factory-h100-h200-b200/components", confidence: "HIGH", domain: "Physical GPU memory capacity", limitations: ["HGX B200 SXM variant; do not generalize to every Blackwell SKU.", "Blackwell has no inherited Hopper energy coefficients in CleanMyMap."] },
  { id: "google-tpu-v5p-95gib", name: "Google TPU v5p 95 GiB", version: "TPU v5p", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 95 * 1024 ** 3, memoryKind: "HBM", memoryUnit: "binary_GiB", source: "https://docs.cloud.google.com/compute/docs/tpus/tpu-machines", confidence: "HIGH", domain: "HBM capacity per TPU chip", limitations: ["Capacity is per chip; pod and VM sizes specify multiple chips.", "TPU is not treated as an NVIDIA GPU for the GH200 energy equations."] },
  { id: "google-tpu-v6e-32gb", name: "Google TPU v6e 32 GB", version: "TPU v6e (Trillium)", reviewedOn: "2026-12-13", memoryBytesPerAccelerator: 32_000_000_000, memoryKind: "HBM", memoryUnit: "decimal_GB", source: "https://docs.cloud.google.com/tpu/docs/v6e", confidence: "HIGH", domain: "Physical HBM capacity per TPU chip", limitations: ["Usable HBM is documented as 31.25 GiB per chip; physical 32 GB is not wholly available.", "TPU is not treated as an NVIDIA GPU for the GH200 energy equations."] },
] as const;

export function findAiAcceleratorProfile(accelerator: string | null | undefined): AiAcceleratorProfile | undefined {
  if (!accelerator) return undefined;
  const normalized = accelerator.trim().toLowerCase().replaceAll(/[^a-z0-9]+/g, "");
  return AI_ACCELERATOR_PROFILES.find((profile) => profile.id.toLowerCase().replaceAll(/[^a-z0-9]+/g, "") === normalized
    || profile.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "").includes(normalized));
}

/** Reference-only records stay out of listAiModels and the declaration selector. */
export const AI_MODEL_ARCHITECTURE_REFERENCES: readonly AiModelArchitectureReference[] = [
  { id: "anthropic/claude-opus-5.5", aliases: ["Claude Opus 5.5", "anthropic/claude-opus-5-5"], name: "Claude Opus 5.5", publisher: "Anthropic", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "anthropic", name: "claude-opus-5-5" } },
  { id: "openai/gpt-6-astra", aliases: ["GPT-6 Astra"], name: "GPT-6 Astra", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-6-astra" } },
  { id: "anthropic/claude-sonnet-5.5", aliases: ["Claude Sonnet 5.5", "anthropic/claude-sonnet-5-5"], name: "Claude Sonnet 5.5", publisher: "Anthropic", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "anthropic", name: "claude-sonnet-5-5" } },
  { id: "openai/gpt-6.1-sol", aliases: ["GPT-6.1 Sol", "openai/gpt-6.1-sol"], name: "GPT-6.1 Sol", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-6.1-sol" } },
  { id: "anthropic/claude-fable-5.1", aliases: ["Claude Fable 5.1", "anthropic/claude-fable-5-1"], name: "Claude Fable 5.1", publisher: "Anthropic", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "anthropic", name: "claude-fable-5-1" } },
  { id: "anthropic/claude-opus-5", aliases: ["Claude Opus 5", "anthropic/claude-opus-5"], name: "Claude Opus 5", publisher: "Anthropic", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "anthropic", name: "claude-opus-5" } },
  { id: "openai/gpt-6-sol", aliases: ["GPT-6 Sol"], name: "GPT-6 Sol", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-6-sol" } },
  { id: "openai/gpt-5.6-terra", aliases: ["GPT-5.6 Terra"], name: "GPT-5.6 Terra", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-5.6-terra" } },
  { id: "google/gemini-3.8-flash", aliases: ["Gemini 3.8 Flash", "google_genai/gemini-3.8-flash"], name: "Gemini 3.8 Flash", publisher: "Google", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "google_genai", name: "gemini-3.8-flash" } },
  { id: "openai/gpt-6-luna", aliases: ["GPT-6 Luna"], name: "GPT-6 Luna", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-6-luna" } },
  { id: "openai/gpt-5.6-luna", aliases: ["GPT-5.6 Luna"], name: "GPT-5.6 Luna", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-5.6-luna" } },
  { id: "google/gemini-3.5-flash-lite", aliases: ["Gemini 3.5 Flash-Lite"], name: "Gemini 3.5 Flash-Lite", publisher: "Google", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "google_genai", name: "gemini-3.5-flash-lite" } },
  { id: "anthropic/claude-haiku-4.5", aliases: ["Claude Haiku 4.5", "anthropic/claude-haiku-4-5-20251001"], name: "Claude Haiku 4.5", publisher: "Anthropic", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "anthropic", name: "claude-haiku-4-5-20251001" } },
  { id: "google/gemini-3.1-flash-lite", aliases: ["Gemini 3.1 Flash-Lite"], name: "Gemini 3.1 Flash-Lite", publisher: "Google", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "google_genai", name: "gemini-3.1-flash-lite" } },
  { id: "openai/gpt-5.4", aliases: ["GPT-5.4"], name: "GPT-5.4", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-5.4", exactVersion: true } },
  { id: "anthropic/claude-sonnet-4.6", aliases: ["Claude Sonnet 4.6"], name: "Claude Sonnet 4.6", publisher: "Anthropic", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "anthropic", name: "claude-sonnet-4-6", exactVersion: true } },
  { id: "anthropic/claude-opus-4.8", aliases: ["Claude Opus 4.8"], name: "Claude Opus 4.8", publisher: "Anthropic", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "anthropic", name: "claude-opus-4-8", exactVersion: true } },
  { id: "google/gemini-2.5-pro", aliases: ["Gemini 2.5 Pro"], name: "Gemini 2.5 Pro", publisher: "Google", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "google_genai", name: "gemini-2.5-pro", exactVersion: true } },
  { id: "google/gemini-3.1-pro-preview", aliases: ["Gemini 3.1 Pro Preview"], name: "Gemini 3.1 Pro Preview", publisher: "Google", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "google_genai", name: "gemini-3.1-pro-preview", exactVersion: true } },
  { id: "mistralai/glm-5.3", aliases: ["GLM-5.3", "mistralai/zai-glm-5-3"], name: "GLM-5.3", publisher: "Z.ai", evidence: "CONFLICTING_SOURCES", source: "https://docs.api.nvidia.com/nim/reference/z-ai-glm-5-3", limitations: ["EcoLogits 0.11.2 référence 744 B / 40 B depuis des sources amont distinctes; NVIDIA documente 753 B / environ 40 B pour son endpoint. Le domaine de comptage n'est pas réconcilié; aucun chiffre n'est activé."] },
  { id: "openai/gpt-4o-2024-08-06", aliases: ["GPT-4o 2024-08-06"], name: "GPT-4o", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-4o-2024-08-06" } },
  { id: "openai/gpt-4o-mini-2024-07-18", aliases: ["GPT-4o mini 2024-07-18"], name: "GPT-4o mini", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-4o-mini-2024-07-18" } },
  { id: "openai/o1-2024-12-17", aliases: ["o1 2024-12-17"], name: "o1", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "o1-2024-12-17" } },
  { id: "openai/o3-mini-2025-01-31", aliases: ["o3-mini 2025-01-31"], name: "o3-mini", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "o3-mini-2025-01-31" } },
  { id: "moonshotai/kimi-k3.1-pro", aliases: ["Kimi K3.1 Pro"], name: "Kimi K3.1 Pro", publisher: "Moonshot AI", version: "Kimi K3.1 Pro model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 104, total: 2800 }, configuration: { attention: "UNKNOWN", layers: null, modelDimension: null, queryHeads: null, kvHeads: null, headDimension: null, kvCacheDimension: null, contextLengthTokens: null, weightPrecisionBits: null, kvPrecisionBits: null, expertCount: null, activeExperts: null, sourceVersion: "Kimi K3.1 Pro model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", limitations: ["The public card documents parameter estimates but not a cache geometry; attention remains unclassified for this simulator."] }, source: "https://huggingface.co/moonshotai/Kimi-K3.1-Pro", limitations: ["Encodeur vision séparé; la quantification/deployment réelle demeure propre à l'hébergeur."] },
  { id: "moonshotai/kimi-k3", aliases: ["Kimi K3"], name: "Kimi K3", publisher: "Moonshot AI", version: "Kimi K3 model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 104, total: 2800 }, configuration: { attention: "UNKNOWN", layers: null, modelDimension: null, queryHeads: null, kvHeads: null, headDimension: null, kvCacheDimension: null, contextLengthTokens: null, weightPrecisionBits: null, kvPrecisionBits: null, expertCount: null, activeExperts: null, sourceVersion: "Kimi K3 model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", limitations: ["The public card documents parameter estimates but not a cache geometry; attention remains unclassified for this simulator."] }, source: "https://huggingface.co/moonshotai/Kimi-K3", limitations: ["Encodeur vision séparé de 0,401 B; quantification MXFP4/MXFP8 documentée, mais déploiement réel indépendant."] },
  { id: "mistralai/mistral-large-4", aliases: ["Mistral Large 4"], name: "Mistral Large 4", publisher: "Mistral AI", version: "Mistral Large 4 model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 52, total: 1050 }, configuration: { attention: "UNKNOWN", layers: null, modelDimension: null, queryHeads: null, kvHeads: null, headDimension: null, kvCacheDimension: null, contextLengthTokens: null, weightPrecisionBits: null, kvPrecisionBits: null, expertCount: null, activeExperts: null, sourceVersion: "Mistral Large 4 model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", limitations: ["The available model page distinguishes model-level parameter counts but does not publish cache geometry; the hybrid simulator keeps it NA."] }, source: "https://docs.mistral.ai/models/mistral-large-4-0", limitations: ["La fiche distingue 49 B hors embeddings/sortie, 52 B avec, et un encodeur vision de 1,6 B."] },
  { id: "qwen/qwen3.8-27b", aliases: ["Qwen 3.8 27B", "Qwen3.8-27B"], name: "Qwen3.8-27B", publisher: "Alibaba", version: "Qwen3.8-27B model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "dense", active: 27, total: 27 }, configuration: { attention: "UNKNOWN", layers: null, modelDimension: null, queryHeads: null, kvHeads: null, headDimension: null, kvCacheDimension: null, contextLengthTokens: null, weightPrecisionBits: null, kvPrecisionBits: null, expertCount: null, activeExperts: null, sourceVersion: "Qwen3.8-27B model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", limitations: ["The public page documents model scale but no usable attention configuration; hybrid cache energy remains NA."] }, source: "https://huggingface.co/Qwen/Qwen3.8-27B", limitations: ["27 B concerne le langage; l'encodeur vision est distinct."] },
  { id: "zai/glm-5.3-flash", aliases: ["GLM-5.3-Flash"], name: "GLM-5.3-Flash", publisher: "Z.ai", version: "GLM-5.3-Flash model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 18, total: 320 }, configuration: { attention: "UNKNOWN", layers: null, modelDimension: null, queryHeads: null, kvHeads: null, headDimension: null, kvCacheDimension: null, contextLengthTokens: null, weightPrecisionBits: null, kvPrecisionBits: null, expertCount: null, activeExperts: null, sourceVersion: "GLM-5.3-Flash model card", reviewedOn: "2026-12-13", confidence: "MEDIUM", limitations: ["The public page documents model scale but no versioned cache geometry for this simulator."] }, source: "https://huggingface.co/zai-org/GLM-5.3-Flash", limitations: ["Architecture de GLM-5.3-Flash uniquement; ne pas transférer au GLM-5.3 standard."] },
  { id: "cohere/command-a-plus", aliases: ["Command A+"], name: "Command A+", publisher: "Other", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "cohere", name: "command-a-plus-05-2026" } },
  { id: "mistralai/mistral-medium-3.5", aliases: ["Mistral Medium 3.5"], name: "Mistral Medium 3.5", publisher: "Mistral AI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "mistralai", name: "mistral-medium-3.5" } },
  { id: "google/gemma-4-31b-it", aliases: ["Gemma 4 31B IT"], name: "Gemma 4 31B IT", publisher: "Google", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "google_genai", name: "gemma-4-31b-it" } },
  { id: "mistralai/mistral-small-4", aliases: ["Mistral Small 4"], name: "Mistral Small 4", publisher: "Mistral AI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "mistralai", name: "mistral-small-2603" } },
  { id: "google/gemma-4-26b-a4b", aliases: ["Gemma 4 26B A4B"], name: "Gemma 4 26B A4B", publisher: "Google", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "google_genai", name: "gemma-4-26b-a4b-it" } },
  { id: "openai/gpt-oss-20b", aliases: ["gpt-oss-20b"], name: "gpt-oss-20b", publisher: "OpenAI", version: "openai/gpt-oss-20b@6cee5e81", reviewedOn: "2026-12-13", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 3.6, total: 20.9 }, source: "https://huggingface.co/openai/gpt-oss-20b/blob/6cee5e81ee83917806bbde320786a8fb61efebee/config.json", sourceUrls: ["https://huggingface.co/openai/gpt-oss-20b/blob/6cee5e81ee83917806bbde320786a8fb61efebee/config.json", "https://cdn.openai.com/pdf/419b6906-9da6-406c-a19d-1bb078ac7637/oai_gpt-oss_model_card.pdf"], configuration: { attention: "LOCAL_GLOBAL_HYBRID", layers: 24, modelDimension: 2880, queryHeads: 64, kvHeads: 8, headDimension: 64, kvCacheDimension: 512, contextLengthTokens: 131072, weightPrecisionBits: null, kvPrecisionBits: null, expertCount: 32, activeExperts: 4, layerPattern: ["sliding_attention", "full_attention"], sourceVersion: "gpt-oss-20b model card/config", reviewedOn: "2026-12-13", confidence: "HIGH", limitations: ["The documented MXFP4 format is mixed with modules excluded from quantization; no single effective weight precision is asserted.", "Alternating sliding-window and full-attention layers are outside the current global-attention hybrid formula; energy is NA for this configuration."] }, limitations: ["Model-card parameter counts are documented; deployment and quantization may differ.", "Hybrid energy remains unavailable for the alternating local/global attention pattern."] },
  { id: "openai/gpt-oss-120b", aliases: ["gpt-oss-120b"], name: "gpt-oss-120b", publisher: "OpenAI", version: "openai/gpt-oss-120b@b5c939de", reviewedOn: "2026-12-13", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 5.1, total: 116.8 }, source: "https://huggingface.co/openai/gpt-oss-120b/blob/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/config.json", sourceUrls: ["https://huggingface.co/openai/gpt-oss-120b/blob/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/config.json", "https://cdn.openai.com/pdf/419b6906-9da6-406c-a19d-1bb078ac7637/oai_gpt-oss_model_card.pdf"], configuration: { attention: "LOCAL_GLOBAL_HYBRID", layers: 36, modelDimension: 2880, queryHeads: 64, kvHeads: 8, headDimension: 64, kvCacheDimension: 512, contextLengthTokens: 131072, weightPrecisionBits: null, kvPrecisionBits: null, expertCount: 128, activeExperts: 4, layerPattern: ["sliding_attention", "full_attention"], sourceVersion: "gpt-oss-120b model card/config", reviewedOn: "2026-12-13", confidence: "HIGH", limitations: ["The documented MXFP4 format is mixed with modules excluded from quantization; no single effective weight precision is asserted.", "Alternating sliding-window and full-attention layers are outside the current global-attention hybrid formula; energy is NA for this configuration."] }, limitations: ["Model-card parameter counts are documented; deployment and quantization may differ.", "Hybrid energy remains unavailable for the alternating local/global attention pattern."] },
  { id: "meta-llama/llama-3.3-70b-instruct", aliases: ["Llama 3.3 70B Instruct", "Llama 3.3 70B"], name: "Llama 3.3 70B Instruct", publisher: "Meta", version: "3.3-70B", reviewedOn: "2026-12-13", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "dense", active: 70.55, total: 70.55 }, source: "https://huggingface.co/meta-llama/Llama-3.3-70B-Instruct", sourceUrls: ["https://huggingface.co/meta-llama/Llama-3.3-70B-Instruct", "https://ai.meta.com/resources/models-and-libraries/llama-downloads/"], configuration: { attention: "GQA", layers: 80, modelDimension: 8192, queryHeads: 64, kvHeads: 8, headDimension: 128, kvCacheDimension: 1024, contextLengthTokens: 131072, weightPrecisionBits: 16, kvPrecisionBits: null, expertCount: null, activeExperts: null, sourceVersion: "Llama 3.3 70B model card/config", reviewedOn: "2026-12-13", confidence: "HIGH", limitations: ["The public 70B label is rounded; 70.55 B is a parameter-count reference, not a provider-confirmed deployment size.", "BF16 model weights do not establish the KV-cache precision used by a particular inference service."] }, limitations: ["Open-weight architecture; deployment precision, batch, and hardware remain unobserved."] },
  { id: "mistralai/mixtral-8x7b-instruct-v0.1", aliases: ["Mixtral 8x7B", "Mixtral-8x7B-Instruct-v0.1"], name: "Mixtral 8x7B Instruct", publisher: "Mistral AI", version: "v0.1", reviewedOn: "2026-12-13", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 12.9, total: 46.7 }, source: "https://huggingface.co/mistralai/Mixtral-8x7B-Instruct-v0.1", sourceUrls: ["https://huggingface.co/mistralai/Mixtral-8x7B-Instruct-v0.1", "https://mistral.ai/news/mixtral-of-experts/"], configuration: { attention: "GQA", layers: 32, modelDimension: 4096, queryHeads: 32, kvHeads: 8, headDimension: 128, kvCacheDimension: 1024, contextLengthTokens: 32768, weightPrecisionBits: 16, kvPrecisionBits: null, expertCount: 8, activeExperts: 2, sourceVersion: "Mixtral-8x7B-v0.1", reviewedOn: "2026-12-13", confidence: "HIGH", limitations: ["The active parameter count represents the top-2 experts per token; it does not imply a dense model.", "KV precision and inference deployment are not established by the model card."] }, limitations: ["Only the published global GQA configuration is compatible with current equations; no provider hardware is inferred."] },
  { id: "qwen/qwen3-30b-a3b", aliases: ["Qwen3-30B-A3B", "Qwen3 30B A3B"], name: "Qwen3-30B-A3B", publisher: "Alibaba", version: "30B-A3B", reviewedOn: "2026-12-13", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 3.3, total: 30.5 }, source: "https://huggingface.co/Qwen/Qwen3-30B-A3B", sourceUrls: ["https://huggingface.co/Qwen/Qwen3-30B-A3B", "https://huggingface.co/Qwen/Qwen3-30B-A3B/raw/main/config.json"], configuration: { attention: "GQA", layers: 48, modelDimension: 2048, queryHeads: 32, kvHeads: 4, headDimension: 128, kvCacheDimension: 512, contextLengthTokens: 32768, weightPrecisionBits: 16, kvPrecisionBits: null, expertCount: 128, activeExperts: 8, sourceVersion: "Qwen3-30B-A3B model card/config", reviewedOn: "2026-12-13", confidence: "HIGH", limitations: ["The model card states 30.5 B total and 3.3 B active; the extended 131,072-token context requires YaRN and is not the native context limit.", "KV precision is deployment-specific and remains unknown."] }, limitations: ["The active/total counts and head geometry are public model-card/config values; inference deployment remains unobserved."] },
  { id: "microsoft/phi-4", aliases: ["Phi-4", "phi-4"], name: "Phi-4", publisher: "Microsoft", version: "phi-4", reviewedOn: "2026-12-13", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "dense", active: 14.7, total: 14.7 }, source: "https://huggingface.co/microsoft/phi-4/raw/main/config.json", sourceUrls: ["https://huggingface.co/microsoft/phi-4", "https://huggingface.co/microsoft/phi-4/raw/main/config.json"], configuration: { attention: "GQA", layers: 40, modelDimension: 5120, queryHeads: 40, kvHeads: 10, headDimension: 128, kvCacheDimension: 1280, contextLengthTokens: 16384, weightPrecisionBits: 16, kvPrecisionBits: null, expertCount: null, activeExperts: null, sourceVersion: "microsoft/phi-4 config", reviewedOn: "2026-12-13", confidence: "HIGH", limitations: ["The source config is the public base checkpoint configuration; runtime fine-tuning, quantization and KV precision are separate."] }, limitations: ["Parameters and configuration are public checkpoint metadata; no deployed hardware is asserted."] },
  { id: "google/gemma-3-27b-it", aliases: ["Gemma 3 27B IT", "gemma-3-27b-it"], name: "Gemma 3 27B IT", publisher: "Google", version: "Gemma 3 27B IT", reviewedOn: "2026-12-13", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "dense", active: 27, total: 27 }, source: "https://ai.google.dev/gemma/docs/core/model_card_3", sourceUrls: ["https://ai.google.dev/gemma/docs/core/model_card_3", "https://huggingface.co/google/gemma-3-27b-it/blob/main/config.json"], configuration: { attention: "LOCAL_GLOBAL_HYBRID", layers: 62, modelDimension: 5376, queryHeads: 32, kvHeads: 16, headDimension: 128, kvCacheDimension: 2048, contextLengthTokens: 131072, weightPrecisionBits: 16, kvPrecisionBits: null, expertCount: null, activeExperts: null, layerPattern: ["local_sliding_window", "global_full_attention"], sourceVersion: "Gemma 3 27B model card/config", reviewedOn: "2026-12-13", confidence: "HIGH", limitations: ["Gemma 3 alternates local sliding-window and global attention; current hybrid equations do not reduce it to one global GQA pattern and return NA for cache-aware energy.", "The vision encoder is separate from the 27 B text model."] }, limitations: ["The documented mixed local/global attention is retained explicitly; it is not treated as global GQA."] },
  { id: "deepseek/deepseek-v4-pro-0813", aliases: ["DeepSeek V4 Pro", "deepseek-v4-pro", "DeepSeek V4 Pro 0813", "deepseek-ai/DeepSeek-V4-Pro-0813"], name: "DeepSeek V4 Pro 0813", publisher: "DeepSeek", version: "DeepSeek-V4-Pro-0813", reviewedOn: "2026-12-11", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 49, total: 1600 }, source: "https://fe-static.deepseek.com/chat/transparency/deepseek-V4-model-card-EN.pdf", sourceUrls: ["https://fe-static.deepseek.com/chat/transparency/deepseek-V4-model-card-EN.pdf", "https://api-docs.deepseek.com/quick_start/pricing/", "https://api-docs.deepseek.com/updates/"], configuration: { attention: "COMPRESSED", layers: null, modelDimension: null, queryHeads: null, kvHeads: null, headDimension: null, kvCacheDimension: null, contextLengthTokens: null, weightPrecisionBits: null, kvPrecisionBits: null, expertCount: null, activeExperts: null, sourceVersion: "DeepSeek V4 Pro model card", reviewedOn: "2026-12-11", confidence: "HIGH", limitations: ["The card describes compressed attention; the full cache geometry is not published as a conventional global GQA shape usable by the current hybrid equations."] }, limitations: ["Architecture publiée pour DeepSeek V4 Pro; l'alias API deepseek-v4-pro sert actuellement la version V4-Pro-0813 (version fournisseur à revalider).", "L'architecture publiée ne prouve pas l'instance ou l'hébergeur d'une déclaration historique.", "L'attention compressée est conservée comme telle; aucune conversion en GQA n'est faite."] },
  { id: "deepseek/deepseek-v4-pro", aliases: ["DeepSeek V4 Pro (version historique non déterminée)"], name: "DeepSeek V4 Pro (version historique non déterminée)", publisher: "DeepSeek", evidence: "SELECTION_ONLY", source: "https://api-docs.deepseek.com/updates/", limitations: ["Identité persistée historique distincte de l'alias API mutable deepseek-v4-pro.", "Version servie d'un ancien usage non déterminable depuis l'identifiant historique; architecture non activée et repli générique conservé."] },
  { id: "openai/gpt-6.2-astra", aliases: ["GPT-6.2 Astra"], name: "GPT-6.2 Astra", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-6.2-astra", exactVersion: true }, supersededHypothesis: { source: "EcoLogits 0.11.2: analogie de gamme avec GPT-6 Astra; hypothèse historique CMM, remplacée pour les nouveaux scénarios par l'identité amont exacte EcoLogits 0.12.0.", scenarios: { low: { active: 150, total: 1500 }, central: { active: 325, total: 1500 }, high: { active: 500, total: 1500 } }, limitations: ["Hypothèse historique, non-paramètres fournisseur; exclue du calcul courant."] } },
  { id: "openai/gpt-6.2-sol", aliases: ["GPT-6.2 Sol"], name: "GPT-6.2 Sol", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-6.2-sol", exactVersion: true }, supersededHypothesis: { source: "EcoLogits 0.11.2: analogie de gamme avec GPT-6 Sol; hypothèse historique CMM conservée comme trace.", scenarios: { low: { active: 38, total: 375 }, central: { active: 75, total: 375 }, high: { active: 112, total: 375 } }, limitations: ["Hypothèse historique, non-paramètres fournisseur; les scénarios courants lisent la référence exacte EcoLogits 0.12.0."] } },
  { id: "openai/gpt-6.1-terra", aliases: ["GPT-6.1 Terra"], name: "GPT-6.1 Terra", publisher: "OpenAI", evidence: "SELECTION_ONLY", source: "https://developers.openai.com/api/docs/models/gpt-6.1-terra", limitations: ["OpenAI ne publie pas d'architecture exploitable pour Terra; repli générique conservé.", "Une ancienne hypothèse de recherche dérivée du ratio tarifaire 10 entre Terra et Luna est conservée dans le dossier candidat uniquement; elle ne justifie aucun paramètre actif, total ou scénario du calcul runtime."] },
  { id: "anthropic/claude-fable-5.2", aliases: ["Claude Fable 5.2", "claude-fable-5-2"], name: "Claude Fable 5.2", publisher: "Anthropic", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "anthropic", name: "claude-fable-5-2", exactVersion: true }, supersededHypothesis: { source: "EcoLogits 0.11.2: analogie de gamme avec Fable 5.1; hypothèse historique CMM conservée comme trace.", scenarios: { low: { active: 134, total: 1340 }, central: { active: 267, total: 1340 }, high: { active: 400, total: 1340 } }, limitations: ["Hypothèse historique, non-paramètres fournisseur; les scénarios courants lisent la référence exacte EcoLogits 0.12.0."] } },
  { id: "anthropic/claude-haiku-5.5", aliases: ["Claude Haiku 5.5", "claude-haiku-5-5"], name: "Claude Haiku 5.5", publisher: "Anthropic", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "anthropic", name: "claude-haiku-5-5", exactVersion: true }, supersededHypothesis: { source: "EcoLogits 0.11.2: analogie Haiku 4.5 reprise comme hypothèse CMM historique.", scenarios: { low: { active: 10, total: 10 }, central: { active: 22.5, total: 22.5 }, high: { active: 35, total: 35 } }, limitations: ["Hypothèse dense historique; la version courante est une plage EcoLogits 0.12.0 explicitement estimée et avertie."] } },
  { id: "google/gemini-3.1-pro", aliases: ["Gemini 3.1 Pro", "gemini-3.1-pro"], name: "Gemini 3.1 Pro", publisher: "Google", evidence: "CMM_HYPOTHESIS", source: "EcoLogits 0.11.2: google_genai/gemini-3.1-pro-preview; alias preview proche, pas une déclaration de taille du modèle GA.", sourceUrls: ["https://ai.google.dev/gemini-api/docs/models", "https://deepmind.google/models/model-cards/", "https://ecologits.ai/dev/methodology/proprietary_models/"], reviewedOn: "2026-12-11", confidence: "LOW", comparability: "Même modèle Pro et même génération; l'identifiant EcoLogits pointe explicitement vers la version preview. Les bornes sont transférées comme plage hypothétique de l'alias GA.", criteria: ["EcoLogits attribue au preview 1 200 B total et 120–360 B actifs, avec avertissements architecture non publiée et multimodalité.", "Bas/haut reprennent la plage; central = milieu arithmétique CleanMyMap."], limitations: ["La relation preview/GA ne garantit pas une architecture identique.", "Google ne publie pas les paramètres de Gemini 3.1 Pro.", "Aucun type MoE n'est déclaré par CleanMyMap pour le modèle GA."], scenarios: { low: { active: 120, total: 1200 }, central: { active: 240, total: 1200 }, high: { active: 360, total: 1200 } } },
  { id: "deepseek/deepseek-v4-flash", aliases: ["DeepSeek V4 Flash (version historique non déterminée)"], name: "DeepSeek V4 Flash (version historique non déterminée)", publisher: "DeepSeek", evidence: "SELECTION_ONLY", source: "https://api-docs.deepseek.com/updates/", limitations: ["Identité persistée historique distincte des alias API mutables deepseek-v4-flash et deepseek-v4-flash-vision-exp.", "Version servie d'un ancien usage non déterminable depuis l'identifiant historique; architecture non activée et repli générique conservé."] },
  { id: "deepseek/deepseek-v4-flash-0731", aliases: ["DeepSeek V4 Flash (version historique)", "DeepSeek-V4-Flash-0731"], name: "DeepSeek V4 Flash 0731", publisher: "DeepSeek", version: "DeepSeek-V4-Flash-0731", reviewedOn: "2026-12-11", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 13, total: 284 }, source: "https://api-docs.deepseek.com/updates/", sourceUrls: ["https://api-docs.deepseek.com/updates/", "https://api-docs.deepseek.com/news/news260424/", "https://fe-static.deepseek.com/chat/transparency/deepseek-V4-model-card-EN.pdf"], limitations: ["Architecture publiée de l'identité historique DeepSeek V4 Flash (284 B totaux / 13 B actifs); ne pas transférer au service actuel des alias Flash mutables.", "Si la version effective d'un ancien usage est inconnue, son identifiant non versionné conserve le repli générique."] },
  { id: "deepseek/deepseek-flash", aliases: ["DeepSeek V4 Flash API alias", "DeepSeek V4 Flash Vision Exp API alias", "DeepSeek V4.1 Flash", "DeepSeek V4.1 Flash 1017", "deepseek-flash", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp"], name: "DeepSeek Flash (V4.1 Flash-1017)", publisher: "DeepSeek", version: "DeepSeek-V4.1-Flash-1017", reviewedOn: "2026-12-11", confidence: "HIGH", evidence: "EXTERNAL_DOCUMENTED_ASYMMETRIC", architecture: { type: "asymmetric", inputActive: 8, outputActive: 16, total: 552 }, source: "https://api-docs.deepseek.com/updates/", sourceUrls: ["https://api-docs.deepseek.com/updates/", "https://api-docs.deepseek.com/quick_start/pricing/", "https://deepseek.com/en/news/deepseek-v4-1-flash/"], configuration: { attention: "COMPRESSED", layers: null, modelDimension: null, queryHeads: null, kvHeads: null, headDimension: null, kvCacheDimension: null, contextLengthTokens: null, weightPrecisionBits: null, kvPrecisionBits: null, expertCount: null, activeExperts: null, sourceVersion: "DeepSeek V4.1 Flash-1017 model card", reviewedOn: "2026-12-11", confidence: "HIGH", limitations: ["Compressed attention does not have a documented global GQA cache shape for the current model; hybrid attention energy remains NA."] }, limitations: ["DeepSeek indique 552 B totaux, 8 B actifs par token d'entrée et 16 B par token de sortie; la simulation applique uniquement 16 B aux tokens générés conformément à l'owner physique actuel.", "deepseek-flash sert actuellement V4.1-Flash-1017. Les alias historiques deepseek-v4-flash et deepseek-v4-flash-vision-exp sont encore acceptés mais redirigés vers cette version et facturés au tarif Flash; leurs identités V4 historiques restent distinctes.", "L'alias est mutable; vérifier la version effectivement servie à la date d'usage avant d'interpréter un snapshot historique."] },
] as const; export type AiModelSelection = { readonly id: string; readonly name: string; readonly publisher: string; readonly version: string };

/** One canonical selector joins persisted models and lot-2 reference identities without duplicating physics data. */
export function listAiModelSelections(): readonly AiModelSelection[] {
  const known = AI_MODEL_CATALOG.map((model) => ({ id: model.id, name: model.name, publisher: model.publisher, version: model.version }));
  const references = AI_MODEL_ARCHITECTURE_REFERENCES.map((model) => ({
    id: model.id,
    name: model.name,
    publisher: model.publisher,
    version: "version" in model && model.version ? model.version : model.id.split("/").at(-1) ?? model.id,
  }));
  return [...known, ...references.filter((reference) => !known.some((model) => model.id === reference.id))]
    .sort((left, right) => left.publisher.localeCompare(right.publisher) || left.name.localeCompare(right.name));
}

export const AI_MODEL_REASONING_CONTROLS = [
  { modelId: "openai/gpt-6-luna", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-luna" },
  { modelId: "openai/gpt-6-astra", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-astra" },
  { modelId: "openai/gpt-6-sol", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-sol" },
  { modelId: "openai/gpt-6.2-astra", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.2-astra" },
  { modelId: "openai/gpt-6.2-sol", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.2-sol" },
  { modelId: "anthropic/claude-opus-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-sonnet-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-fable-5.1", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-fable-5.2", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-haiku-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-opus-5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "zai/glm-5.3-flash", levels: ["high", "max"], source: "https://huggingface.co/zai-org/GLM-5.3-Flash/blob/main/README.md" },
  { modelId: "deepseek/deepseek-v4-pro-0813", levels: ["low", "high", "max"], source: "https://api-docs.deepseek.com/news/news260813/" },
  { modelId: "deepseek/deepseek-flash", levels: ["low", "high", "max"], source: "https://api-docs.deepseek.com/guides/thinking_mode/" },
  { modelId: "openai/gpt-6.1-terra", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6.1-terra" },
  { modelId: "moonshotai/kimi-k3.1-pro", levels: ["max"], source: "https://huggingface.co/moonshotai/Kimi-K3.1-Pro" },
] as const;

export function findAiModelSelection(modelId: string | null | undefined): AiModelSelection | undefined {
  if (!modelId) return undefined;
  const normalized = modelId.trim().toLowerCase();
  return listAiModelSelections().find((model) => model.id.toLowerCase() === normalized || model.name.toLowerCase() === normalized ||
    AI_MODEL_ARCHITECTURE_REFERENCES.find((reference) => reference.id === model.id)?.aliases.some((alias) => alias.toLowerCase() === normalized));
}

export function findAiModelArchitectureReference(modelId: string | null | undefined): AiModelArchitectureReference | undefined {
  if (!modelId) return undefined;
  const normalized = modelId.trim().toLowerCase();
  return AI_MODEL_ARCHITECTURE_REFERENCES.find((reference) =>
    reference.id.toLowerCase() === normalized || reference.name.toLowerCase() === normalized ||
    reference.aliases.some((alias) => alias.toLowerCase() === normalized),
  );
}

/**
 * Recherche un modèle par son identifiant exact ou un alias normalisé.
 */
export function findAiModel(modelId: string | null | undefined): AiModelRecord | undefined {
  if (!modelId) return undefined;
  const normalized = modelId.trim().toLowerCase();

  return AI_MODEL_CATALOG.find((m) => {
    if (m.id.toLowerCase() === normalized) return true;
    if (m.name.toLowerCase() === normalized) return true;
    // Correspondance suffixe (ex: 'gpt-4o' pour 'openai/gpt-4o')
    if (m.id.toLowerCase().endsWith(`/${normalized}`)) return true;
    return false;
  });
}

/**
 * Recherche stricte : renvoie le modèle ou lance une exception explicite.
 */
export function requireAiModel(modelId: string): AiModelRecord {
  const model = findAiModel(modelId);
  if (!model) {
    throw new Error(
      `Modèle d'IA introuvable dans le catalogue canonique : "${modelId}". Vérifiez l'identifiant ou fournissez des paramètres d'architecture personnalisés.`,
    );
  }
  return model;
}

/**
 * Filtre les modèles du catalogue selon des critères objectifs.
 */
export function listAiModels(filter?: {
  publisher?: AiModelPublisher;
  weightsAvailability?: WeightsAvailability;
  modality?: MultimodalCategory;
  isReasoningModel?: boolean;
}): readonly AiModelRecord[] {
  return AI_MODEL_CATALOG.filter((model) => {
    if (filter?.publisher && model.publisher !== filter.publisher) return false;
    if (filter?.weightsAvailability && model.weightsAvailability !== filter.weightsAvailability) {
      return false;
    }
    if (filter?.modality && !model.supportedModalities.includes(filter.modality)) {
      return false;
    }
    if (
      typeof filter?.isReasoningModel === "boolean" &&
      model.architecture.isReasoningModel !== filter.isReasoningModel
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Résout l'hébergeur pour un modèle sans jamais déduire l'hébergeur effectif de l'éditeur.
 * Si aucun hébergeur n'est explicitement spécifié, renvoie un statut non ambigu "unknown_operator".
 */
export function resolveHosterForModel(
  model: AiModelRecord | undefined,
  hosterId?: string | null,
): AiModelHoster {
  if (!hosterId || hosterId.trim() === "" || hosterId.toLowerCase() === "unknown") {
    return {
      id: "unknown_operator",
      name: "Opérateur cloud / hébergeur non déclaré",
      defaultRegion: "UNKNOWN",
      defaultPue: 1.15,
      isSelfHosted: false,
    };
  }

  const normalized = hosterId.trim().toLowerCase();

  // Recherche dans les hébergeurs possibles déclarés du modèle
  const declaredMatch = model?.possibleHosters.find(
    (h) => h.id.toLowerCase() === normalized || h.name.toLowerCase() === normalized,
  );
  if (declaredMatch) return declaredMatch;

  // Recherche dans les hébergeurs standards
  const standardMatch = Object.values(STANDARD_HOSTERS).find(
    (h) => h.id.toLowerCase() === normalized || h.name.toLowerCase() === normalized,
  );
  if (standardMatch) return standardMatch;

  // Hébergeur personnalisé déclaré par l'utilisateur
  return {
    id: normalized,
    name: hosterId.trim(),
    defaultRegion: "UNKNOWN",
    defaultPue: 1.15,
    isSelfHosted: normalized.includes("local") || normalized.includes("self"),
  };
}
