import { resolveTokenBreakdown, tokenCount, tokenTotal, type TokenSplit } from "./cleanmymap-token-split";

/** Values in this contract are exclusive. Cache writes belong to processed input. */
export type PersonalAiTokenAllocation = Readonly<{
  version: "exclusive-v1"; mode: "PERCENT" | "TOKENS"; qualification: "DECLARED" | "ASSUMPTION"; total: number | null;
  processed: number | null; read: number | null; output: number | null;
}>;

export function resolvePersonalAiTokenAllocation(allocation: PersonalAiTokenAllocation): { total: number | null; split: TokenSplit | null } {
  const { total, mode } = allocation;
  const values = [allocation.processed, allocation.read, allocation.output];
  if (total !== null) tokenCount(total);
  if (mode === "TOKENS") values.forEach(value => { if (value !== null) tokenCount(value); });
  else if (values.some(value => value !== null && (!Number.isFinite(value) || value < 0 || value > 100))) throw new Error("INVALID_PERCENTAGES");
  const known = values.filter((value): value is number => value !== null);
  if (mode === "TOKENS" && total === null && known.length === 3) {
    const split = { processed: values[0]!, read: values[1]!, output: values[2]! };
    return { total: tokenTotal(split), split };
  }
  if (mode === "PERCENT" && (known.reduce((sum, value) => sum + value, 0) > 100 + 1e-9
    || (known.length === 3 && Math.abs(known.reduce((sum, value) => sum + value, 0) - 100) > 1e-9))) throw new Error("INVALID_PERCENTAGES");
  if (total === null || known.length < 2) return { total, split: null };
  // Round the entered categories first and assign the residual to the missing one.
  const percentages = mode === "PERCENT" ? [...values] : [null, null, null];
  const counts = mode === "TOKENS" ? values : [null, null, null];
  const resolved = resolveTokenBreakdown(total, counts, percentages, true);
  const [processed, read, output] = resolved;
  if (processed == null || read == null || output == null) return { total, split: null };
  return { total, split: { processed, read, output } };
}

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
