import { AI_API_PRICING_VERSION, AI_API_TARIFFS, type ApiPriceMode, type ApiRate } from "./ai-api-pricing-catalog";
import type { PersonalAiDeclarationDraft } from "./personal-ai-usage-normalization";

export type ApiMoney = { amount: string; currency: "USD" | "EUR" | "CNY"; tax: "HT" | "TTC" | "UNKNOWN" };
export type ApiPricingInput = {
  operator: string | null; region: string; mode: ApiPriceMode; timeBand: "PEAK" | "OFF_PEAK" | null;
  basis: "CURRENT_LIST" | "USAGE_PERIOD";
  priceAsOf: string | null;
  cacheKind: "IMPLICIT" | "EXPLICIT" | null; thinkingMode: "THINKING" | "NON_THINKING" | null;
  cacheWrite1h: number | null;
  cacheTtl: string | null; cacheTokenHours: string | null; uniformRequestInputTokens: number | null;
  subscription: ApiMoney | null; paid: ApiMoney | null;
  extraUsage?: readonly { kind: "IMAGE_TOKENS" | "AUDIO_TOKENS" | "VIDEO_TOKENS" | "TOOL_CALLS"; quantity: number; unitPrice: string; currency: ApiMoney["currency"]; source: string }[];
};
export const DEFAULT_API_PRICING: ApiPricingInput = { operator: null, region: "GLOBAL", mode: "STANDARD", timeBand: null, basis: "CURRENT_LIST", priceAsOf: null, cacheKind: null, thinkingMode: null, cacheWrite1h: null,
  cacheTtl: null, cacheTokenHours: null, uniformRequestInputTokens: null, subscription: null, paid: null };
export type ApiEquivalent = {
  version: string; status: "CALCULATED" | "ESTIMATED" | "PARTIAL" | "UNAVAILABLE";
  currency: "USD" | "EUR" | "CNY" | null; amount: string | null; components: Record<string, string>;
  withoutCache: string | null; netCacheSaving: string | null; subscriptionRatio: string | null;
  paid: ApiMoney | null; subscription: ApiMoney | null; source: string | null; conditionsSource: string | null;
  verifiedOn: string | null; tariffKey: string | null; assumptions: string[];
  rates?: ApiRate | null; priceDate?: string | null;
};

// Fixed-point arithmetic: rates and fractional quantities have at most 8 decimal places.
const SCALE = BigInt(100000000);
const MONEY_SCALE = SCALE * SCALE * BigInt(1000000);
function fixed(value: string | number): bigint {
  const text = String(value);
  if (!/^\d{1,20}(?:\.\d{1,8})?$/.test(text)) throw new Error("Invalid decimal amount");
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(8, "0"));
}
function decimal(value: bigint, scale = MONEY_SCALE): string {
  const sign = value < BigInt(0) ? "-" : ""; const abs = value < BigInt(0) ? -value : value;
  const places = String(scale).length - 1;
  const fraction = String(abs % scale).padStart(places, "0").replace(/0+$/, "");
  return `${sign}${abs / scale}${fraction ? `.${fraction}` : ""}`;
}
function count(value: number | null | undefined): bigint | null {
  if (value == null) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid token count");
  return BigInt(value);
}
function cost(quantity: bigint, rate: number): bigint { return quantity * fixed(rate) * SCALE; }
function scaleRate(rate: ApiRate, multiplier: number): ApiRate {
  const scale = (n: number) => Math.round(n * multiplier * 100000000) / 100000000;
  return { input: scale(rate.input), output: scale(rate.output), read: rate.read === null ? null : scale(rate.read),
    ...(rate.write ? { write: Object.fromEntries(Object.entries(rate.write).map(([key, value]) => [key, scale(value)])) } : {}),
    ...(rate.storagePerMillionTokenHour === undefined ? {} : { storagePerMillionTokenHour: scale(rate.storagePerMillionTokenHour) }) };
}
function empty(input: ApiPricingInput, reason: string): ApiEquivalent {
  return { version: AI_API_PRICING_VERSION, status: "UNAVAILABLE", currency: null, amount: null, components: {},
    withoutCache: null, netCacheSaving: null, subscriptionRatio: null, paid: input.paid, subscription: input.subscription,
    source: null, conditionsSource: null, verifiedOn: null, tariffKey: null, assumptions: [reason] };
}

