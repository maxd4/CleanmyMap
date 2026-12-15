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

/** Resolve disjoint counters together. Percentages always use the declared total. */
export function resolveTokenBreakdown(total: number | null, counts: readonly (number | null)[], percentages: readonly (number | null)[], inferRemainder = false): (number | null)[] {
  if (counts.length !== percentages.length || counts.length > 3) throw new Error("INVALID_TOKEN_BREAKDOWN");
  counts.forEach(value => { if (value !== null) tokenCount(value); });
  percentages.forEach(value => { if (value !== null && (!Number.isFinite(value) || value < 0 || value > 100)) throw new Error("INVALID_PERCENTAGES"); });
  if (total === null) return counts.map((count, index) => percentages[index] === null ? count : null);
  tokenCount(total);
  const indexes = percentages.flatMap((value, index) => value === null ? [] : [index]);
  const result = counts.map((count, index) => percentages[index] === null ? count : null);
  const [first, second, third] = indexes;
  if (first !== undefined) {
    const allocation = splitFromPercentages(total, percentages[first]!, second === undefined ? 0 : percentages[second]!);
    result[first] = allocation.read;
    if (second !== undefined) result[second] = allocation.output;
    if (third !== undefined) {
      if (Math.abs(percentages[first]! + percentages[second]! + percentages[third]! - 100) > 1e-9) throw new Error("INVALID_PERCENTAGES");
      result[third] = allocation.processed;
    }
  }
  let known = result.reduce<number>((sum, value) => tokenCount(sum + (value ?? 0)), 0);
  if (known > total) {
    const fixed = counts.reduce<number>((sum, value, index) => sum + (percentages[index] === null ? value ?? 0 : 0), 0);
    const expected = fixed + total * (percentages.reduce<number>((sum, value) => sum + (value ?? 0), 0) / 100);
    if (expected > total + 0.5 + Number.EPSILON * Math.max(total, 1)) throw new Error("INCONSISTENT_TOTAL");
    // A fixed count can be the rounded result of a previous percentage allocation.
    // Assign the rounding remainder to the last percentage, preserving fixed counts.
    for (const index of [...indexes].reverse()) {
      const adjustment = Math.min(result[index] ?? 0, known - total);
      result[index] = (result[index] ?? 0) - adjustment;
      known -= adjustment;
      if (known === total) break;
    }
    if (known > total) throw new Error("INCONSISTENT_TOTAL");
  }
  const missing = result.flatMap((value, index) => value === null ? [index] : []);
  if (inferRemainder && missing.length === 1) result[missing[0]!] = total - known;
  if (inferRemainder && missing.length === 0 && known !== total) throw new Error("INCONSISTENT_TOTAL");
  return result;
}
export function sumTokenSplits(rows: readonly TokenSplit[]): TokenSplit {
  return rows.reduce<TokenSplit>((s, row) => {
    tokenTotal(row);
    const next = { processed: tokenCount(s.processed + row.processed), read: tokenCount(s.read + row.read), output: tokenCount(s.output + row.output) };
    tokenTotal(next);
    return next;
  }, { processed: 0, read: 0, output: 0 });
}
