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
  { id: "gpt-6-luna", label: "GPT-6 Luna High", provider: "openai", upstream: "gpt-6-luna", volume: 100, split: [0.96, 0.025, 0.015], active: [3.8, 11], total: 38 },
  { id: "gpt-5.4-mini", provider: "openai", upstream: "gpt-5.4-mini", volume: 20, split: [0.965, 0.025, 0.01], active: [56, 158], total: null },
  { id: "gemini-helium-medium", label: "Gemini Helium Moyen", upstream: "gemini-helium", referenceType: "ASSUMPTION/PROXY", source: "https://docs.cloud.google.com/gemini/platform/models/guides/gemini-helium", volume: 22, split: [0.9, 0.09, 0.01], legacyTests: ["gemini-3.8-flash", "gemini-3.1-pro"] },
  { id: "gpt-6-sol", provider: "openai", upstream: "gpt-6-sol", volume: 8, split: [0.7, 0.25, 0.05], active: [38, 112], total: 375 },
  { id: "claude-sonnet-5.5", provider: "anthropic", upstream: "claude-sonnet-5-5", volume: 2, split: [0.95, 0.04, 0.01], active: [29, 88], total: 293 },
];

export const historicalScenario150 = Object.freeze([
  { id: "gpt-6-luna", provider: "openai", upstream: "gpt-6-luna", volume: 100, split: [0.97, 0.025, 0.005], active: [3.8, 11], total: 38 },
  { id: "gpt-5.4-mini", provider: "openai", upstream: "gpt-5.4-mini", volume: 20, split: [0.965, 0.025, 0.01], active: [56, 158], total: null },
  { id: "gemini-3.8-flash", provider: "google_genai", upstream: "gemini-3.8-flash", volume: 20, split: [0.9, 0.09, 0.01], active: [75, 200], total: 750 },
  { id: "gpt-6-sol", provider: "openai", upstream: "gpt-6-sol", volume: 8, split: [0.7, 0.25, 0.05], active: [38, 112], total: 375 },
  { id: "claude-sonnet-5.5", provider: "anthropic", upstream: "claude-sonnet-5-5", volume: 2, split: [0.95, 0.04, 0.01], active: [29, 88], total: 293 },
]);

// Immutable scenario snapshot, 2026-12-15. USD per million tokens.
// Changes to the live pricing catalog must never change historical results.
export const tariffSnapshot = Object.freeze({
  "gpt-6-luna": Object.freeze({ read: 0.01, input: 0.10, output: 0.50 }),
  "gpt-5.4-mini": Object.freeze({ read: 0.075, input: 0.75, output: 4.50 }),
  "gemini-helium-medium": Object.freeze({ read: 0.075, input: 0.75, output: 3.75 }),
  "gemini-3.8-flash": Object.freeze({ read: 0.075, input: 0.75, output: 3.75 }),
  "gpt-6-sol": Object.freeze({ read: 0.20, input: 2, output: 10 }),
  "claude-sonnet-5.5": Object.freeze({ read: 0.10, input: 2, output: 10 }),
});

// Published limits apply to individual requests. Context here is a uniform
// sequence assumption, not an observed maximum. Architecture remains hypothetical.
const modelLimits = Object.freeze({
  "gpt-6-luna": { context: 1050000, output: 128000, source: "https://developers.openai.com/api/docs/models/gpt-6-luna" },
  "gpt-5.4-mini": { context: 400000, output: 128000, source: "https://developers.openai.com/api/docs/models/gpt-5.4-mini" },
  "gemini-3.8-flash": { context: 1048576, output: 65536, source: "https://aistudio.google.com/docs/models/gemini-3.8-flash" },
  "gemini-helium-medium": { context: 1048576, output: 65536, longDecodeOutput: 1048576, source: "https://docs.cloud.google.com/gemini/platform/models/guides/gemini-helium", referenceType: "ASSUMPTION/PROXY" },
  "gpt-6-sol": { context: 1050000, output: 128000, source: "https://developers.openai.com/api/docs/models/gpt-6-sol" },
  "claude-sonnet-5.5": { context: 1000000, output: 128000, source: "https://platform.claude.com/docs/en/models/sonnet-5-5/overview" },
});

