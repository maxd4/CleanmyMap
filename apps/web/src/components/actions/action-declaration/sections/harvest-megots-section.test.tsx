// @vitest-environment jsdom

import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionMegotsCondition } from "@/lib/actions/types";
import { HarvestMegotsSection } from "./harvest-megots-section";

const DEFAULT_MEGOTS_PROPS: React.ComponentProps<typeof HarvestMegotsSection> = {
  wasteMegotsKg: "1.2",
  cigaretteButtsVolumeLiters: "",
  wasteMegotsCondition: "propre",
  cigaretteButtsCount: "",
  megotsKg: 1.2,
  megotsCount: 3000,
  megotsCurrentPerVolunteer: 3000,
  megotsBenchmarkPerVolunteer: 4000,
  megotsBenchmarkSourceCount: 12,
  megotsDeltaPercent: -25,
  megotsComparisonTone: "emerald",
  cigaretteButtsCountProvenance: "weight_converted",
  cigaretteButtsMassProvenance: "measured",
  cigaretteButtsVolumeProvenance: "unknown",
  cigaretteButtsInputSource: "mass",
  cigaretteButtsConversionFormulaVersion: "impact-terrain-2026-butts-mass-v1",
  onMegotsWeightChange: () => undefined,
  onMegotsVolumeChange: () => undefined,
  onMegotsCountChange: () => undefined,
  onMegotsConditionChange: () => undefined,
};

function createMegotsElement(overrides: Partial<React.ComponentProps<typeof HarvestMegotsSection>> = {}) {
  return React.createElement(HarvestMegotsSection, {
    ...DEFAULT_MEGOTS_PROPS,
    ...overrides,
  });
}

function renderMegots(overrides: Partial<React.ComponentProps<typeof HarvestMegotsSection>> = {}) {
  return renderToStaticMarkup(createMegotsElement(overrides));
}

function InteractiveMegots() {
  const [condition, setCondition] = React.useState<ActionMegotsCondition>("propre");
  return createMegotsElement({
    wasteMegotsCondition: condition,
    onMegotsConditionChange: setCondition,
  });
}

