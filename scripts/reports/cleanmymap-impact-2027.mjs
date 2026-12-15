import { createJiti } from "jiti";
import { createRequire } from "node:module";

// Scenario snapshot for the 2026 close. All volumes and architecture bounds
// are assumptions. The runtime engines retain their own generic factors.
const require = createRequire(import.meta.url);
const jiti = createJiti(import.meta.url);
const engine = jiti("../../apps/web/src/lib/environmental-impact-estimator/cleanmymap-cache-energy.ts");
const regional = jiti("../../apps/web/src/lib/environmental-impact-estimator/cleanmymap-cache-regional.ts");
const { models } = require("@ecologits/ecologits.js");

export const scenario = [
  { id: "gpt-6-luna", provider: "openai", upstream: "gpt-6-luna", volume: 100, split: [0.97, 0.025, 0.005], active: [3.8, 11], total: 38 },
  { id: "gpt-5.4-mini", provider: "openai", upstream: "gpt-5.4-mini", volume: 20, split: [0.965, 0.025, 0.01], active: [56, 158], total: null },
  { id: "gemini-3.8-flash", provider: "google_genai", upstream: "gemini-3.8-flash", volume: 20, split: [0.9, 0.09, 0.01], active: [75, 200], total: 750 },
  { id: "gpt-6-sol", provider: "openai", upstream: "gpt-6-sol", volume: 8, split: [0.7, 0.25, 0.05], active: [38, 112], total: 375 },
  { id: "claude-sonnet-5.5", provider: "anthropic", upstream: "claude-sonnet-5-5", volume: 2, split: [0.95, 0.04, 0.01], active: [29, 88], total: 293 },
];

// Immutable scenario snapshot, 2026-12-15. USD per million tokens.
// Changes to the live pricing catalog must never change historical results.
export const tariffSnapshot = Object.freeze({
  "gpt-6-luna": Object.freeze({ read: 0.01, input: 0.10, output: 0.50 }),
  "gpt-5.4-mini": Object.freeze({ read: 0.075, input: 0.75, output: 4.50 }),
  "gemini-3.8-flash": Object.freeze({ read: 0.075, input: 0.75, output: 3.75 }),
  "gpt-6-sol": Object.freeze({ read: 0.20, input: 2, output: 10 }),
  "claude-sonnet-5.5": Object.freeze({ read: 0.10, input: 2, output: 10 }),
});

// Published limits apply to individual requests. Context here is a uniform
// sequence assumption, not an observed maximum. Architecture remains hypothetical.
export const modelLimits = Object.freeze({
  "gpt-6-luna": { context: 1050000, output: 128000, source: "https://developers.openai.com/api/docs/models/gpt-6-luna" },
  "gpt-5.4-mini": { context: 400000, output: 128000, source: "https://developers.openai.com/api/docs/models/gpt-5.4-mini" },
  "gemini-3.8-flash": { context: 1048576, output: 65536, source: "https://aistudio.google.com/docs/models/gemini-3.8-flash" },
  "gpt-6-sol": { context: 1050000, output: 128000, source: "https://developers.openai.com/api/docs/models/gpt-6-sol" },
  "claude-sonnet-5.5": { context: 1000000, output: 128000, source: "https://platform.claude.com/docs/en/models/sonnet-5-5/overview" },
});

export function calculate({ context = 16000, batch = 4, kv = 16, pue = 1.2, cacheFraction = null } = {}) {
  const rows = scenario.map(item => {
    const [r, f, o] = item.split;
    const read = cacheFraction === null ? r : (r + f) * cacheFraction;
    const fresh = r + f - read;
    const split = { read: Math.round(item.volume * 1e9 * read), processed: Math.round(item.volume * 1e9 * fresh), output: Math.round(item.volume * 1e9 * o) };
    const limit = modelLimits[item.id];
    const meanOutput = context * split.output / (split.read + split.processed);
    if (!Number.isSafeInteger(context) || context < 1 || context > limit.context || meanOutput > limit.output)
      throw new Error("MODEL_CONTEXT_LIMIT_EXCEEDED: " + item.id);
    const endpoints = item.active.map(active => {
      const estimate = engine.estimateCacheGpuEnergy({
        split, requests: null, assumedContext: context, batchSize: batch, kvPrecisionBits: kv,
        model: { activeParameters: active * 1e9, totalParameters: (item.total ?? active) * 1e9 },
        architecture: engine.deriveHybridArchitecture(active * 1e9),
      });
      const capacity = estimate.memoryCapacity;
      const qualification = {
        memoryCapacity: capacity, contextQualification: estimate.contextQualification,
        extrapolations: estimate.extrapolations, hardwareScenario: estimate.hardwareScenario,
        modelLimit: limit, assumedContext: context,
        memoryFit: capacity.scenarioBatchFits === false || !capacity.estimatedMeanScenarioBatchFits
          ? "EXCEEDS" : capacity.scenarioBatchFits === true ? "OBSERVED_FIT" : "MEAN_ESTIMATE_FIT",
      };
      return { ...regional.projectRegionalCacheEnergy(estimate.gpuJ, estimate.serverJ, { region: "US", pue, wue: null }), qualification };
    });
    const tariff = tariffSnapshot[item.id];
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
  const compatible = [0, 1].map(i => rows.every(row => row.endpoints[i].qualification.memoryFit !== "EXCEEDS"));
  const mathematical = { low: bounds[0], central, high: bounds[1] };
  return { rows, mathematical, compatible,
    low: compatible[0] ? bounds[0] : null,
    central: compatible.every(Boolean) ? central : null,
    high: compatible[1] ? bounds[1] : null, cachedUsd: sum(r => r.cachedUsd), uncachedUsd: sum(r => r.uncachedUsd) };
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
    sensitivity: { context4000: calculate({ context: 4000 }).central, context32000: calculate({ context: 32000 }),
      context128000: calculate({ context: 128000 }), cache50: calculate({ cacheFraction: 0.5 }).central,
      cache0: calculate({ cacheFraction: 0 }).central, cache100: calculate({ cacheFraction: 1 }).central } }, null, 2));
}
