/** @vitest-environment jsdom */
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PersonalAiReportsMethodTabs } from "./personal-ai-reports-method-tabs";
import { PersonalAiFootprintContent } from "./personal-ai-footprint-content";
import { PersonalAiResultCards } from "./personal-ai-result-cards";
import { AiWorkspaceOutput, PersonalAiEstimatorWorkspace } from "./personal-ai-estimator-workspace";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("@clerk/nextjs", () => ({ useUser: () => ({ isSignedIn: false, isLoaded: true }) }));
vi.mock("./personal-ai-declaration-client", () => ({ PersonalAiDeclarationClient: () => <div data-testid="tokens-mode">Tokens</div> }));
vi.mock("./personal-ai-quick-scenario-client", () => ({ PersonalAiQuickScenarioClient: () => {
  const [value, setValue] = useState("");
  return <div data-testid="weekly-mode"><input aria-label="Usage" value={value} onChange={event => setValue(event.target.value)} />
    <AiWorkspaceOutput><p>Weekly result</p></AiWorkspaceOutput></div>;
} }));
vi.mock("./personal-ai-unified-import", () => ({ PersonalAiUnifiedImport: () => <div data-testid="invoice-mode">Import</div> }));
vi.mock("./training-impact-education", () => ({ TrainingImpactEducation: () => <p>Pedagogical content</p> }));

describe("shared AI estimator workspace", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;
  async function render(node: React.ReactNode) {
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
    await act(async () => root?.render(node));
    return container;
  }
  afterEach(async () => {
    if (root) await act(async () => root?.unmount());
    container?.remove(); root = undefined; container = undefined;
  });
  it("offers three functional modes and keeps their state while switching", async () => {
    const el = await render(<PersonalAiReportsMethodTabs locale="fr" />);
    const radios = [...el.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map(r => r.parentElement?.textContent?.trim())).toEqual(["Nombre de tokens", "Utilisation hebdomadaire", "Import d’une facture"]);
    expect(radios[0]?.checked).toBe(true);
    await act(async () => radios[1]?.click());
    const input = el.querySelector<HTMLInputElement>('input[aria-label="Usage"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "12");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(el.textContent).toContain("Weekly result");
    await act(async () => radios[2]?.click());
    expect(el.textContent).not.toContain("Weekly result");
    expect(el.querySelector('[data-testid="invoice-mode"]')?.parentElement?.hidden).toBe(false);
    await act(async () => radios[1]?.click());
    expect(input.value).toBe("12");
    expect(el.textContent).toContain("Weekly result");
  });
  it("retains input across the two main tabs", async () => {
    const el = await render(<PersonalAiFootprintContent locale="fr" />);
    const tabs = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map(t => t.textContent)).toEqual(["Estimer mon empreinte", "Comprendre la démarche"]);
    await act(async () => el.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]?.click());
    const input = el.querySelector<HTMLInputElement>('input[aria-label="Usage"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "42");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      tabs[1]?.click();
    });
    await act(async () => tabs[0]?.click());
    expect(input.value).toBe("42");
  });
  it("shows three qualified indicators with zero distinct from NA and neutral mixed provenance", async () => {
    const el = await render(<PersonalAiEstimatorWorkspace mode="tokens" onModeChange={() => {}} isFrench
      panels={{ tokens: <PersonalAiResultCards locale="fr" energyKwh={0} carbonKg={null} waterLiters={3} method="mixed" methodLabel="Mixed" />, weekly: null, invoice: null }} />);
    const summary = el.querySelector('[data-testid="personal-ai-result-summary"]')!;
    expect(summary.textContent).toContain("Électricité");
    expect(summary.textContent).toContain("0 kWh");
    expect(summary.textContent).toContain("NA");
    expect(summary.textContent).toContain("Eau");
    expect(summary.textContent).toContain("sources multiples");
  });
});