function resolveTariff(declaration: PersonalAiDeclarationDraft, pricing: ApiPricingInput) {
  const id = declaration.modelCanonical?.toLowerCase();
  if (!id || declaration.execution === "LOCAL") return empty(pricing, "MODEL_OR_API_UNAVAILABLE");
  let candidates = AI_API_TARIFFS.filter(row => row.modelId.toLowerCase() === id && row.region === pricing.region);
  const operator = pricing.operator ?? declaration.operator;
  const operatorAliases: Record<string, string> = { "openai api": "openai", "anthropic api": "anthropic", "gemini api": "google", "mistral la plateforme": "mistral", "deepseek api": "deepseek", "alibaba cloud model studio": "alibaba" };
  if (operator) {
    const key = operator.trim().toLowerCase();
    candidates = candidates.filter(row => row.operator === (operatorAliases[key] ?? key));
  }
  if (!candidates.length) return empty(pricing, "TARIFF_UNAVAILABLE");
  if (candidates.some(row => row.timeBand)) {
    if (!pricing.timeBand) return empty(pricing, "TIME_BAND_REQUIRED");
    candidates = candidates.filter(row => row.timeBand === pricing.timeBand);
  }
  if (candidates.some(row => row.thinkingMode)) {
    if (!pricing.thinkingMode) return empty(pricing, "THINKING_MODE_REQUIRED");
    candidates = candidates.filter(row => row.thinkingMode === pricing.thinkingMode);
  }
  const start = declaration.periodStartUtc?.slice(0, 10), end = declaration.periodEndUtc?.slice(0, 10);
  if (pricing.basis === "USAGE_PERIOD" && (!start || !end)) return empty(pricing, "HISTORICAL_RATE_UNAVAILABLE");
  const date = pricing.basis === "USAGE_PERIOD" ? start! : pricing.priceAsOf ?? AI_API_PRICING_VERSION.slice(0, 10);
  candidates = candidates.filter(row => date >= row.validFrom && (row.validUntil === null || date < row.validUntil));
  if (!candidates.length) return empty(pricing, "HISTORICAL_RATE_UNAVAILABLE");
  if (candidates.length > 1) return empty(pricing, "AMBIGUOUS_TARIFF");
  const row = candidates[0];
  if (pricing.basis === "USAGE_PERIOD" && row.validUntil && end! > row.validUntil) return empty(pricing, "RATE_CHANGE_REQUIRES_SPLIT");
  const baseTiers = row.modes[pricing.mode];
  if (!baseTiers) return empty(pricing, "MODE_UNAVAILABLE");
  const schedule = row.modeSchedules?.[pricing.mode];
  const entry = schedule?.find(item => date >= item.from && (item.until === null || date < item.until));
  if (schedule && (!entry || pricing.basis === "USAGE_PERIOD" && entry.until && end! > entry.until)) return empty(pricing, "RATE_CHANGE_REQUIRES_SPLIT");
  const tiers = entry ? baseTiers.map(tier => ({ ...tier, rate: scaleRate(tier.rate, entry.multiplier) })) : baseTiers;
  return { row, tiers, operator, date };
}

