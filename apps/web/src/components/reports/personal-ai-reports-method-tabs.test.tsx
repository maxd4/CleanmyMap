/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PersonalAiReportsMethodTabs } from "./personal-ai-reports-method-tabs";
import { PersonalAiFootprintContent } from "./personal-ai-footprint-content";
import { PersonalAiResultCards } from "./personal-ai-result-cards";
import { AiWorkspaceOutput, PersonalAiEstimatorWorkspace } from "./personal-ai-estimator-workspace";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("@clerk/nextjs", () => ({ useUser: () => ({ isSignedIn: false, isLoaded: true }) }));
vi.mock("./personal-ai-declaration-client", () => ({ PersonalAiDeclarationClient: () => <div data-testid="tokens-mode">Tokens</div> }));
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
  it("keeps unavailable modes disabled and never mounts their forms", async () => {
    const el = await render(<PersonalAiReportsMethodTabs locale="fr" />);
    const radios = [...el.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map(r => r.value)).toEqual(["tokens", "weekly", "invoice"]);
    expect(radios.map(r => r.disabled)).toEqual([false, true, true]);
    await act(async () => { radios[1]?.click(); radios[2]?.click(); });
    expect(radios[0]?.checked).toBe(true);
    expect(el.querySelector('[data-testid="tokens-mode"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="weekly-mode"]')).toBeNull();
    expect(el.querySelector('[data-testid="invoice-mode"]')).toBeNull();
  });
  it("retains token input across the two main tabs", async () => {
    const el = await render(<PersonalAiFootprintContent locale="fr" />);
    const tabs = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map(t => t.textContent)).toEqual(["Estimer mon empreinte", "Comprendre la démarche"]);
    await act(async () => root?.render(<PersonalAiFootprintContent locale="fr" />));
    const input = el.querySelector<HTMLInputElement>('input[type="radio"]')!;
    await act(async () => tabs[1]?.click());
    await act(async () => tabs[0]?.click());
    expect(el.querySelector('input[type="radio"]')).toBe(input);
    expect(input.checked).toBe(true);
  });
  it("shows three qualified indicators with zero distinct from NA and neutral mixed provenance", async () => {
    const el = await render(<PersonalAiEstimatorWorkspace mode="tokens" onModeChange={() => {}} isFrench
      panels={{ tokens: { form: <AiWorkspaceOutput><PersonalAiResultCards locale="fr" energyKwh={0} carbonKg={null} waterLiters={3} method="mixed" methodLabel="Mixed" /></AiWorkspaceOutput> } }} />);
    const summary = el.querySelector('[data-testid="personal-ai-result-summary"]')!;
    expect(summary.textContent).toContain("Électricité");
    expect(summary.textContent).toContain("0 kWh");
    expect(summary.querySelector('[aria-label="Valeur indisponible (NA)"]')?.textContent).toBe("NA");
    expect(summary.textContent).toContain("Eau");
    expect(summary.textContent).toContain("3 L");
    expect(summary.textContent).toContain("sources multiples");
    expect([...summary.querySelectorAll("[data-cmm-card-tone]")].map(card => card.getAttribute("data-cmm-card-tone")))
      .toEqual(["slate", "slate", "slate"]);
  });
  it("colors each indicator by its actual source and keeps measurements neutral", async () => {
    const el = await render(<PersonalAiEstimatorWorkspace isFrench panels={{ tokens: { form:
      <AiWorkspaceOutput><PersonalAiResultCards locale="fr" energyKwh={1} carbonKg={2} waterLiters={3}
        method="mixed" methodLabel="Mixed" indicators={{
          facilityEnergyKwh: { method: "ECOLOGITS_DOCUMENTED_ARCHITECTURE" },
          operationalKgCo2e: { method: "GENERIC_FALLBACK" },
          totalWaterLiters: { method: "MEASURED" },
        }} /></AiWorkspaceOutput> } }} />);
    const summary = el.querySelector('[data-testid="personal-ai-result-summary"]')!;
    expect([...summary.querySelectorAll("[data-cmm-card-tone]")].map(card => card.getAttribute("data-cmm-card-tone")))
      .toEqual(["emerald", "sky", "slate"]);
  });

  it("keeps missing and measured methods neutral in the workspace", async () => {
    const el = await render(<PersonalAiEstimatorWorkspace isFrench panels={{ tokens: { form:
      <AiWorkspaceOutput><PersonalAiResultCards locale="fr" energyKwh={0} carbonKg={null} waterLiters={2}
        method="mixed" methodLabel="Mixed" indicators={{
          facilityEnergyKwh: { method: "MEASURED" },
          operationalKgCo2e: { method: "UNAVAILABLE" },
        }} /></AiWorkspaceOutput> } }} />);
    const summary = el.querySelector('[data-testid="personal-ai-result-summary"]')!;
    expect([...summary.querySelectorAll("[data-cmm-card-tone]")].map(card => card.getAttribute("data-cmm-card-tone")))
      .toEqual(["slate", "slate", "slate"]);
    expect(summary.querySelector('[aria-label="Valeur indisponible (NA)"]')?.textContent).toBe("NA");
  });
});