const cloudInfrastructure = Object.freeze({
  projectMonths: 8,
  githubActions: Object.freeze({
    observedRunsPerProjectWindow: 2340,
    observedRunsStatus: "OBSERVED",
    observedWindowMonths: 6,
    assumedMinutesPerRun: 6,
    assumedMinutesPerRunStatus: "ASSUMPTION",
    runnerHoursPerMonth: Object.freeze([30, 39, 50]),
    watts: Object.freeze([25, 42.5, 60]),
    azureKgCo2ePerKWh: Object.freeze([0.30, 0.375, 0.45]),
  }),
  supabase: Object.freeze({ region: "eu-west-3", monthlyKWh: Object.freeze([10, 11.5, 13]), mixKgCo2ePerKWh: 0.02, status: "ASSUMPTION/PROXY" }),
  vercel: Object.freeze({ deploymentsPerMonth: 1, monthlyKWh: Object.freeze([0.02, 0.05, 0.09]), mixKgCo2ePerKWh: 0.02, status: "ASSUMPTION" }),
});

export const geminiHeliumReference = Object.freeze({
  contextWindow: 1048576,
  outputMax: 65536,
  longDecodeOutputMax: 1048576,
  apiThinkingLevels: ["MINIMAL", "LOW", "MEDIUM", "HIGH", "XHIGH"],
  antigravityThinkingLevels: ["LOW", "MEDIUM", "HIGH", "XHIGH"],
  tokensPerPrompt: Object.freeze([32000, 16000, 8000]),
  whPerPrompt: Object.freeze([0.10, 0.24, 0.24]),
  co2eGramsPerPrompt: Object.freeze([0.02, 0.03, 0.03]),
  energySource: "https://cloud.google.com/blog/products/infrastructure/measuring-the-environmental-impact-of-ai-inference",
});

function estimateGeminiHelium(item, context) {
  if (context * 2 > geminiHeliumReference.contextWindow) {
    throw new Error("MODEL_CONTEXT_LIMIT_EXCEEDED: " + item.id);
  }
  return geminiHeliumReference.tokensPerPrompt.map((tokensPerPrompt, index) => {
    const promptEquivalents = Math.ceil(item.volume * 1e9 / tokensPerPrompt);
    const energyKwh = promptEquivalents * geminiHeliumReference.whPerPrompt[index] / 1000;
    const co2eKg = promptEquivalents * geminiHeliumReference.co2eGramsPerPrompt[index] / 1000;
    return {
      facilityEnergyKwh: energyKwh,
      co2eKg,
      usaKgCo2e: null,
      franceKgCo2e: energyKwh * 0.02,
      promptEquivalents,
      assumedTokensPerPrompt: tokensPerPrompt,
      reference: {
        status: "ASSUMPTION/PROXY",
        source: geminiHeliumReference.energySource,
        fullStackWhMedian: 0.24,
        activeChipWhMedian: 0.10,
        fullStackGCo2eMedian: 0.03,
      },
    };
  });
}

