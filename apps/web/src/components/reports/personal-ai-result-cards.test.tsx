/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { PersonalAiResultCards } from "./personal-ai-result-cards";
import { PersonalAiEstimatorWorkspace } from "./personal-ai-estimator-workspace";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("shows qualified and unavailable indicators in both result placements", async () => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const cards = <PersonalAiResultCards locale="en" method="ecologits" methodLabel="EcoLogits"
    energyKwh={0} carbonKg={2} waterLiters={null} fallbackReason="Reference retained"
    indicators={{ facilityEnergyKwh: { method: "ECOLOGITS_ESTIMATED_ARCHITECTURE" },
      operationalKgCo2e: { method: "CLEANMYMAP_CACHE_HYBRID" }, totalWaterLiters: { method: "UNAVAILABLE" } }} />;
  try {
    await act(async () => root.render(cards));
    expect(host.textContent).toContain("0 kWh");
    expect(host.textContent).toContain("2 kg CO₂e");
    expect(host.textContent).toContain("Unavailable");
    expect(host.textContent).toContain("Reference retained");
    await act(async () => root.render(<PersonalAiEstimatorWorkspace isFrench={false} panels={{ tokens: { form: cards } }} />));
    expect(host.querySelector('[aria-label="Results"]')?.textContent).toContain("EcoLogits");
    expect(host.querySelector('[aria-label="Results"]')?.textContent).toContain("Unavailable");
    await act(async () => root.render(<PersonalAiEstimatorWorkspace isFrench panels={{ tokens: {
      form: <PersonalAiResultCards locale="fr" method="measured" methodLabel="Mesure" energyKwh={1} carbonKg={null} waterLiters={null} />,
    } }} />));
    expect(host.textContent).toContain("Mesure qualifiée");
    await act(async () => root.render(<PersonalAiEstimatorWorkspace isFrench={false} panels={{ tokens: {
      form: <PersonalAiResultCards locale="en" method="mixed" methodLabel="Mixed" energyKwh={null} carbonKg={null} waterLiters={null} />,
    } }} />));
    expect(host.textContent).toContain("Mixed-source result");
    await act(async () => root.render(<PersonalAiEstimatorWorkspace isFrench={false} panels={{ tokens: {
      form: <PersonalAiResultCards locale="en" method="generic" methodLabel="Generic" energyKwh={null} carbonKg={null} waterLiters={null} />,
    } }} />));
    expect(host.textContent).toContain("Generic CleanMyMap scenario");
    await act(async () => root.render(<PersonalAiEstimatorWorkspace isFrench panels={{ tokens: {
      form: <PersonalAiResultCards locale="fr" method="unknown" methodLabel="Indisponible" energyKwh={null} carbonKg={null} waterLiters={null} />,
    } }} />));
    expect(host.textContent).toContain("Données insuffisantes");
  } finally { await act(async () => root.unmount()); host.remove(); }
});
