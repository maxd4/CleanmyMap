/** Exclusive physical categories. Cache creation is processed input, not cache reuse. */
export type TokenSplit = Readonly<{ processed: number; read: number; output: number }>;
export type TokenCounters = {
  inputTotal: number | null; inputUncached: number | null; cacheRead: number | null;
  cacheWrite: number | null; outputTotal: number | null; logicalTotal?: number | null;
};
export function tokenCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("INVALID_TOKEN_COUNT");
  return value;
}
export function tokenTotal(split: TokenSplit): number {
  return tokenCount(tokenCount(split.processed) + tokenCount(split.read) + tokenCount(split.output));
}
export function splitFromCounters(c: TokenCounters): TokenSplit | null {
  for (const n of [c.inputTotal, c.inputUncached, c.cacheRead, c.cacheWrite, c.outputTotal, c.logicalTotal]) if (n != null) tokenCount(n);
  if (c.inputTotal !== null && c.cacheRead !== null && c.cacheRead > c.inputTotal) throw new Error("INCONSISTENT_CACHE");
  if (c.inputTotal !== null && (c.cacheRead ?? 0) + (c.cacheWrite ?? 0) + (c.inputUncached ?? 0) > c.inputTotal) throw new Error("INCONSISTENT_INPUT");
  if (c.cacheRead === null || c.outputTotal === null) return null;
  const processed = c.inputTotal !== null ? c.inputTotal - c.cacheRead : c.inputUncached !== null && c.cacheWrite !== null ? tokenCount(c.inputUncached + c.cacheWrite) : null;
  if (processed === null) return null;
  if (c.inputUncached !== null && c.cacheWrite !== null && processed !== c.inputUncached + c.cacheWrite) throw new Error("INCONSISTENT_INPUT");
  const split = { processed, read: c.cacheRead, output: c.outputTotal };
  if (c.logicalTotal != null && tokenTotal(split) !== c.logicalTotal) throw new Error("INCONSISTENT_TOTAL");
  tokenTotal(split);
  return split;
}
/** Percentages are estimates. Bounded nearest-integer allocation conserves every integer token. */
export function splitFromPercentages(total: number, cachePercent: number, outputPercent: number): TokenSplit {
  tokenCount(total);
  if (![cachePercent, outputPercent].every(v => Number.isFinite(v) && v >= 0 && v <= 100) || cachePercent + outputPercent > 100) throw new Error("INVALID_PERCENTAGES");
  // Use two bounded rounded counts and assign the residual to processed input. This avoids overflow
  // and negative rounding residuals, including Number.MAX_SAFE_INTEGER.
  const read = Math.min(total, Math.round(total * (cachePercent / 100)));
  const output = Math.min(total - read, Math.round(total * (outputPercent / 100)));
  return { processed: total - read - output, read, output };
}
export function sumTokenSplits(rows: readonly TokenSplit[]): TokenSplit {
  return rows.reduce<TokenSplit>((s, row) => {
    tokenTotal(row);
    const next = { processed: tokenCount(s.processed + row.processed), read: tokenCount(s.read + row.read), output: tokenCount(s.output + row.output) };
    tokenTotal(next);
    return next;
  }, { processed: 0, read: 0, output: 0 });
}
