import type { MultimodalCategory } from "./scientific-registry";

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

export type AiModelPublisher =
  | "OpenAI"
  | "Anthropic"
  | "Mistral AI"
  | "Meta"
  | "DeepSeek"
  | "Google"
  | "Alibaba"
  | "Other";

export type WeightsAvailability = "open_source" | "open_weights" | "proprietary";

export type ExecutionEnvironment = "cloud_api" | "local_device";

export type ArchitectureType = "dense" | "moe" | "unreleased_proprietary";

export type AiModelArchitecture = {
  readonly type: ArchitectureType;
  /** Nombre total de paramètres en milliards (Billion) si documenté, ou null */
  readonly totalParametersBillion: number | null;
  /** Nombre de paramètres actifs par token en milliards (Billion) si documenté, ou null */
  readonly activeParametersBillion: number | null;
  /** Indique si le modèle est un modèle de raisonnement (reasoning / thinking model) */
  readonly isReasoningModel: boolean;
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
      isReasoningModel: false,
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
    notes: "Modèle léger de 8B paramètres, déployable localement ou dans le cloud.",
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
      isReasoningModel: false,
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
      isReasoningModel: false,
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
    }
  | {
      readonly id: string;
      readonly aliases: readonly string[];
      readonly name: string;
      readonly publisher: string;
      readonly evidence: "EXTERNAL_DOCUMENTED";
      readonly architecture: { readonly type: "dense" | "moe"; readonly active: number; readonly total: number };
      readonly source: string;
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
};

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
  { id: "mistralai/glm-5.3", aliases: ["GLM-5.3", "mistralai/zai-glm-5-3"], name: "GLM-5.3", publisher: "Z.ai", evidence: "CONFLICTING_SOURCES", source: "https://docs.api.nvidia.com/nim/reference/z-ai-glm-5-3", limitations: ["EcoLogits 0.11.2 référence 744 B / 40 B depuis des sources amont distinctes; NVIDIA documente 753 B / environ 40 B pour son endpoint. Le domaine de comptage n'est pas réconcilié; aucun chiffre n'est activé."] },
  { id: "openai/gpt-4o-2024-08-06", aliases: ["GPT-4o 2024-08-06"], name: "GPT-4o", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-4o-2024-08-06" } },
  { id: "openai/gpt-4o-mini-2024-07-18", aliases: ["GPT-4o mini 2024-07-18"], name: "GPT-4o mini", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "gpt-4o-mini-2024-07-18" } },
  { id: "openai/o1-2024-12-17", aliases: ["o1 2024-12-17"], name: "o1", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "o1-2024-12-17" } },
  { id: "openai/o3-mini-2025-01-31", aliases: ["o3-mini 2025-01-31"], name: "o3-mini", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "openai", name: "o3-mini-2025-01-31" } },
  { id: "moonshotai/kimi-k3.1-pro", aliases: ["Kimi K3.1 Pro"], name: "Kimi K3.1 Pro", publisher: "Other", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 104, total: 2800 }, source: "https://huggingface.co/moonshotai/Kimi-K3.1-Pro", limitations: ["Encodeur vision séparé; la quantification/deployment réelle demeure propre à l'hébergeur."] },
  { id: "moonshotai/kimi-k3", aliases: ["Kimi K3"], name: "Kimi K3", publisher: "Other", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 104, total: 2800 }, source: "https://huggingface.co/moonshotai/Kimi-K3", limitations: ["Encodeur vision séparé de 0,401 B; quantification MXFP4/MXFP8 documentée, mais déploiement réel indépendant."] },
  { id: "mistralai/mistral-large-4", aliases: ["Mistral Large 4"], name: "Mistral Large 4", publisher: "Mistral AI", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 52, total: 1050 }, source: "https://docs.mistral.ai/models/mistral-large-4-0", limitations: ["La fiche distingue 49 B hors embeddings/sortie, 52 B avec, et un encodeur vision de 1,6 B."] },
  { id: "qwen/qwen3.8-27b", aliases: ["Qwen 3.8 27B", "Qwen3.8-27B"], name: "Qwen3.8-27B", publisher: "Alibaba", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "dense", active: 27, total: 27 }, source: "https://huggingface.co/Qwen/Qwen3.8-27B", limitations: ["27 B concerne le langage; l'encodeur vision est distinct."] },
  { id: "zai/glm-5.3-flash", aliases: ["GLM-5.3-Flash"], name: "GLM-5.3-Flash", publisher: "Z.ai", evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 18, total: 320 }, source: "https://huggingface.co/zai-org/GLM-5.3-Flash", limitations: ["Architecture de GLM-5.3-Flash uniquement; ne pas transférer au GLM-5.3 standard."] },
  { id: "cohere/command-a-plus", aliases: ["Command A+"], name: "Command A+", publisher: "Other", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "cohere", name: "command-a-plus-05-2026" } },
  { id: "mistralai/mistral-medium-3.5", aliases: ["Mistral Medium 3.5"], name: "Mistral Medium 3.5", publisher: "Mistral AI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "mistralai", name: "mistral-medium-3.5" } },
  { id: "google/gemma-4-31b-it", aliases: ["Gemma 4 31B IT"], name: "Gemma 4 31B IT", publisher: "Google", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "google_genai", name: "gemma-4-31b-it" } },
  { id: "mistralai/mistral-small-4", aliases: ["Mistral Small 4"], name: "Mistral Small 4", publisher: "Mistral AI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "mistralai", name: "mistral-small-2603" } },
  { id: "google/gemma-4-26b-a4b", aliases: ["Gemma 4 26B A4B"], name: "Gemma 4 26B A4B", publisher: "Google", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "google_genai", name: "gemma-4-26b-a4b-it" } },
  { id: "openai/gpt-oss-120b", aliases: ["gpt-oss-120b"], name: "gpt-oss-120b", publisher: "OpenAI", evidence: "ECOLOGITS_REFERENCE", ecologitsReference: { provider: "huggingface_hub", name: "openai/gpt-oss-120b", exactVersion: true } },
  { id: "anthropic/claude-fable-5.2", aliases: ["Claude Fable 5.2"], name: "Claude Fable 5.2", publisher: "Anthropic", evidence: "SELECTION_ONLY", source: "https://platform.claude.com/docs/en/build-with-claude/effort", limitations: ["Niveaux natifs de raisonnement documentés; architecture inconnue et aucune correspondance EcoLogits activée."] },
  { id: "anthropic/claude-haiku-5.5", aliases: ["Claude Haiku 5.5"], name: "Claude Haiku 5.5", publisher: "Anthropic", evidence: "SELECTION_ONLY", source: "https://platform.claude.com/docs/en/build-with-claude/effort", limitations: ["Niveaux natifs de raisonnement documentés; architecture inconnue et aucune correspondance EcoLogits activée."] },
  { id: "deepseek/deepseek-v4-pro-0813", aliases: ["DeepSeek V4 Pro 0813", "deepseek-ai/DeepSeek-V4-Pro-0813"], name: "DeepSeek V4 Pro 0813", publisher: "DeepSeek", evidence: "SELECTION_ONLY", source: "https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813", limitations: ["Identité et niveaux natifs référencés; aucune architecture ni correspondance EcoLogits n'est activée par cette entrée."] },
  { id: "openai/gpt-6.1-terra", aliases: ["GPT-6.1 Terra"], name: "GPT-6.1 Terra", publisher: "OpenAI", evidence: "SELECTION_ONLY", source: "https://developers.openai.com/api/docs/models/gpt-6.1-terra", limitations: ["Identité et niveaux natifs documentés; architecture inconnue et aucune correspondance EcoLogits activée."] },
] as const;

