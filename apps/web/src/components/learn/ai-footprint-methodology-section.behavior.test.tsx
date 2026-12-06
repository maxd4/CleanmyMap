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
    expect(host.textContent).toContain("n’est jamais une cible d’économie d’eau");
    expect(host.querySelector('input[type="range"]')).toBeTruthy();
    const residualDestination = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Destination hypothétique du résidu"))?.querySelector("select");
    expect(residualDestination).toBeTruthy();
    expect([...residualDestination!.options].map((option) => option.value)).toContain("INCINERATION_WITH_RECOVERY");
    changeValue(residualDestination!, "LANDFILL");

    for (const policyLabel of ["Plastique (basic_ppe_ok)", "Métal (basic_ppe_with_care)", "Verre (basic_ppe_with_care)"]) {
      const observed = [...host.querySelectorAll("label")]
        .find((label) => label.textContent?.includes(policyLabel))?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      expect(observed).toBeTruthy();
      act(() => { observed!.click(); });
    }
    const glassSafety = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Confirmer que le flux verre"))?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(glassSafety).toBeTruthy();
    act(() => { glassSafety!.click(); });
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

  it("offers the secondary link to the personal declaration page", () => {
    render();
    expect(host.querySelector('a[href="/reports?tab=empreinte-ia"]')?.textContent).toContain("Déclarer et estimer");
  });
});