function resolvePriceRate(declaration: PersonalAiDeclarationDraft, pricing: ApiPricingInput, resolved: Exclude<ReturnType<typeof resolveTariff>, ApiEquivalent>) {
  const { row, tiers, operator } = resolved;
  const t = declaration.tokens;
  const aggregate = t.aggregateTotal ?? ("logicalTotal" in t && typeof t.logicalTotal === "number" && t.inputTotal === null && t.outputTotal === null ? t.logicalTotal : null);
  const totalIn = count(t.inputTotal);
  const read = count(t.cacheRead), write = count(t.cacheWrite), uncached = count(t.inputUncached);
  const out = count(t.outputTotal);
  const assumptions: string[] = [];
  if (!operator) assumptions.push("DIRECT_OPERATOR_ASSUMED");
  if (pricing.basis === "CURRENT_LIST") assumptions.push("CURRENT_LIST_PRICE");
  if (row.timeBand) assumptions.push("TIME_BAND_DECLARED");
  let rate: ApiRate | undefined = tiers[0]?.rate;
  if (tiers.length > 1) {
    const limit = tiers[0].upToInputTokens!;
    const perRequest = declaration.granularity === "PER_REQUEST" || declaration.requestCount === 1 ? t.inputTotal
      : pricing.uniformRequestInputTokens;
    if (perRequest != null) {
      if (pricing.uniformRequestInputTokens != null && declaration.requestCount != null && declaration.granularity !== "PER_REQUEST"
        && BigInt(pricing.uniformRequestInputTokens) * BigInt(declaration.requestCount) !== totalIn) return empty(pricing, "REQUEST_LENGTH_CONTRADICTION");
      rate = tiers.find(tier => tier.upToInputTokens === null || perRequest <= tier.upToInputTokens)?.rate;
    } else if (totalIn === null && aggregate !== null) {
      const scenarioInput = BigInt(aggregate) * BigInt(4) / BigInt(5);
      if (aggregate <= limit) rate = tiers[0].rate;
      else if (declaration.requestCount === 1) rate = tiers.find(tier => tier.upToInputTokens === null || scenarioInput <= BigInt(tier.upToInputTokens))?.rate;
      else if (declaration.requestCount !== null && scenarioInput > BigInt(limit) * BigInt(declaration.requestCount)) return empty(pricing, "PER_REQUEST_TIER_UNKNOWN");
      else { rate = tiers[0].rate; assumptions.push("SHORT_CONTEXT_ASSUMED"); }
    } else if (totalIn === null || totalIn > BigInt(limit)) return empty(pricing, "PER_REQUEST_TIER_UNKNOWN");
  }
  if (!rate) return empty(pricing, "TARIFF_UNAVAILABLE");
  return { t, aggregate, totalIn, read, write, uncached, out, assumptions, rate };
}

function resolveTokenPartition(totalIn: bigint | null, read: bigint | null, write: bigint | null, uncached: bigint | null) {
  const assumptions: string[] = [];
  if (totalIn !== null && (read ?? BigInt(0)) + (write ?? BigInt(0)) + (uncached ?? BigInt(0)) > totalIn) return null;
  let inputPlain = uncached;
  if (totalIn !== null && uncached !== null && read !== null && write === null) write = totalIn - uncached - read;
  if (totalIn !== null && uncached !== null && write !== null && read === null) read = totalIn - uncached - write;
  if ((read !== null && read < BigInt(0)) || (write !== null && write < BigInt(0))) return null;
  if (totalIn !== null && read !== null && write !== null) {
    const remainder = totalIn - read - write;
    if (remainder < BigInt(0) || (uncached !== null && uncached !== remainder)) return null;
    inputPlain ??= remainder;
  }
  if (totalIn !== null && inputPlain === null && read === null && write === null) {
    inputPlain = totalIn; assumptions.push("NO_CACHE_ASSUMED");
  }
  return { inputPlain, read, write, assumptions };
}

