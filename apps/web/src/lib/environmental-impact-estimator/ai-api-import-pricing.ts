import { calculateApiEquivalentBatch, DEFAULT_API_PRICING, type ApiPricingInput } from "./ai-api-equivalent";
import { findAiModelSelection } from "./model-catalog";
import type { CcusageRow } from "./cleanmymap-ccusage";
import type { PersonalAiDeclarationDraft } from "./personal-ai-usage-normalization";

/** Local-only adapter. Parent totals and fallback model names are never priced as additional usage. */
export function calculateCcusageApiEquivalents(rows: readonly CcusageRow[], pricing: ApiPricingInput = DEFAULT_API_PRICING) {
  const lines = rows.map(row => {
    const usage = row.pricingUsage;
    const model = row.model && !row.fallbackModel ? findAiModelSelection(row.model) : undefined;
    const counts = [usage?.inputUncached, usage?.cacheRead, usage?.cacheWrite];
    const inputTotal = counts.every((n): n is number => n != null) ? counts.reduce((a, b) => a + b, 0) : null;
    if (inputTotal !== null && !Number.isSafeInteger(inputTotal)) throw new Error("Unsafe imported token total");
    const start = `${row.day}T00:00:00.000Z`;
    const end = new Date(Date.parse(start) + 86_400_000).toISOString();
    const declaration: PersonalAiDeclarationDraft = {
      provider: "OTHER", source: "LOCAL_LOG", sourceVersion: "ccusage", provenance: "DEVICE_MEASURED", granularity: "AGGREGATE",
      periodStartUtc: start, periodEndUtc: end, modelRaw: null, modelCanonical: model?.id ?? null,
      operator: null, execution: "CLOUD", inferenceRegion: null, access: "API", requestCount: null,
      tokens: { inputTotal, inputUncached: usage?.inputUncached ?? null, cacheRead: usage?.cacheRead ?? null,
        cacheWrite: usage?.cacheWrite ?? null, outputTotal: usage?.outputTotal ?? null,
        outputVisible: null, outputReasoning: usage?.reasoningOutput ?? null, reasoningRelation: "INCLUDED" },
      modality: { images: null, audioMinutes: null, videoSeconds: null },
      energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null },
    };
    return { declaration, pricing: { ...pricing, cacheWrite1h: usage?.cacheWrite1h ?? null } };
  });
  return { ...calculateApiEquivalentBatch(lines), sourceRows: rows.map(row => ({ day: row.day, agent: row.agent,
    model: row.model, reportedCost: row.pricingUsage ? { currency: "USD" as const, source: "ccusage",
      total: row.pricingUsage.toolReportedUsd, storedLogPortion: row.pricingUsage.storedCostUsd,
      estimatedPricing: row.pricingUsage.estimatedPricing } : null })) };
}
