/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PersonalAiCleanMyMapPanel } from "./personal-ai-cleanmymap-panel";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("./personal-ai-inference-import", () => ({ PersonalAiInferenceImport: () => <input aria-label="Request draft" defaultValue="" /> }));
vi.mock("./personal-ai-ccusage-import", () => ({ PersonalAiCcusageImport: () => <input aria-label="Local report draft" /> }));
vi.mock("./personal-ai-import-client", () => ({ PersonalAiImportClient: () => <input aria-label="Provider report draft" /> }));
vi.mock("./personal-ai-cache-results", () => ({ PersonalAiCacheResults: () => null }));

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
