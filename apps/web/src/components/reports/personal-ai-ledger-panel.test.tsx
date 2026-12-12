/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PersonalAiLedgerPanel } from "./personal-ai-ledger-panel";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let container: HTMLDivElement;
let root: Root;

async function setValue(element: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

describe("PersonalAiLedgerPanel budget drafts", () => {
  it("discards unsaved drafts when the month or currency selection changes", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ items: [
      { id: "tokens-jan", month_utc: "2098-01-01", metric: "TOKENS", currency: null, target: 21000, alert_enabled: true, alert_percent: 81, revision: 1 },
      { id: "tokens-feb", month_utc: "2098-02-01", metric: "TOKENS", currency: null, target: 1000, alert_enabled: false, alert_percent: 75, revision: 1 },
      { id: "cost-eur", month_utc: "2098-01-01", metric: "COST", currency: "EUR", target: 12.5, alert_enabled: true, alert_percent: 82, revision: 1 },
      { id: "cost-usd", month_utc: "2098-01-01", metric: "COST", currency: "USD", target: 8, alert_enabled: false, alert_percent: 70, revision: 1 },
    ] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<PersonalAiLedgerPanel rows={[]} complete loading={false} error={false} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const month = [...container.querySelectorAll<HTMLInputElement>('input[type="month"]')][0];
    const tokenInputs = () => [...container.querySelectorAll<HTMLInputElement>("input")].filter((input) => input.closest("fieldset")?.querySelector("legend")?.textContent === "Budget de tokens");
    const costInputs = () => [...container.querySelectorAll<HTMLInputElement>("input")].filter((input) => input.closest("fieldset")?.querySelector("legend")?.textContent === "Budget monétaire indépendant");
    const tokenTarget = () => tokenInputs().find((input) => input.closest("label")?.textContent?.includes("Plafond mensuel"))!;
    const tokenThreshold = () => tokenInputs().find((input) => input.closest("label")?.textContent?.includes("Seuil"))!;
    const costTarget = () => costInputs().find((input) => input.closest("label")?.textContent?.includes("Plafond"))!;
    const currency = () => costInputs().find((input) => input.closest("label")?.textContent?.includes("Devise"))!;

    await setValue(month, "2098-01");
    expect(tokenTarget().value).toBe("21000");
    expect(tokenThreshold().value).toBe("81");
    await setValue(tokenTarget(), "23000");
    await setValue(tokenThreshold(), "66");
    await setValue(costTarget(), "20");

    await setValue(month, "2098-02");
    expect(tokenTarget().value).toBe("1000");
    expect(tokenThreshold().value).toBe("75");
    await setValue(month, "2098-01");
    expect(tokenTarget().value).toBe("21000");
    expect(tokenThreshold().value).toBe("81");
    expect(costTarget().value).toBe("12.5");

    await setValue(costTarget(), "99");
    await setValue(currency(), "USD");
    expect(costTarget().value).toBe("8");
    await setValue(currency(), "EUR");
    expect(costTarget().value).toBe("12.5");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.every(([, init]) => !init || init.method === undefined || init.method === "GET")).toBe(true);
  });
});