export function calculate({ context = 16000, batch = 4, kv = 16, pue = 1.2, cacheFraction = null, items = scenario } = {}) {
  const rows = items.map(item => {
    const [r, f, o] = item.split;
    const read = cacheFraction === null ? r : (r + f) * cacheFraction;
    const fresh = r + f - read;
    const split = { read: Math.round(item.volume * 1e9 * read), processed: Math.round(item.volume * 1e9 * fresh), output: Math.round(item.volume * 1e9 * o) };
    const limit = modelLimits[item.id] ?? modelLimits[item.upstream];
    const meanOutput = context * split.output / (split.read + split.processed);
    if (!Number.isSafeInteger(context) || context < 1 || context > limit.context || meanOutput > limit.output)
      throw new Error("MODEL_CONTEXT_LIMIT_EXCEEDED: " + item.id);
    const endpoints = item.referenceType === "ASSUMPTION/PROXY"
      ? estimateGeminiHelium(item, context)
      : item.active.map(active => {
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
        const regionalEstimate = regional.projectRegionalCacheEnergy(estimate.gpuJ, estimate.serverJ, { region: "US", pue, wue: null });
        return { ...regionalEstimate, co2eKg: regionalEstimate.usaKgCo2e, qualification };
      });
    const tariff = tariffSnapshot[item.id] ?? tariffSnapshot[item.upstream];
    if (!tariff || tariff.read === null) throw new Error("Missing standard tariff: " + item.id);
    const cachedUsd = (split.read * tariff.read + split.processed * tariff.input + split.output * tariff.output) / 1e6;
    const uncachedUsd = ((split.read + split.processed) * tariff.input + split.output * tariff.output) / 1e6;
    return {
      id: item.id,
      split,
      endpoints,
      referenceType: item.referenceType ?? "DIRECT",
      legacyTests: item.legacyTests ?? [],
      tariff: { read: tariff.read, input: tariff.input, output: tariff.output },
      cachedUsd,
      uncachedUsd,
    };
  });
  const metricKeys = ["kwh", "usKg", "frKg", "co2eKg", "waterL"];
  const metricValue = (row, endpointIndex, key) => {
    const endpoint = row.endpoints[endpointIndex];
    if (key === "kwh") return endpoint.facilityEnergyKwh;
    if (key === "usKg") return endpoint.usaKgCo2e ?? 0;
    if (key === "frKg") return endpoint.franceKgCo2e ?? 0;
    if (key === "co2eKg") return endpoint.co2eKg ?? 0;
    return endpoint.indirectWaterLiters ?? 0;
  };
  const sum = (select) => rows.reduce((total, row) => total + select(row), 0);
  const low = Object.fromEntries(metricKeys.map(key => [key, sum(row => metricValue(row, 0, key))]));
  const high = Object.fromEntries(metricKeys.map(key => [
    key,
    sum(row => metricValue(row, row.id === "gemini-helium-medium" ? 2 : 1, key)),
  ]));
  const central = Object.fromEntries(metricKeys.map(key => {
    const directLow = sum(row => row.id === "gemini-helium-medium" ? 0 : metricValue(row, 0, key));
    const directHigh = sum(row => row.id === "gemini-helium-medium" ? 0 : metricValue(row, 1, key));
    const heliumCentral = sum(row => row.id === "gemini-helium-medium" ? metricValue(row, 1, key) : 0);
    return [key, Math.sqrt(directLow * directHigh) + heliumCentral];
  }));
  const compatible = [0, 1].map(i => rows.every(row => row.id === "gemini-helium-medium" || row.endpoints[i].qualification.memoryFit !== "EXCEEDS"));
  const mathematical = { low, central, high };
  return { rows, mathematical, compatible,
    low: compatible[0] ? low : null,
    central: compatible.every(Boolean) ? central : null,
    high: compatible[1] ? high : null, cachedUsd: sum(r => r.cachedUsd), uncachedUsd: sum(r => r.uncachedUsd) };
}

export function calculateLunaReasoningDelta(options = {}) {
  const high = calculate(options);
  const mediumItems = scenario.map(item => item.id === "gpt-6-luna"
    ? { ...item, label: "GPT-6 Luna Medium", split: [0.97, 0.025, 0.005] }
    : item);
  const medium = calculate({ ...options, items: mediumItems });
  const boundResult = (bound) => {
    const highValues = high[bound];
    const mediumValues = medium[bound];
    return {
      highKwh: highValues.kwh,
      mediumKwh: mediumValues.kwh,
      energyPercent: (mediumValues.kwh - highValues.kwh) / highValues.kwh * 100,
      highCo2eKg: highValues.co2eKg,
      mediumCo2eKg: mediumValues.co2eKg,
      co2ePercent: (mediumValues.co2eKg - highValues.co2eKg) / highValues.co2eKg * 100,
    };
  };
  return {
    formula: "(Medium - High) / High * 100",
    outputShare: { medium: 0.005, high: 0.015 },
    bounds: { low: boundResult("low"), central: boundResult("central"), high: boundResult("high") },
  };
}

export function calculateCloudInfrastructure() {
  const rows = [0, 1, 2].map(index => {
    const gh = cloudInfrastructure.githubActions;
    const runnerHours = gh.runnerHoursPerMonth[index];
    const githubKWh = runnerHours * gh.watts[index] / 1000;
    const githubKg = githubKWh * gh.azureKgCo2ePerKWh[index];
    const supabaseKWh = cloudInfrastructure.supabase.monthlyKWh[index];
    const vercelKWh = cloudInfrastructure.vercel.monthlyKWh[index];
    const supabaseKg = supabaseKWh * cloudInfrastructure.supabase.mixKgCo2ePerKWh;
    const vercelKg = vercelKWh * cloudInfrastructure.vercel.mixKgCo2ePerKWh;
    return {
      bound: ["low", "central", "high"][index],
      monthlyKWh: githubKWh + supabaseKWh + vercelKWh,
      monthlyKgCo2e: githubKg + supabaseKg + vercelKg,
      projectKWh: (githubKWh + supabaseKWh + vercelKWh) * cloudInfrastructure.projectMonths,
      projectKgCo2e: (githubKg + supabaseKg + vercelKg) * cloudInfrastructure.projectMonths,
      services: {
        githubActions: { runnerHours, kWh: githubKWh, kgCo2e: githubKg },
        supabase: { kWh: supabaseKWh, kgCo2e: supabaseKg },
        vercel: { deploymentsPerMonth: cloudInfrastructure.vercel.deploymentsPerMonth, kWh: vercelKWh, kgCo2e: vercelKg },
      },
    };
  });
  return { rows, water: "NA", tags: ["OBSERVED", "DERIVED", "DECLARED", "ASSUMPTION", "PROXY", "NA"] };
}

