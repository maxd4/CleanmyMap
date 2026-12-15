import { ACTION_WASTE_CHARACTERIZATION_CATEGORIES } from "@/lib/waste";
// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { AiFootprintMethodologySection } from "./ai-footprint-methodology-section";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("AiFootprintMethodologySection interactions", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
  });

  function render(): void {
    host = document.createElement("div");
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(<AiFootprintMethodologySection isFrench />);
    });
  }

  function changeValue(element: HTMLInputElement | HTMLSelectElement, value: string): void {
    const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value");
    act(() => {
      descriptor?.set?.call(element, value);
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  it("requires safe glass handling before resolving the independent V2 goals", () => {
    render();
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Une catégorie observée ne prouve ni collecte, ni composition, ni recyclabilité.");
    expect(host.textContent).toContain("aucun facteur ACV comparable n’est disponible");
    expect(host.textContent).toContain("ne constitue jamais une cible d’économie d’eau");
    const planningMode = host.querySelector<HTMLSelectElement>('select[aria-label="Mode de planification"]');
    expect(planningMode).toBeTruthy();
    expect([...planningMode!.options].map((option) => option.value)).toEqual(["effort", "budget", "local"]);
    const mixedProfile = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Profil mixte hypothétique"))?.querySelector("select");
    expect(mixedProfile).toBeTruthy();
    changeValue(mixedProfile!, "butts-dominant");
    const residualDestination = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Destination hypothétique du résidu"))?.querySelector("select");
    expect(residualDestination).toBeTruthy();
    expect([...residualDestination!.options].map((option) => option.value)).toContain("INCINERATION_WITH_RECOVERY");
    changeValue(residualDestination!, "LANDFILL");

    for (const policyLabel of ["Plastique (basic_ppe_ok)", "Métal (basic_ppe_with_care)", "Verre (basic_ppe_with_care)", "Déchet résiduel mélangé (basic_ppe_with_care)"]) {
      const observed = [...host.querySelectorAll("label")]
        .find((label) => label.textContent?.includes(policyLabel))?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      expect(observed).toBeTruthy();
      act(() => { observed!.click(); });
    }
    const metalMaterial = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Matière déclarée"))?.querySelector<HTMLSelectElement>("select");
    expect(metalMaterial).toBeTruthy();
    expect(metalMaterial!.value).toBe("");
    changeValue(metalMaterial!, "STEEL");
    const glassSafety = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Confirmer que le flux verre"))?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(glassSafety).toBeTruthy();
    act(() => { glassSafety!.click(); });
    const carbonComparison = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Comparer au carbone opérationnel"))?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(carbonComparison).toBeTruthy();
    act(() => { if (carbonComparison!.checked) carbonComparison!.click(); });
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Données insuffisantes");
    const availableMass = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Masse totale maximale accessible"))?.querySelector("input");
    const availableButts = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Mégots entiers accessibles"))?.querySelector("input");
    expect(availableMass).toBeTruthy();
    expect(availableButts).toBeTruthy();
    changeValue(availableMass!, "7.5");
    changeValue(availableButts!, "450");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Scénario réalisable");
    expect(host.textContent).toContain("Position choisie");
    expect(host.textContent).toContain("CO₂e indépendant");
    expect(host.textContent).toContain("Eau indépendante");
    expect(host.textContent).toContain("Mégots indépendants");
    expect(host.textContent).toContain("NA");

    const buttGoal = [...host.querySelectorAll("label")].find((label) => label.textContent?.includes("Objectif de mégots entiers"))?.querySelector("input");
    expect(buttGoal).toBeTruthy();
    changeValue(buttGoal!, "2.5");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("entier positif ou nul");
    changeValue(buttGoal!, "100");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("keeps metallic contributions unavailable until steel or aluminium is selected", () => {
    render();
    const reference = [...host.querySelectorAll("label")].find(label => label.textContent?.includes("Utiliser la composition exploratoire non mesurée"))?.querySelector<HTMLInputElement>("input");
    expect(reference).toBeTruthy();
    act(() => { reference!.click(); });
    const massInputs = [...host.querySelectorAll<HTMLInputElement>("fieldset input")].filter(input => input.closest("label")?.textContent?.includes("Part de la masse (%)"));
    expect(massInputs.length).toBeGreaterThanOrEqual(3);
    for (const slug of ["plastic", "metal", "glass"]) {
      const index = ACTION_WASTE_CHARACTERIZATION_CATEGORIES.findIndex(category => category.slug === slug);
      changeValue(massInputs[index], "20");
    }
    for (const policyLabel of ["Plastique (basic_ppe_ok)", "Métal (basic_ppe_with_care)", "Verre (basic_ppe_with_care)", "Déchet résiduel mélangé (basic_ppe_with_care)"]) {
      const observed = [...host.querySelectorAll("label")]
        .find((label) => label.textContent?.includes(policyLabel))?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      expect(observed).toBeTruthy();
      act(() => { observed!.click(); });
    }
    const glassSafety = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Confirmer que le flux verre"))?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(glassSafety).toBeTruthy();
    act(() => { glassSafety!.click(); });

    const materialSelect = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Matière déclarée"))?.querySelector<HTMLSelectElement>("select");
    expect(materialSelect?.value).toBe("");
    const traceElement = [...host.querySelectorAll("pre")].find((pre) => pre.textContent?.includes("METAL_UNQUALIFIED"));
    expect(traceElement).toBeTruthy();
    const trace = JSON.parse(traceElement!.textContent!) as {
      assumptions: { materialCompositionAndRoutes: Array<{ id: string; material: string; carbonPerKgMpr: unknown; fossilEnergyPerKgMpr: unknown }> };
      factors: Array<{ id: string }>;
      resultSelection: { selectedResult: { carbon: { total: number | null } } };
    };
    const metalFlows = trace.assumptions.materialCompositionAndRoutes.filter((flow) => flow.id.startsWith("metal-"));
    expect(metalFlows.length).toBeGreaterThan(0);
    expect(metalFlows.every((flow) => flow.material === "METAL_UNQUALIFIED" && flow.carbonPerKgMpr === null && flow.fossilEnergyPerKgMpr === null)).toBe(true);
    expect(trace.factors.some((factor) => factor.id === "ademe-bnr-aluminium-incorporation-2021" || factor.id === "ademe-bnr-steel-incorporation-2021")).toBe(false);
    expect(trace.resultSelection.selectedResult.carbon.total).toBeNull();
  });

  it("offers the secondary link to the personal declaration page", () => {
    render();
    expect(host.querySelector('a[href="/reports?tab=empreinte-ia"]')?.textContent).toContain("Déclarer et estimer");
  });

  it("shows localized validation errors for invalid intermediate token and PUE values", () => {
    render();
    const total = [...host.querySelectorAll<HTMLInputElement>('input[type="number"]')]
      .find((item) => item.closest("label")?.textContent?.includes("Volume total de tokens"))!;
    changeValue(total, "");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("valeur requise");
    changeValue(total, "1000");
    const tokenInputs = [...host.querySelectorAll<HTMLInputElement>('input[type="number"]')];
    changeValue(tokenInputs.find((item) => item.closest("label")?.textContent?.includes("Tokens d’entrée"))!, "400");
    changeValue(tokenInputs.find((item) => item.closest("label")?.textContent?.includes("Tokens de sortie"))!, "500");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("doivent égaler le total déclaré");
    changeValue(tokenInputs.find((item) => item.closest("label")?.textContent?.includes("Tokens de sortie"))!, "600");
    const pue = [...host.querySelectorAll<HTMLInputElement>('input[type="number"]')]
      .find((item) => item.closest("label")?.textContent?.includes("PUE déclaré"))!;
    changeValue(pue, "9");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("PUE doit être compris entre 1 et 5");
  });

  it("reports invalid PUE in English without breaking the interactive section", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    act(() => { root = createRoot(host); root.render(<AiFootprintMethodologySection isFrench={false} />); });
    const total = [...host.querySelectorAll<HTMLInputElement>('input[type="number"]')]
      .find((item) => item.closest("label")?.textContent?.includes("Total tokens"))!;
    changeValue(total, "");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Total tokens: value is required.");
    changeValue(total, "1000");
    const pue = [...host.querySelectorAll<HTMLInputElement>('input[type="number"]')]
      .find((item) => item.closest("label")?.textContent?.includes("PUE"))!;
    changeValue(pue, "0.5");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("PUE must be between 1 and 5");
  });

  it("recalculates the 15-billion GPT-6 Luna sensitivity and passes its central value to collection V2", () => {
    render();
    const model = [...host.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Modèle et version"))!;
    changeValue(model, "openai/gpt-6-luna");
    const total = [...host.querySelectorAll<HTMLInputElement>('input[type="number"]')].find((item) => item.closest("label")?.textContent?.includes("Volume total de tokens"))!;
    changeValue(total, "15000000000");
    const effort = [...host.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Niveau natif"))!;
    changeValue(effort, "high");
    expect(host.textContent).toContain("U2 · profil hypothétique qualifié");
    expect(host.textContent).toContain("Repli générique CleanMyMap");
    const architectureOptIn = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(architectureOptIn.checked).toBe(false);
    act(() => architectureOptIn.click());
    expect(host.textContent).toContain("EcoLogits sur architecture estimée");
    expect(host.textContent).toContain("aucun multiplicateur énergétique");
    expect(total.value).toBe("15000000000");
    expect(host.textContent).toContain("Objectifs illustratifs de collecte de déchets et de mégots");
    expect(host.textContent).toContain("Objectif de mégots entiers");
  });
});
