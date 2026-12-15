/** @vitest-environment jsdom */
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { DEFAULT_API_PRICING, type ApiPricingInput } from "@/lib/environmental-impact-estimator/ai-api-equivalent";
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