export function checkReferences() {
  return scenario.map(item => {
    if (item.referenceType === "ASSUMPTION/PROXY") {
      return { id: item.id, upstream: item.upstream, status: item.referenceType, sources: [item.source], warnings: ["proprietary-architecture"] };
    }
    const ref = models.findModel(item.provider, item.upstream);
    if (!ref) throw new Error("Missing EcoLogits reference: " + item.id);
    const p = ref.architecture.parameters;
    const a = p.active ?? p;
    const active = typeof a === "number" ? [a, a] : [a.min, a.max];
    if (JSON.stringify(active) !== JSON.stringify(item.active) || (p.total ?? null) !== item.total)
      throw new Error("EcoLogits reference drift: " + item.id);
    return { id: item.id, upstream: ref.name, status: item.referenceType ?? "DIRECT", sources: ref.sources, warnings: ref.warnings.map(w => w.code) };
  });
}

if (process.argv[1] && new URL(import.meta.url).pathname.endsWith(process.argv[1].replaceAll("\\", "/").split("/").at(-1))) {
  const summarize = result => ({
    totalTokens: result.rows.reduce((sum, row) => sum + row.split.read + row.split.processed + row.split.output, 0),
    splitTokens: result.rows.reduce((sum, row) => ({
      read: sum.read + row.split.read,
      processed: sum.processed + row.split.processed,
      output: sum.output + row.split.output,
    }), { read: 0, processed: 0, output: 0 }),
    bounds: Object.fromEntries(Object.entries(result.mathematical).map(([bound, values]) => [
      bound,
      Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value.toFixed(2))])),
    ])),
    compatible: result.compatible,
    cachedUsd: result.cachedUsd,
    uncachedUsd: result.uncachedUsd,
  });
  const updated = calculate();
  const heliumRow = updated.rows.find(row => row.id === "gemini-helium-medium");
  const geminiHelium = {
    volumeMd: heliumRow.split.read / 1e9 + heliumRow.split.processed / 1e9 + heliumRow.split.output / 1e9,
    status: heliumRow.referenceType,
    legacyTestsIncluded: heliumRow.legacyTests,
    profile: {
      contextWindow: geminiHeliumReference.contextWindow,
      outputMax: geminiHeliumReference.outputMax,
      longDecodeOutputMax: geminiHeliumReference.longDecodeOutputMax,
      apiThinkingLevels: geminiHeliumReference.apiThinkingLevels,
      antigravityThinkingLevels: geminiHeliumReference.antigravityThinkingLevels,
      source: modelLimits["gemini-helium-medium"].source,
    },
    promptAssumptionBounds: heliumRow.endpoints.map(endpoint => ({
      promptEquivalents: endpoint.promptEquivalents,
      assumedTokensPerPrompt: endpoint.assumedTokensPerPrompt,
      energyKwh: endpoint.facilityEnergyKwh,
      co2eKg: endpoint.co2eKg,
    })),
  };
  const cloud = calculateCloudInfrastructure();
  const iaPlusCloud = Object.fromEntries(["low", "central", "high"].map((bound, index) => {
    const cloudRow = cloud.rows[index];
    return [bound, {
      energyKwh: Number((updated[bound].kwh + cloudRow.projectKWh).toFixed(2)),
      co2eKg: Number((updated[bound].co2eKg + cloudRow.projectKgCo2e).toFixed(2)),
    }];
  }));
  console.log(JSON.stringify({
    references: checkReferences(),
    historical150: summarize(calculate({ items: historicalScenario150 })),
    updated2027: summarize(updated),
    geminiHelium,
    lunaReasoningDelta: calculateLunaReasoningDelta(),
    cloudInfrastructure: cloud,
    iaPlusCloud,
  }, null, 2));
}
