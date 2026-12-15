/** Public list prices per million tokens. Identities refer to the model selector. */
export const AI_API_PRICING_VERSION = "2026-12-15.1";
export const AI_API_PRICING_REVIEWED = "2026-12-15";
export type ApiPriceMode = "STANDARD" | "BATCH" | "FLEX" | "FAST" | "PRIORITY" | "ULTRAFAST";
export type ApiRate = Readonly<{
  input: number; output: number; read: number | null;
  write?: Readonly<Record<string, number>>; storagePerMillionTokenHour?: number;
}>;
export type ApiPriceTier = Readonly<{ upToInputTokens: number | null; rate: ApiRate }>;
export type ApiTariff = Readonly<{
  modelId: string; operator: string; currency: "USD" | "EUR" | "CNY"; region: string;
  verifiedOn: string; validFrom: string; validUntil: string | null; source: string;
  conditionsSource?: string; modes: Partial<Record<ApiPriceMode, readonly ApiPriceTier[]>>;
  timeBand?: "PEAK" | "OFF_PEAK";
  thinkingMode?: "THINKING" | "NON_THINKING";
  modeSchedules?: Partial<Record<ApiPriceMode, readonly { from: string; until: string | null; multiplier: number }[]>>;
}>;

const sources = {
  openai: "https://developers.openai.com/api/docs/pricing",
  anthropic: "https://platform.claude.com/docs/en/about-claude/pricing",
  google: "https://ai.google.dev/gemini-api/docs/pricing",
  mistral: "https://docs.mistral.ai/inference/pricing",
  deepseek: "https://api-docs.deepseek.com/quick_start/pricing/",
  alibaba: "https://www.alibabacloud.com/help/en/model-studio/model-pricing",
} as const;
type Operator = keyof typeof sources;
const rate = (input: number, output: number, read: number | null, write?: Record<string, number>, storagePerMillionTokenHour?: number): ApiRate =>
  ({ input, output, read, ...(write ? { write } : {}), ...(storagePerMillionTokenHour === undefined ? {} : { storagePerMillionTokenHour }) });
const flat = (r: ApiRate): readonly ApiPriceTier[] => [{ upToInputTokens: null, rate: r }];
const tiers = (limit: number, short: ApiRate, long: ApiRate): readonly ApiPriceTier[] =>
  [{ upToInputTokens: limit, rate: short }, { upToInputTokens: null, rate: long }];
function tariff(modelId: string, operator: Operator, modes: ApiTariff["modes"], extra: Partial<Pick<ApiTariff, "timeBand" | "region" | "conditionsSource">> = {}): ApiTariff {
  return { modelId, operator, currency: "USD", region: "GLOBAL", verifiedOn: AI_API_PRICING_REVIEWED,
    validFrom: AI_API_PRICING_REVIEWED, validUntil: null, source: sources[operator], modes, ...extra };
}
function openAiLong(id: string, input: number, output: number, read: number, writes = true): ApiTariff {
  const short = rate(input, output, read, writes ? { "30m": input * 1.25, "12h": input * 2.5 } : undefined);
  const long = rate(input * 2, output * 1.5, read * 2, writes ? { "30m": input * 2.5, "12h": input * 5 } : undefined);
  const scaled = (factor: number) => [short, long].map((r, i) => ({ upToInputTokens: i === 0 ? 272_000 : null,
    rate: rate(r.input * factor, r.output * factor, r.read === null ? null : r.read * factor,
      r.write && Object.fromEntries(Object.entries(r.write).map(([k, v]) => [k, v * factor])) ) }));
  const documentedModes = ["openai/gpt-6-astra", "openai/gpt-6-sol", "openai/gpt-6.1-sol", "openai/gpt-6-luna", "openai/gpt-5.6-sol"].includes(id);
  const promotional = ["openai/gpt-6.2-astra", "openai/gpt-6.2-sol"].includes(id);
  const result = tariff(id, "openai", { STANDARD: tiers(272_000, short, long), ...(documentedModes ? { BATCH: scaled(0.5), FLEX: scaled(0.5), FAST: scaled(2) } : {}),
    ...(id === "openai/gpt-6.3-astra" ? { BATCH: scaled(0.5), FAST: scaled(2) } : {}),
    ...(promotional ? { BATCH: scaled(0.5), FAST: scaled(2), ULTRAFAST: tiers(272_000, short, long) } : {}) },
    { conditionsSource: `https://developers.openai.com/api/docs/models/${id.split("/")[1]}` });
  return promotional ? { ...result, modeSchedules: { ULTRAFAST: [
    { from: AI_API_PRICING_REVIEWED, until: "2027-03-01", multiplier: 3 },
    { from: "2027-03-01", until: null, multiplier: 6 },
  ] } } : result;
}
function claude(id: string, input: number, output: number, read: number): ApiTariff {
  return tariff(id, "anthropic", { STANDARD: flat(rate(input, output, read, { "5m": input * 1.25, "1h": input * 2 })) },
    { conditionsSource: "https://platform.claude.com/docs/en/build-with-claude/prompt-caching" });
}

