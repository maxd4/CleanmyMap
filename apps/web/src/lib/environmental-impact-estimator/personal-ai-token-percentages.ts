import { resolveTokenBreakdown } from "./cleanmymap-token-split";

export const TOKEN_PERCENTAGE_FIELDS = ["inputUncached", "cacheRead", "cacheWrite", "outputVisible", "outputReasoning"] as const;
export type TokenPercentageField = typeof TOKEN_PERCENTAGE_FIELDS[number];
export type TokenPercentages = Partial<Record<TokenPercentageField, number | null>>;
type Counters = Record<TokenPercentageField, number | null> & { inputTotal: number | null; outputTotal: number | null; reasoningRelation: "INCLUDED" | "ADDITIONAL" | "UNKNOWN" };

/** Resolve the same integer counters for display, calculation and the submitted declaration. */
export function resolvePersonalAiTokenPercentages<T extends Counters>(tokens: T, percentages: TokenPercentages): T {
  const result = { ...tokens };
  const groups = [
    { fields: ["cacheRead", "cacheWrite", "inputUncached"] as const, total: tokens.inputTotal, remainder: true },
    { fields: ["outputVisible", "outputReasoning"] as const, total: tokens.outputTotal, remainder: false },
  ];
  for (const { fields, total, remainder } of groups) {
    const hasPercentages = fields.some(field => field in percentages);
    if (!hasPercentages && !remainder) continue;
    if (!remainder && tokens.reasoningRelation !== "INCLUDED") throw new Error("PERCENTAGE_REQUIRES_INCLUDED_REASONING");
    const values = resolveTokenBreakdown(total, fields.map(field => field in percentages ? null : tokens[field]), fields.map(field => percentages[field] ?? null), false);
    // An empty percentage remains unknown, even when the other counters are known.
    if (remainder && total !== null) {
      const missing = fields.filter((field, index) => values[index] === null && !(field in percentages));
      if (missing.length === 1 && values.filter(value => value === null).length === 1) {
        const index = fields.findIndex(field => field === missing[0]);
        const resolved = resolveTokenBreakdown(total, values, fields.map(() => null), true);
        values[index] = resolved[index] ?? null;
      }
    }
    fields.forEach((field, index) => { result[field] = values[index] ?? null; });
  }
  return result;
}
