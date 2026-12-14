/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PersonalAiReportsMethodTabs } from "./personal-ai-reports-method-tabs";
import { PersonalAiFootprintContent } from "./personal-ai-footprint-content";
import { PersonalAiResultCards } from "./personal-ai-result-cards";
import { useState } from "react";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("@clerk/nextjs", () => ({ useUser: () => ({ isSignedIn: false, isLoaded: true }) }));
vi.mock("./personal-ai-declaration-client", () => ({ PersonalAiDeclarationClient: () => <div data-testid="tokens-mode">Token form</div> }));
vi.mock("./personal-ai-quick-scenario-client", () => ({ PersonalAiQuickScenarioClient: () => { const [value, setValue] = useState(""); return <div data-testid="usage-mode"><label>Usage input<input aria-label="usage input" value={value} onChange={event => setValue(event.target.value)} /></label></div>; } }));
vi.mock("./personal-ai-cleanmymap-panel", () => ({ PersonalAiCleanMyMapPanel: () => <div data-testid="file-mode">Import form</div> }));
vi.mock("./training-impact-education", () => ({ TrainingImpactEducation: () => <p>Pedagogical content</p> }));

describe("unified personal AI input mode", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;
  afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); root = undefined; container = undefined; });

  it("offers the three data modes and switches without unmounting form state", async () => {
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
    await act(async () => root!.render(<PersonalAiReportsMethodTabs locale="fr" />));
    const radios = [...container.querySelectorAll<HTMLInputElement>('input[name="personal-ai-input-mode"]')];
    expect(radios.map(radio => radio.parentElement?.textContent)).toEqual(expect.arrayContaining([
      expect.stringContaining("Je connais mon utilisation"), expect.stringContaining("Je connais mes tokens"), expect.stringContaining("J’ai un fichier de consommation"),
    ]));
    expect(container.querySelector("[data-testid=usage-mode]")?.parentElement?.hasAttribute("hidden")).toBe(false);
    for (const [index, panel] of ["usage-mode", "tokens-mode", "file-mode"].entries()) {
      await act(async () => { radios[index]!.click(); });
      expect(container.querySelector(`[data-testid=${panel}]`)?.parentElement?.hasAttribute("hidden")).toBe(false);
      expect(container.querySelectorAll("[data-testid]")).toHaveLength(3);
    }
    await act(async () => { radios[0]!.click(); });
    expect(container.querySelector("[data-testid=file-mode]")?.parentElement?.hasAttribute("hidden")).toBe(true);
  });

  it("offers exactly two primary tabs and retains estimator input when opening the guidance tab", async () => {
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
    await act(async () => root!.render(<PersonalAiFootprintContent locale="fr" />));
    const tabs = [...container.querySelectorAll('[role="tab"]')];
    expect(tabs.map(tab => tab.textContent)).toEqual(["Estimer mon empreinte", "Comprendre la démarche"]);
    const input = container.querySelector<HTMLInputElement>('input[aria-label="usage input"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "1200"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => { (tabs[1] as HTMLButtonElement).click(); });
    expect(container.querySelector("[role=tabpanel][hidden]")).not.toBeNull();
    await act(async () => { (tabs[0] as HTMLButtonElement).click(); });
    expect(container.querySelector<HTMLInputElement>('input[aria-label="usage input"]')?.value).toBe("1200");
  });

  it("renders three environmental indicators and keeps mixed provenance neutral", async () => {
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
    await act(async () => root!.render(<PersonalAiResultCards locale="fr" energyKwh={1.2} carbonKg={null} waterLiters={3} method="mixed" methodLabel="Résultats mixtes" />));
    expect(container.textContent).toContain("Électricité");
    expect(container.textContent).toContain("Empreinte carbone");
    expect(container.textContent).toContain("Eau");
    expect(container.querySelector("[data-testid=personal-ai-result-summary] article")?.className).toContain("bg-slate-50");
    expect(container.textContent).toContain("NA");
  });
});