export type AiModelSelection = { readonly id: string; readonly name: string; readonly publisher: string; readonly version: string };

/** One canonical selector joins persisted models and lot-2 reference identities without duplicating physics data. */
export function listAiModelSelections(): readonly AiModelSelection[] {
  const known = AI_MODEL_CATALOG.map((model) => ({ id: model.id, name: model.name, publisher: model.publisher, version: model.version }));
  const references = AI_MODEL_ARCHITECTURE_REFERENCES.map((model) => ({
    id: model.id,
    name: model.name,
    publisher: model.publisher,
    version: model.id.split("/").at(-1) ?? model.id,
  }));
  return [...known, ...references.filter((reference) => !known.some((model) => model.id === reference.id))]
    .sort((left, right) => left.publisher.localeCompare(right.publisher) || left.name.localeCompare(right.name));
}

export const AI_MODEL_REASONING_CONTROLS = [
  { modelId: "openai/gpt-6-luna", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-luna" },
  { modelId: "openai/gpt-6-astra", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-astra" },
  { modelId: "openai/gpt-6-sol", levels: ["none", "low", "medium", "high", "xhigh", "max"], source: "https://developers.openai.com/api/docs/models/gpt-6-sol" },
  { modelId: "anthropic/claude-opus-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-sonnet-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-fable-5.1", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-fable-5.2", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-haiku-5.5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "anthropic/claude-opus-5", levels: ["low", "medium", "high", "xhigh", "max"], source: "https://platform.claude.com/docs/en/build-with-claude/effort" },
  { modelId: "zai/glm-5.3-flash", levels: ["high", "max"], source: "https://huggingface.co/zai-org/GLM-5.3-Flash/blob/main/README.md" },
  { modelId: "deepseek/deepseek-v4-pro-0813", levels: ["high", "max"], source: "https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813" },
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
