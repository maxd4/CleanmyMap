import type { AiModelHoster } from "./model-catalog-types";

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