function priceComponents(declaration: PersonalAiDeclarationDraft, pricing: ApiPricingInput, currency: ApiMoney["currency"], resolved: Exclude<ReturnType<typeof resolvePriceRate>, ApiEquivalent>, partition: NonNullable<ReturnType<typeof resolveTokenPartition>>) {
  const { t, aggregate, totalIn, out, rate } = resolved;
  const { inputPlain, read, write } = partition;
  const assumptions = [...resolved.assumptions, ...partition.assumptions];
  const components: Record<string, bigint> = {};
  const missing: string[] = [];
  const add = (key: string, quantity: bigint | null, unit: number | null | undefined) => {
    if (quantity === BigInt(0)) components[key] = BigInt(0);
    else if (quantity === null || unit == null) missing.push(key);
    else components[key] = cost(quantity, unit);
  };
  add("input", inputPlain, rate.input);
  if (read !== null) add("cacheRead", read, rate.read);
  else if (!assumptions.includes("NO_CACHE_ASSUMED")) missing.push("cacheRead");
  if (write !== null && pricing.cacheWrite1h !== null) {
    const hour = count(pricing.cacheWrite1h)!;
    if (hour > write) return null;
    add("cacheWrite1h", hour, rate.write?.["1h"]);
    add("cacheWrite", write - hour, rate.write?.[pricing.cacheTtl ?? "standard"]);
  } else if (write !== null) add("cacheWrite", write, rate.write?.[pricing.cacheTtl ?? "standard"]);
  else if (!assumptions.includes("NO_CACHE_ASSUMED") && totalIn === null) missing.push("cacheWrite");
  let output = out;
  if (output === null && t.reasoningRelation === "ADDITIONAL" && t.outputVisible !== null && t.outputReasoning !== null)
    output = count(t.outputVisible)! + count(t.outputReasoning)!;
  if (output === null && t.reasoningRelation === "INCLUDED" && t.outputVisible !== null && t.outputReasoning === 0) output = count(t.outputVisible);
  add("output", output, rate.output);
  if (rate.storagePerMillionTokenHour !== undefined && pricing.cacheTokenHours !== null) {
    components.cacheStorage = fixed(pricing.cacheTokenHours) * fixed(rate.storagePerMillionTokenHour);
  } else if (pricing.cacheTokenHours !== null && pricing.cacheTokenHours !== "0") missing.push("cacheStorage");
  else if (rate.storagePerMillionTokenHour !== undefined && ((read ?? BigInt(0)) > BigInt(0) || (write ?? BigInt(0)) > BigInt(0)) && pricing.cacheKind !== "IMPLICIT") missing.push("cacheStorage");

  if (declaration.modality.images || declaration.modality.audioMinutes || declaration.modality.videoSeconds) missing.push("modalities");
  // Extra usage is only accepted with a sourced unit price in the tariff currency.
  for (const [index, extra] of (pricing.extraUsage ?? []).entries()) {
    if (extra.currency !== currency || !extra.source.startsWith("https://")) { missing.push(`extra:${extra.kind}`); continue; }
    components[`extra:${extra.kind}:${index}`] = count(extra.quantity)! * fixed(extra.unitPrice) * (MONEY_SCALE / SCALE);
  }
  if (aggregate !== null && totalIn === null && out === null) {
    // The total alone cannot establish input, output or caching. Use a qualified 80/20 scenario.
    const total = count(aggregate)!; const inScenario = total * BigInt(4) / BigInt(5);
    if (rate) {
      components.input = cost(inScenario, rate.input); components.output = cost(total - inScenario, rate.output);
      for (let i = missing.length - 1; i >= 0; i--) if (["input", "cacheRead", "cacheWrite", "output"].includes(missing[i])) missing.splice(i, 1);
      assumptions.push("EIGHTY_TWENTY_NO_CACHE");
    }
  }
  return { components, missing, output, assumptions };
}

