import { z } from "zod";
import type { ApiPricingInput } from "./ai-api-equivalent";

const decimal = z.string().regex(/^\d{1,20}(?:\.\d{1,8})?$/);
const money = z.object({ amount: decimal, currency: z.enum(["USD", "EUR", "CNY"]), tax: z.enum(["HT", "TTC", "UNKNOWN"]) }).strict();
export const apiPricingSchema: z.ZodType<ApiPricingInput> = z.object({
  operator: z.string().max(120).nullable(), region: z.string().regex(/^[A-Z_]{1,20}$/),
  mode: z.enum(["STANDARD", "BATCH", "FLEX", "FAST", "PRIORITY", "ULTRAFAST"]),
  timeBand: z.enum(["PEAK", "OFF_PEAK"]).nullable(), basis: z.enum(["CURRENT_LIST", "USAGE_PERIOD"]),
  priceAsOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  cacheKind: z.enum(["IMPLICIT", "EXPLICIT"]).nullable(), thinkingMode: z.enum(["THINKING", "NON_THINKING"]).nullable(),
  cacheWrite1h: z.number().int().safe().nonnegative().nullable(),
  cacheTtl: z.string().max(12).nullable(), cacheTokenHours: decimal.nullable(),
  uniformRequestInputTokens: z.number().int().safe().nonnegative().nullable(),
  subscription: money.nullable(), paid: money.nullable(),
  extraUsage: z.array(z.object({ kind: z.enum(["IMAGE_TOKENS", "AUDIO_TOKENS", "VIDEO_TOKENS", "TOOL_CALLS"]),
    quantity: z.number().int().safe().nonnegative(), unitPrice: decimal, currency: z.enum(["USD", "EUR", "CNY"]),
    source: z.string().url().startsWith("https://").max(500) }).strict()).max(100).optional(),
}).strict();