describe("HarvestMegotsSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    act(() => root?.unmount());
    document.body.replaceChildren();
  });

  it("keeps the canonical values in a native radio group", () => {
    const markup = renderMegots();

    expect(markup).toContain('id="harvest-megots-condition"');
    expect(markup).not.toContain('role="radiogroup"');
    expect(markup).not.toContain('role="radio"');
    expect(markup.match(/type="radio"/g)).toHaveLength(3);
    expect(markup.match(/name="harvest-megots-condition"/g)).toHaveLength(3);
    expect(markup).toContain('value="propre"');
    expect(markup).toContain('value="humide"');
    expect(markup).toContain('value="mouille"');
    expect(markup).toContain("Propre (sec)");
    expect(markup).toContain("Humide");
    expect(markup).toContain("Mouillé");
  });

  it("selects with a click, exposes focus and preserves the measured mass", () => {
    act(() => {
      root = createRoot(container);
      root.render(<InteractiveMegots />);
    });

    const radios = () => [...container.querySelectorAll<HTMLInputElement>("input[type=radio]")];
    const mass = () => container.querySelector<HTMLInputElement>("#harvest-megots-kg");

    expect(radios()).toHaveLength(3);
    expect(radios().find((radio) => radio.checked)?.value).toBe("propre");
    expect(mass()?.value).toBe("1.2");

    act(() => radios()[1]?.click());
    expect(radios().find((radio) => radio.checked)?.value).toBe("humide");
    expect(mass()?.value).toBe("1.2");

    act(() => radios()[1]?.focus());
    expect(document.activeElement).toBe(radios()[1]);
    expect(radios()[1]?.checked).toBe(true);
  });

  it("routes focused keyboard-style radio activation through the existing condition callback", () => {
    const onConditionChange = vi.fn();
    act(() => {
      root = createRoot(container);
      root.render(<HarvestMegotsSection {...DEFAULT_MEGOTS_PROPS} onMegotsConditionChange={onConditionChange} />);
    });

    const radios = [...container.querySelectorAll<HTMLInputElement>("input[type=radio]")];
    act(() => {
      radios[2]?.focus();
      radios[2]?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    });

    expect(document.activeElement).toBe(radios[2]);
    expect(onConditionChange).toHaveBeenCalledWith("mouille");
  });

  it("keeps a derived quantity distinct from the raw input and preserves provenance", () => {
    const markup = renderMegots();

    expect(markup).toContain('id="harvest-megots-count"');
    expect(markup).toContain('value=""');
    expect(markup).toContain("estimé");
    expect(markup).toContain("Valeur saisie");
    expect(markup).not.toContain("Formule :");
    expect(markup).toContain('id="harvest-megots-condition"');
    expect(markup).toContain('type="radio"');
    expect(markup).not.toContain('id="harvest-megots-count-slider"');
    expect(markup).toContain('data-testid="butts-measurement-visual"');
    expect(markup.match(/data-testid="butts-measurement-visual-icon"/g)).toHaveLength(1);
    expect(markup).not.toContain("Dernière mesure saisie");
    expect(markup).toContain(">Masse</span>");
    expect(markup).toContain('id="harvest-megots-volume"');
    expect(markup).toContain('data-testid="butts-comparison-trend"');
    expect(markup).toContain("par rapport à la moyenne par collecteur");
    expect(markup).not.toContain("unité opérationnelle");
    expect(markup).toContain("Valeur saisie");
    expect(markup).toContain("estimé");
    expect(markup).toContain("appearance-none");
    expect(markup).toContain("text-base");
    expect(markup).toContain("md:grid-cols-2");
    expect(markup).toContain("minmax(4rem,auto)");
    expect(markup).not.toContain('data-testid="butts-comparison-visual"');
    expect(markup).toContain("État des mégots");
    expect(markup).toContain("Jauge indicative : elle ne change pas les valeurs acceptées dans les champs.");
    expect(markup).not.toContain("ne constitue pas");
    expect(markup.indexOf("État des mégots")).toBeLessThan(markup.indexOf(">Nombre</span>"));
    expect(markup).not.toContain("Référence moyenne");
  });
  it("does not present an unqualified historical value as measured", () => {
    const markup = renderMegots({
      cigaretteButtsCountProvenance: "unknown",
      cigaretteButtsMassProvenance: "unknown",
      cigaretteButtsVolumeProvenance: "unknown",
    });

    expect(markup).toContain("À préciser");
    expect(markup).not.toContain("non qualifié");
    expect(markup).not.toContain("mesuré");
  });

  it("shows an explicit zero but does not manufacture one for an absent value", () => {
    const zeroMarkup = renderMegots({
      wasteMegotsKg: "0",
      cigaretteButtsCount: "0",
      megotsKg: 0,
      megotsCount: 0,
      megotsCurrentPerVolunteer: 0,
      megotsBenchmarkPerVolunteer: 4000,
      megotsBenchmarkSourceCount: 12,
      megotsDeltaPercent: -100,
      megotsComparisonTone: "emerald",
      cigaretteButtsCountProvenance: "counted",
      cigaretteButtsMassProvenance: "measured",
      cigaretteButtsConversionFormulaVersion: null,
    });

    expect(zeroMarkup).toContain("0 mégots");
    expect(zeroMarkup).toContain('id="harvest-megots-kg"');
    expect(zeroMarkup).toContain('value="0"');
    expect(zeroMarkup).not.toContain("Non renseigné");
  });

  it("hides the butts comparison when its reference is unavailable", () => {
    const markup = renderMegots({
      megotsKg: null,
      megotsCount: null,
      megotsCurrentPerVolunteer: null,
      megotsBenchmarkPerVolunteer: null,
      megotsBenchmarkSourceCount: 0,
      megotsDeltaPercent: null,
    });

    expect(markup).toContain('data-testid="butts-measurement-visual"');
    expect(markup.match(/data-fill-percent="0"/g)).toHaveLength(1);
    expect(markup).not.toContain('data-testid="butts-comparison-visual"');
    expect(markup).not.toContain("Référence insuffisante");
  });

  it("renders explicit multi-lot sources and counted/estimated totals", () => {
    const markup = renderMegots({
      megotsLots: [
        { id: "counted", source: "count", value: "100", condition: "propre" },
        { id: "volume", source: "volume_l", value: "0.5", condition: "humide" },
      ],
      megotsCounted: 100,
      megotsEstimated: 300,
      megotsMeasuredMassKg: 0,
      megotsEstimatedMassKg: 0.24,
      onAddMegotsLot: () => undefined,
      onUpdateMegotsLot: () => undefined,
      onRemoveMegotsLot: () => undefined,
      onMoveMegotsLot: () => undefined,
    });

    expect(markup).toContain("Une mesure source par lot");
    expect(markup).toContain("100 comptés");
    expect(markup).toContain("300 estimés");
    expect(markup).not.toContain("mégots/L");
    expect(markup).toContain('data-testid="megots-lot-counted"');
    expect(markup).toContain('data-testid="megots-lot-volume"');
    expect(markup).toContain("L estimés");
    expect(markup).toContain("L mesurés");
    expect(markup.indexOf('aria-label="État du lot 1"')).toBeLessThan(markup.indexOf("Valeur Nombre"));
    expect(markup.match(/type="radio"/g)).toHaveLength(3);
    expect(markup).not.toContain('aria-label="État du lot 1" value=');
    expect(markup).not.toContain('id="harvest-megots-count-slider"');
    expect(markup).toContain('readOnly=""');
    expect(markup.indexOf('data-testid="megots-lots-editor"')).toBeLessThan(markup.indexOf('data-testid="butts-measurement-visual"'));
  });

  it("routes lot edits, ordering and removal without editing derived totals", () => {
    const update = vi.fn(), remove = vi.fn(), move = vi.fn(), add = vi.fn();
    act(() => {
      root = createRoot(container);
      root.render(createMegotsElement({
        megotsLots: [
          { id: "a", source: "count", value: "10", condition: "propre", historical: true },
          { id: "b", source: "mass_kg", value: "1", condition: "humide" },
        ],
        onUpdateMegotsLot: update, onRemoveMegotsLot: remove, onMoveMegotsLot: move, onAddMegotsLot: add,
      }));
    });
    const button = (label: string) => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    act(() => button("Descendre le lot 1").click());
    act(() => button("Supprimer le lot 2").click());
    const select = container.querySelector("select")!;
    act(() => { select.value = "volume_l"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    const addButton = [...container.querySelectorAll("button")].find(el => el.textContent === "Ajouter un lot")!;
    act(() => addButton.click());
    expect(move).toHaveBeenCalledWith("a", 1);
    expect(remove).toHaveBeenCalledWith("b");
    expect(update).toHaveBeenCalledWith("a", { source: "volume_l" });
    expect(add).toHaveBeenCalledOnce();
    expect(container.querySelector<HTMLInputElement>("#harvest-megots-count")?.readOnly).toBe(true);
    expect(container.textContent).toContain("états historiques restent inchangés");
  });

  it("keeps historical scalar source fields editable and preserves their provenance", () => {
    const change = vi.fn();
    act(() => { root = createRoot(container); root.render(createMegotsElement({ onMegotsWeightChange: change })); });
    const input = container.querySelector<HTMLInputElement>("#harvest-megots-kg")!;
    expect(input.readOnly).toBe(false);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "2");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(change).toHaveBeenCalledWith("2");
    expect(container.textContent).toContain("Valeur saisie");
  });

  it("does not select dry state implicitly", () => {
    const markup = renderMegots({ wasteMegotsCondition: "" });

    expect(markup.match(/type="radio" checked=""/g)).toBeNull();
  });

  it("shows the single global condition before the lot editor and reads historical conditions", () => {
    const markup = renderMegots({
      wasteMegotsCondition: "",
      megotsLots: [
        { id: "old-dry", source: "count", value: "20", condition: "propre", historical: true },
        { id: "old-wet", source: "mass_kg", value: "0.5", condition: "humide", historical: true },
      ],
      onAddMegotsLot: () => undefined,
      onUpdateMegotsLot: () => undefined,
    });

    expect(markup.indexOf("État des mégots")).toBeLessThan(markup.indexOf("Valeur Nombre"));
    expect(markup).toContain("L’état choisi s’applique aux nouveaux lots");
    expect(markup).toContain("État historique");
    expect(markup.match(/type="radio"/g)).toHaveLength(3);
    expect(markup).not.toContain("État du lot 1</span>");
    expect(markup).not.toContain("État du lot 2</span>");
  });
});
