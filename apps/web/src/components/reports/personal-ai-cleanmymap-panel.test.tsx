/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PersonalAiCleanMyMapPanel } from "./personal-ai-cleanmymap-panel";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("./personal-ai-inference-import", () => ({ PersonalAiInferenceImport: () => <input aria-label="Request draft" defaultValue="" /> }));
vi.mock("./personal-ai-ccusage-import", () => ({ PersonalAiCcusageImport: () => <input aria-label="Local report draft" /> }));
vi.mock("./personal-ai-import-client", () => ({ PersonalAiImportClient: () => <input aria-label="Provider report draft" /> }));
vi.mock("./personal-ai-cache-results", () => ({ PersonalAiCacheResults: ({ input }: { input: unknown }) => <output data-testid="cache-input">{JSON.stringify(input)}</output> }));

it("keeps displayed and calculated allocations aligned when switching units or removing the total", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const change = async (control: HTMLInputElement | HTMLSelectElement, value: string) => {
    await act(async () => {
      const prototype = control instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(control, value);
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  try {
    await act(async () => root.render(<PersonalAiCleanMyMapPanel isFrench={false} allowImports={false} />));
    const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(button => button.textContent?.includes("Total + %"))!;
    await act(async () => { tab.click(); });
    const panel = document.getElementById(tab.getAttribute("aria-controls")!)!;
    const field = (label: string) => [...panel.querySelectorAll<HTMLElement>("[data-token-volume]")].find(element => element.querySelector("span")?.textContent === label)!;
    const total = field("Total tokens").querySelector("input")!;
    const cache = field("Cache read");
    const output = field("Output");
    await change(total, "3");
    await change(cache.querySelector("input")!, "50");
    await change(output.querySelector("input")!, "50");
    expect(container.querySelector('[data-testid="cache-input"]')?.textContent).toContain('"processed":0,"read":2,"output":1');
    expect(output.textContent).toContain("1 · actual tokens");
    await change(cache.querySelector("select")!, "TOKENS");
    expect(cache.querySelector("input")!.value).toBe("2");
    await change(cache.querySelector("input")!, "1");
    expect(container.querySelector('[data-testid="cache-input"]')?.textContent).toContain('"processed":0,"read":1,"output":2');
    await change(total, "");
    expect(output.textContent).toContain("NA tokens");
    expect(container.querySelector('[data-testid="cache-input"]')).toBeNull();
    await change(total, "10");
    expect(container.querySelector('[data-testid="cache-input"]')?.textContent).toContain('"processed":4,"read":1,"output":5');
  } finally { await act(async () => root.unmount()); container.remove(); }
});

it("keeps import forms mounted when switching between request and aggregate files", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<PersonalAiCleanMyMapPanel isFrench={false} allowImports importsOnly />));
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    const source = container.querySelector("select")!;
    const request = container.querySelector<HTMLInputElement>('[aria-label="Request draft"]')!;
    request.value = "retained";
    await act(async () => { source.value = "aggregate"; source.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(request.parentElement?.hidden).toBe(true);
    const aggregateSource = container.querySelectorAll("select")[1];
    await act(async () => { aggregateSource.value = "provider"; aggregateSource.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.querySelector('[aria-label="Provider report draft"]')?.parentElement?.hidden).toBe(false);
    await act(async () => { source.value = "requests"; source.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(request.parentElement?.hidden).toBe(false);
    expect(request.value).toBe("retained");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