/** Prices one homogeneous model/operator/period line. Aggregate inputs never establish per-request tiers. */
export function calculateApiEquivalent(declaration: PersonalAiDeclarationDraft, pricing = declaration.apiPricing ?? DEFAULT_API_PRICING): ApiEquivalent {
  const resolved = resolveTariff(declaration, pricing);
  if ("status" in resolved) return resolved;
  const priced = resolvePriceRate(declaration, pricing, resolved);
  if ("status" in priced) return priced;
  const partition = resolveTokenPartition(priced.totalIn, priced.read, priced.write, priced.uncached);
  if (!partition) return empty(pricing, "TOKEN_CONTRADICTION");
  const result = priceComponents(declaration, pricing, resolved.row.currency, priced, partition);
  if (!result) return empty(pricing, "TOKEN_CONTRADICTION");
  const { row, date } = resolved;
  const { totalIn, rate } = priced;
  const { inputPlain, read, write } = partition;
  const { components, missing, output, assumptions } = result;
  const known = Object.values(components).reduce((a, b) => a + b, BigInt(0));
  const amount = Object.keys(components).length ? decimal(known) : null;
  const hypothetical = assumptions.some(item => item !== "CURRENT_LIST_PRICE") || Boolean(declaration.hypotheticalTokenFields?.length)
    || declaration.tokenAllocation?.qualification === "ASSUMPTION";
  const noCacheInput = totalIn !== null ? cost(totalIn, rate.input) : null;
  const extraCost = Object.entries(components).filter(([key]) => key.startsWith("extra:")).reduce((sum, [, value]) => sum + value, BigInt(0));
  const noCache = noCacheInput !== null && output !== null ? noCacheInput + cost(output, rate.output) + extraCost : null;
  const cacheKnown = totalIn !== null && inputPlain !== null && read !== null && write !== null && components.input !== undefined
    && components.cacheRead !== undefined && components.cacheWrite !== undefined && !missing.some(key => ["cacheStorage", "cacheWrite1h"].includes(key));
  const net = cacheKnown ? noCacheInput! - components.input - components.cacheRead - components.cacheWrite - (components.cacheWrite1h ?? BigInt(0)) - (components.cacheStorage ?? BigInt(0)) : null;
  const sub = pricing.subscription;
  const ratio = amount !== null && missing.length === 0 && sub && sub.currency === row.currency && fixed(sub.amount) > BigInt(0)
    ? decimal(known * SCALE / (fixed(sub.amount) * MONEY_SCALE / SCALE), SCALE) : null;
  return { version: AI_API_PRICING_VERSION, status: amount === null ? "UNAVAILABLE" : missing.length ? "PARTIAL" : hypothetical ? "ESTIMATED" : "CALCULATED",
    currency: row.currency, amount, components: Object.fromEntries(Object.entries(components).map(([k, v]) => [k, decimal(v)])),
    withoutCache: noCache === null ? null : decimal(noCache), netCacheSaving: net === null ? null : decimal(net), subscriptionRatio: ratio,
    paid: pricing.paid, subscription: sub, source: row.source, conditionsSource: row.conditionsSource ?? null, verifiedOn: row.verifiedOn,
    rates: rate, priceDate: date,
    tariffKey: `${row.modelId}:${row.operator}:${row.region}:${pricing.mode}:${row.timeBand ?? "ALL"}:${date}:${row.validFrom}`,
    assumptions: [...assumptions, ...(declaration.hypotheticalTokenFields?.length || declaration.tokenAllocation?.qualification === "ASSUMPTION" ? ["HYPOTHETICAL_TOKEN_SPLIT"] : []), ...missing.map(key => `MISSING_${key}`)] };
}

/** Price the same qualified request profiles used by the physical preview. */
export function calculateApiEquivalentForProfile(declaration: PersonalAiDeclarationDraft, profiles: readonly {
  count: number; inputTokens: number; outputTokens: number; cachedTokens?: number; reasoningTokensIncluded?: number;
}[]): ApiEquivalent {
  const tokens = declaration.tokens;
  if (tokens.aggregateTotal == null && tokens.inputTotal == null && tokens.outputTotal == null
    && !("logicalTotal" in tokens && tokens.logicalTotal != null)) return calculateApiEquivalent(declaration);
  if (tokens.inputTotal != null && tokens.outputTotal != null && tokens.cacheRead != null
    && (tokens.cacheWrite != null || tokens.inputUncached != null)) return calculateApiEquivalent(declaration);
  const sum = (field: "inputTokens" | "outputTokens" | "cachedTokens" | "reasoningTokensIncluded") =>
    profiles.every(profile => profile[field] != null) ? profiles.reduce((n, profile) => n + profile.count * (profile[field] ?? 0), 0) : null;
  const inputTotal = tokens.inputTotal ?? sum("inputTokens"), outputTotal = tokens.outputTotal ?? sum("outputTokens"), read = tokens.cacheRead ?? sum("cachedTokens");
  if (inputTotal === null || outputTotal === null || read === null) return calculateApiEquivalent(declaration);
  const projected = { ...declaration, requestCount: profiles.reduce((n, profile) => n + profile.count, 0),
    tokens: { ...tokens, aggregateTotal: undefined, inputTotal, outputTotal, cacheRead: read,
      cacheWrite: tokens.cacheWrite ?? 0, inputUncached: tokens.inputUncached ?? inputTotal - read - (tokens.cacheWrite ?? 0),
      outputReasoning: tokens.outputReasoning ?? sum("reasoningTokensIncluded"), reasoningRelation: "INCLUDED" as const } };
  const result = calculateApiEquivalent(projected);
  return { ...result, status: result.status === "CALCULATED" ? "ESTIMATED" : result.status,
    assumptions: [...result.assumptions, ...(tokens.inputTotal === null || tokens.outputTotal === null || tokens.cacheRead === null ? ["SCENARIO_TOKEN_SPLIT_ASSUMED"] : []), ...(tokens.cacheWrite === null ? ["NO_CACHE_WRITE_ASSUMED"] : [])] };
}

