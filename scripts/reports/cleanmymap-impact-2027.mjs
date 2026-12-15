import { createJiti } from "jiti";
import { createRequire } from "node:module";

// Scenario snapshot for the 2026 close. All volumes and architecture bounds
// are assumptions. The runtime engines retain their own generic factors.
const require = createRequire(import.meta.url);
const jiti = createJiti(import.meta.url);
const engine = jiti("../../apps/web/src/lib/environmental-impact-estimator/cleanmymap-cache-energy.ts");
const regional = jiti("../../apps/web/src/lib/environmental-impact-estimator/cleanmymap-cache-regional.ts");
const pricing = jiti("../../apps/web/src/lib/environmental-impact-estimator/ai-api-pricing-catalog.ts");
const { models } = require("@ecologits/ecologits.js");

export const scenario = [
  { id: "gpt-6-luna", provider: "openai", upstream: "gpt-6-luna", volume: 100, split: [0.97, 0.025, 0.005], active: [3.8, 11], total: 38 },
  { id: "gpt-5.4-mini", provider: "openai", upstream: "gpt-5.4-mini", volume: 20, split: [0.965, 0.025, 0.01], active: [56, 158], total: null },
  { id: "gemini-3.8-flash", provider: "google_genai", upstream: "gemini-3.8-flash", volume: 20, split: [0.9, 0.09, 0.01], active: [75, 200], total: 750 },
  { id: "gpt-6-sol", provider: "openai", upstream: "gpt-6-sol", volume: 8, split: [0.7, 0.25, 0.05], active: [38, 112], total: 375 },
  { id: "claude-sonnet-5.5", provider: "anthropic", upstream: "claude-sonnet-5-5", volume: 2, split: [0.95, 0.04, 0.01], active: [29, 88], total: 293 },
];

// USD per million tokens, standard global rates at the 2026 close.
// Mini and Flash are supplemental public prices, absent from the CMM catalog.
const supplemental = {
  "gpt-5.4-mini": { read: 0.075, input: 0.75, output: 4.5 },
  "gemini-3.8-flash": { read: 0.075, input: 0.75, output: 3.75 },
};

export function calculate({ context = 16000, batch = 4, kv = 16, pue = 1.2, cacheFraction = null } = {}) {
  const rows = scenario.map(item => {
    const [r, f, o] = item.split;
    const read = cacheFraction === null ? r : (r + f) * cacheFraction;
    const fresh = r + f - read;
    const split = { read: Math.round(item.volume * 1e9 * read), processed: Math.round(item.volume * 1e9 * fresh), output: Math.round(item.volume * 1e9 * o) };
    const endpoints = item.active.map(active => {
      const estimate = engine.estimateCacheGpuEnergy({
        split, requests: null, assumedContext: context, batchSize: batch, kvPrecisionBits: kv,
        model: { activeParameters: active * 1e9, totalParameters: (item.total ?? active) * 1e9 },
        architecture: engine.deriveHybridArchitecture(active * 1e9),
      });
      return regional.projectRegionalCacheEnergy(estimate.gpuJ, estimate.serverJ, { region: "US", pue, wue: null });
    });
    const tariff = supplemental[item.id] ?? pricing.AI_API_TARIFFS.find(t =>
      t.modelId === (item.provider === "anthropic" ? "anthropic/" : "openai/") + item.id)?.modes.STANDARD[0].rate;
    if (!tariff || tariff.read === null) throw new Error("Missing standard tariff: " + item.id);
    const cachedUsd = (split.read * tariff.read + split.processed * tariff.input + split.output * tariff.output) / 1e6;
    const uncachedUsd = ((split.read + split.processed) * tariff.input + split.output * tariff.output) / 1e6;
    return { id: item.id, split, endpoints, tariff: { read: tariff.read, input: tariff.input, output: tariff.output }, cachedUsd, uncachedUsd };
  });
  const sum = (fn) => rows.reduce((a, row) => a + fn(row), 0);
  const bounds = [0, 1].map(i => ({
    kwh: sum(row => row.endpoints[i].facilityEnergyKwh),
    usKg: sum(row => row.endpoints[i].usaKgCo2e),
    frKg: sum(row => row.endpoints[i].franceKgCo2e),
    waterL: sum(row => row.endpoints[i].indirectWaterLiters),
  }));
  const central = Object.fromEntries(Object.keys(bounds[0]).map(key => [key, Math.sqrt(bounds[0][key] * bounds[1][key])]));
  return { rows, low: bounds[0], central, high: bounds[1], cachedUsd: sum(r => r.cachedUsd), uncachedUsd: sum(r => r.uncachedUsd) };
}

export function checkReferences() {
  return scenario.map(item => {
    const ref = models.findModel(item.provider, item.upstream);
    if (!ref) throw new Error("Missing EcoLogits reference: " + item.id);
    const p = ref.architecture.parameters;
    const a = p.active ?? p;
    const active = typeof a === "number" ? [a, a] : [a.min, a.max];
    if (JSON.stringify(active) !== JSON.stringify(item.active) || (p.total ?? null) !== item.total)
      throw new Error("EcoLogits reference drift: " + item.id);
    return { id: item.id, upstream: ref.name, sources: ref.sources, warnings: ref.warnings.map(w => w.code) };
  });
}

if (process.argv[1] && new URL(import.meta.url).pathname.endsWith(process.argv[1].replaceAll("\\", "/").split("/").at(-1))) {
  console.log(JSON.stringify({ references: checkReferences(), baseline: calculate(),
    sensitivity: { context4000: calculate({ context: 4000 }).central, context32000: calculate({ context: 32000 }).central,
      context128000: calculate({ context: 128000 }).central, cache50: calculate({ cacheFraction: 0.5 }).central,
      cache0: calculate({ cacheFraction: 0 }).central, cache100: calculate({ cacheFraction: 1 }).central } }, null, 2));
}
