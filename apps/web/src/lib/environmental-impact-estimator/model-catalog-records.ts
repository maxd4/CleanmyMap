import { STANDARD_HOSTERS } from "./model-hosters";
import type { AiModelRecord } from "./model-catalog-types";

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