export const AI_API_TARIFFS: readonly ApiTariff[] = [
  openAiLong("openai/gpt-6.3-astra", 8, 40, 0.4),
  openAiLong("openai/gpt-6-astra", 10, 50, 1),
  openAiLong("openai/gpt-6-sol", 2, 10, 0.2),
  openAiLong("openai/gpt-6.1-sol", 2, 10, 0.1),
  openAiLong("openai/gpt-6.1-terra", 1, 5, 0.05),
  openAiLong("openai/gpt-6-luna", 0.1, 0.5, 0.01),
  openAiLong("openai/gpt-6.2-astra", 8, 40, 0.4),
  openAiLong("openai/gpt-6.2-sol", 2, 10, 0.1),
  openAiLong("openai/gpt-5.6-sol", 5, 30, 0.5),
  openAiLong("openai/gpt-5.6-terra", 2, 12, 0.2),
  openAiLong("openai/gpt-5.6-luna", 0.2, 1.2, 0.02),
  openAiLong("openai/gpt-5.4", 2.5, 15, 0.25, false),
  tariff("openai/gpt-4o", "openai", { STANDARD: flat(rate(2.5, 10, 1.25)) }),
  tariff("openai/gpt-4o-2024-08-06", "openai", { STANDARD: flat(rate(2.5, 10, 1.25)) }),
  tariff("openai/gpt-4o-mini", "openai", { STANDARD: flat(rate(0.15, 0.6, 0.075)) }),
  tariff("openai/gpt-4o-mini-2024-07-18", "openai", { STANDARD: flat(rate(0.15, 0.6, 0.075)) }),
  claude("anthropic/claude-opus-5.5", 4, 20, 0.2),
  claude("anthropic/claude-fable-5.2", 8, 40, 0.2),
  claude("anthropic/claude-sonnet-5.5", 2, 10, 0.1),
  tariff("anthropic/claude-haiku-5.5", "anthropic", { STANDARD: tiers(100_000,
    rate(0.1, 0.5, 0.01, { "5m": 0.125, "1h": 0.2 }), rate(0.5, 2.5, 0.05, { "5m": 0.625, "1h": 1 })) }),
  claude("anthropic/claude-opus-4.8", 5, 25, 0.5),
  claude("anthropic/claude-sonnet-4.6", 3, 15, 0.3),
  claude("anthropic/claude-haiku-4.5", 1, 5, 0.1),
  tariff("google/gemini-3.1-pro-preview", "google", { STANDARD: tiers(200_000,
    rate(2, 12, 0.2, { standard: 2 }, 4.5), rate(4, 18, 0.4, { standard: 4 }, 4.5)) }),
  tariff("google/gemini-3.1-flash-lite", "google", { STANDARD: flat(rate(0.25, 1.5, 0.025, { standard: 0.25 }, 1)) }),
  tariff("google/gemini-3.5-flash-lite", "google", { STANDARD: flat(rate(0.3, 2.5, 0.03, { standard: 0.3 }, 1)) }),
  tariff("mistralai/mistral-large-4", "mistral", { STANDARD: flat(rate(0.7, 2.1, 0.07)) }),
  tariff("mistralai/mistral-small-4", "mistral", { STANDARD: flat(rate(0.15, 0.6, null)) }),
  tariff("deepseek/deepseek-v4-pro-0813", "deepseek", { STANDARD: flat(rate(1.32, 3.96, 0.044)) }, { timeBand: "PEAK" }),
  tariff("deepseek/deepseek-v4-pro-0813", "deepseek", { STANDARD: flat(rate(0.66, 1.98, 0.022)) }, { timeBand: "OFF_PEAK" }),
  ...(["NON_THINKING", "THINKING"] as const).map(thinkingMode => ({
    ...tariff("qwen/qwen3-30b-a3b", "alibaba", { STANDARD: flat(rate(0.75, thinkingMode === "THINKING" ? 7.5 : 3, null)) }),
    currency: "CNY" as const, thinkingMode, source: "https://help.aliyun.com/en/model-studio/qwen3-30b-a3b",
    region: "GLOBAL",
  })),
];