/** Each line retains its own model, operator, dates and qualifications. Currencies never mix. */
export function calculateApiEquivalentBatch(lines: readonly { declaration: PersonalAiDeclarationDraft; pricing: ApiPricingInput;
  reportedCost?: { kind: "BILLED" | "TOOL_REPORTED" | "STORED_LOG"; money: ApiMoney; source: string } | null }[]) {
  const results = lines.map(line => ({ equivalent: calculateApiEquivalent(line.declaration, line.pricing), reportedCost: line.reportedCost ?? null }));
  const totals: Partial<Record<NonNullable<ApiEquivalent["currency"]>, bigint>> = {};
  for (const { equivalent } of results) {
    if (!equivalent.currency || equivalent.amount === null) continue;
    const [whole, fraction = ""] = equivalent.amount.split(".");
    const amount = BigInt(whole) * MONEY_SCALE + BigInt(fraction.padEnd(22, "0"));
    totals[equivalent.currency] = (totals[equivalent.currency] ?? BigInt(0)) + amount;
  }
  return { results, totals: Object.fromEntries(Object.entries(totals).map(([currency, value]) => [currency, decimal(value)])),
    complete: results.length > 0 && results.every(row => row.equivalent.status === "CALCULATED" || row.equivalent.status === "ESTIMATED") };
}

/** Visible-text scenario for the disabled weekly flow. The conversion is supplied and sourced by the caller. */
export function calculateWeeklyApiScenario(declaration: PersonalAiDeclarationDraft, pricing: ApiPricingInput, usage: {
  exchangesPerWeek: number; questionCharacters: number; answerCharacters: number; charactersPerToken: number; source: string;
}) {
  if (!usage.source || !Number.isFinite(usage.charactersPerToken) || usage.charactersPerToken <= 0
    || ![usage.exchangesPerWeek, usage.questionCharacters, usage.answerCharacters].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error("Invalid weekly scenario");
  const inputPerRequest = Math.ceil(usage.questionCharacters / usage.charactersPerToken);
  const input = usage.exchangesPerWeek * inputPerRequest;
  const output = usage.exchangesPerWeek * Math.ceil(usage.answerCharacters / usage.charactersPerToken);
  count(input); count(output);
  const weekly = calculateApiEquivalent({ ...declaration, requestCount: usage.exchangesPerWeek, granularity: "AGGREGATE",
    tokens: { inputTotal: input, inputUncached: input, cacheRead: 0, cacheWrite: 0, outputVisible: output,
      outputReasoning: null, outputTotal: output, reasoningRelation: "INCLUDED" } },
  { ...pricing, uniformRequestInputTokens: inputPerRequest });
  weekly.assumptions.push("WEEKLY_VISIBLE_TEXT_ONLY");
  if (weekly.status === "CALCULATED" || weekly.status === "ESTIMATED") weekly.status = "PARTIAL";
  // 52 weeks / 12 months is a convention. Preserve the exact rational value.
  const monthly = weekly.amount === null ? null : (() => {
    const [whole, fraction = ""] = weekly.amount!.split(".");
    const units = BigInt(whole) * MONEY_SCALE + BigInt(fraction.padEnd(22, "0"));
    return { numerator: decimal(units * BigInt(52)), denominator: "12", currency: weekly.currency };
  })();
  return { weekly, monthly, conversionSource: usage.source, charactersPerToken: usage.charactersPerToken };
}
