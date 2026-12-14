export type AiModelContextLimits = Readonly<{
  modelVersion: string;
  contextWindowTokens: number;
  maxInputTokens: number | null;
  maxOutputTokens: number | null;
  scope: "MODEL_API" | "MODEL_CARD" | "PROVIDER_DEPLOYMENT";
  source: string;
  sourceVersion: string;
  reviewedOn: string;
  limitations: readonly string[];
}>;
