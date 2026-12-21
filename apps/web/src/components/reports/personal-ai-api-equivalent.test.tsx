/** @vitest-environment jsdom */
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { calculateApiEquivalent, DEFAULT_API_PRICING, type ApiPricingInput } from "@/lib/environmental-impact-estimator/ai-api-equivalent";
import type { PersonalAiDeclarationDraft } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";
import { setFormControlValue } from "@/__tests__/support/form-control-test-helpers";
import { PersonalAiApiEquivalentCard, PersonalAiApiPricingFields } from "./personal-ai-api-equivalent";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("keeps price details collapsed and distinguishes pending from unavailable", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PersonalAiApiEquivalentCard result={null} locale="en" />));
    expect(host.querySelector("section")?.textContent).toContain("—");
    expect(host.querySelector("details")?.open).toBe(false);
  } finally { await act(async () => root.unmount()); }
});

it("accepts fractional subscription prices and decimal commas", async () => {
  let latest: ApiPricingInput = DEFAULT_API_PRICING;
  function Form() {
    const [value, setValue] = useState(DEFAULT_API_PRICING);
    return <PersonalAiApiPricingFields value={value} locale="en" onChange={next => { latest = next; setValue(next); }} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Form />));
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Subscription for period"]')!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    for (const value of ["12", "12,", "12,5"]) {
      await act(async () => { set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
    }
    expect(input.value).toBe("12.5");
    expect(latest.subscription?.amount).toBe("12.5");
  } finally { await act(async () => root.unmount()); host.remove(); }
});


it("shows qualified tariff assumptions and sources beside the indicative price", async () => {
  const declaration: PersonalAiDeclarationDraft = {
    provider: "OPENAI", source: "MANUAL", sourceVersion: null, provenance: "USER_DECLARED", granularity: "PER_REQUEST",
    periodStartUtc: null, periodEndUtc: null, modelRaw: null, modelCanonical: "openai/gpt-4o", operator: null,
    execution: "CLOUD", inferenceRegion: null, access: "API", requestCount: 1,
    tokens: { inputTotal: 1000, inputUncached: 20, cacheRead: 980, cacheWrite: 0, outputTotal: 10,
      outputVisible: null, outputReasoning: null, reasoningRelation: "INCLUDED" },
    modality: { images: null, audioMinutes: null, videoSeconds: null },
    energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null },
  };
  const result = calculateApiEquivalent(declaration, { ...DEFAULT_API_PRICING, operator: "openai" });
  result.assumptions.push("SCENARIO_TOKEN_SPLIT_ASSUMED", "NO_CACHE_WRITE_ASSUMED");
  const host = document.createElement("div"); const root = createRoot(host);
  try {
    await act(async () => root.render(<PersonalAiApiEquivalentCard result={result} locale="en" />));
    expect(host.textContent).toContain("Scenario token split assumed");
    expect(host.textContent).toContain("No cache writes assumed for pricing");
    expect(host.textContent).toContain("Unit prices");
    expect(host.querySelector('a[href^="https://"]')).not.toBeNull();
    expect(host.textContent).toContain("Net cache saving");
  } finally { await act(async () => root.unmount()); }
});

it("retains explicit pricing settings and clears optional monetary values", async () => {
  let latest = DEFAULT_API_PRICING;
  function Form() {
    const [value, setValue] = useState(DEFAULT_API_PRICING);
    return <PersonalAiApiPricingFields locale="en" value={value} onChange={next => { latest = next; setValue(next); }} />;
  }
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
  const select = async (label: string, value: string) => {
    const control = [...host.querySelectorAll("label")].find(element => element.textContent?.startsWith(label))!.querySelector("select")!;
    await setFormControlValue(control, value);
  };
  try {
    await act(async () => root.render(<Form />));
    await select("API operator", "anthropic"); await select("Pricing mode", "BATCH");
    await select("Pricing basis", "USAGE_PERIOD"); await select("Pricing region", "EU");
    await select("Cache write lifetime", "1h"); await select("Pricing time band", "PEAK");
    await select("Cache mode", "EXPLICIT"); await select("Pricing reasoning mode", "THINKING");
    expect(latest).toMatchObject({ operator: "anthropic", mode: "BATCH", basis: "USAGE_PERIOD", region: "EU",
      cacheTtl: "1h", timeBand: "PEAK", cacheKind: "EXPLICIT", thinkingMode: "THINKING" });
    const numberField = async (label: string, value: string) => {
      const input = [...host.querySelectorAll("label")].find(element => element.textContent?.startsWith(label))!.querySelector("input")!;
      await setFormControlValue(input, value);
    };
    await numberField("Tokens written with 1h lifetime", "10");
    await numberField("Declared uniform input per request", "100");
    await numberField("Cache storage", "12.5");
    expect(latest).toMatchObject({ cacheWrite1h: 10, uniformRequestInputTokens: 100, cacheTokenHours: "12.5" });
    const paid = host.querySelector<HTMLInputElement>('input[aria-label="Amount actually paid"]')!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { set.call(paid, "12.5"); paid.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(latest.paid?.amount).toBe("12.5");
    await act(async () => { set.call(paid, ""); paid.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(latest.paid).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
