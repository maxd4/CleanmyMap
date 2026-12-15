/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { AiCollectionScenarioPanel } from "./ai-collection-scenario-panel";
import { ACTION_WASTE_CHARACTERIZATION_CATEGORIES } from "@/lib/waste";
import { WASTE_CATEGORY_DEFINITIONS } from "@/lib/waste/catalog";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let container: HTMLDivElement;
let root: Root;

async function mount(isFrench = true) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(<AiCollectionScenarioPanel carbonTargetKgCo2e={0} sourceLabel="test" isFrench={isFrench} />); });
}

async function changeInput(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function setCheckbox(labelText: string, checked: boolean) {
  const label = [...container.querySelectorAll("label")].find((candidate) => candidate.textContent?.includes(labelText));
  const input = label?.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!input) throw new Error(`Checkbox not found: ${labelText}`);
  await act(async () => {
    if (input.checked !== checked) input.click();
  });
}

async function observeDefaultCompositionCategories(isFrench = true) {
  await renderCharacterizedSample(isFrench);
  for (const slug of ["plastic", "metal", "glass", "mixed_residual"] as const) {
    const category = WASTE_CATEGORY_DEFINITIONS[slug];
    await setCheckbox(`${category.labels[isFrench ? "fr" : "en"]} (${category.pickupPolicy})`, true);
  }
}

async function renderCharacterizedSample(isFrench = true) {
  await setCheckbox(isFrench ? "Utiliser la composition exploratoire non mesurée" : "Use the unmeasured exploratory composition", false);
  const fieldset = [...container.querySelectorAll("fieldset")].find(element =>
    element.querySelector("legend")?.textContent?.includes(isFrench ? "Composition massique caractérisée" : "Characterized mass composition"));
  const inputs = [...(fieldset?.querySelectorAll<HTMLInputElement>("input") ?? [])].filter(input =>
    input.closest("label")?.textContent?.includes(isFrench ? "Part de la masse (%)" : "Mass share (%)"));
  for (const [slug, value] of [["plastic", "50"], ["metal", "10"], ["glass", "40"]] as const) {
    const index = ACTION_WASTE_CHARACTERIZATION_CATEGORIES.findIndex(category => category.slug === slug);
    if (!inputs[index]) throw new Error("Missing characterized sample input");
    await changeInput(inputs[index], value);
  }
}

async function setLabeledInput(labelText: string, value: string) {
  const label = [...container.querySelectorAll("label")].find((candidate) => candidate.textContent?.includes(labelText));
  const input = label?.querySelector<HTMLInputElement>("input");
  if (!input) throw new Error(`Input not found: ${labelText}`);
  await changeInput(input, value);
}

async function setLabeledSelect(labelText: string, value: string) {
  const label = [...container.querySelectorAll("label")].find((candidate) => candidate.textContent?.includes(labelText));
  const select = label?.querySelector<HTMLSelectElement>("select");
  if (!select) throw new Error(`Select not found: ${labelText}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
});

describe("AiCollectionScenarioPanel interactions", () => {
  it("keeps the reference composition hypothetical and exposes the disputed glass and signed balance", async () => {
    await mount();
    for (const slug of ["plastic", "metal", "glass", "mixed_residual"] as const) {
      const category = WASTE_CATEGORY_DEFINITIONS[slug];
      await setCheckbox(`${category.labels.fr} (${category.pickupPolicy})`, true);
    }
    await setCheckbox("Confirmer que le flux verre", true);
    expect(container.textContent).toContain("Solde climatique exploratoire signé");
    const trace = [...container.querySelectorAll("pre")].find(element => element.textContent?.includes("collection-climate-exploratory-2026.12-v1"));
    expect(trace).toBeTruthy();
    const input = JSON.parse(trace!.textContent!).inputs as { materials: Array<{ material: string; share: number; carbonPerKgMpr: { version: string } | null }> };
    expect(input.materials.find(flow => flow.material === "PLASTIC")?.share).toBeCloseTo(.35);
    expect(input.materials.find(flow => flow.material === "GLASS")?.carbonPerKgMpr?.version).toBe("2021.2-exploratory");
    await setCheckbox("Sensibilité OCDE", true);
    expect(container.textContent).toContain("OECD_SENSITIVITY");
  });
  it("shows a conditional V2 collection projection before local constraints are supplied", async () => {
    await mount(true);
    await act(async () => { root.render(<AiCollectionScenarioPanel carbonTargetKgCo2e={120.75} sourceLabel="test" isFrench compact />); });
    const card = container.querySelector('[data-cmm-card-tone="red"]');
    expect(card?.textContent).toContain("Projection hypothétique");
    expect(card?.textContent).toContain("h-personne");
    expect(card?.textContent).toContain("ne constitue pas une compensation");
  });
  it("renders the mixed-profile and time controls in English", async () => {
    await mount(false);
    await observeDefaultCompositionCategories(false);
    await setCheckbox("Confirm the glass stream", true);
    await setCheckbox("Compare against estimated operational carbon", false);
    expect(container.textContent).toContain("Hypothetical mixed profile");
    expect(container.textContent).toContain("AI consumption and delivery time");
    expect(container.textContent).toContain("Verified cumulative availability");
    expect(container.textContent).toContain("Target / conditional projection / realizable / deviation");
    expect(container.textContent).not.toContain("101 scanned positions");
  });

  it("keeps multi-event feasibility unknown without verified cumulative availability", async () => {
    await mount();
    await setLabeledInput("Nombre de cleanwalks", "3");
    expect(container.textContent).toContain("Disponibilité cumulée inconnue : les événements multiples ne sont pas additionnés.");
    expect(container.textContent).not.toContain("Statut : Scénario réalisable");
  });
  it("updates recycling charts from the existing composition controls and the selected estimate", async () => {
    await mount();
    const cloudEstimate = { executionEnvironment: "cloud_api", physicalTotals: { facilityEnergyKwh: 345, operationalKgCo2e: 120.75 } };
    await act(async () => { root.render(<AiCollectionScenarioPanel carbonTargetKgCo2e={120.75} cloudEstimate={cloudEstimate} sourceLabel="test" isFrench />); });
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setLabeledSelect("Matière déclarée", "ALUMINIUM");
    const graph = () => container.querySelector('[aria-label="Masse collectée indicative actuelle et France"]');
    expect(graph()).toBeTruthy();
    const original = graph()!.textContent;
    const ranking = () => [...container.querySelectorAll("table")].find(table => table.caption?.textContent === "Classement illustratif de matières recyclables");
    expect(ranking()?.querySelector("tbody tr")?.textContent).toContain("Aluminium");
    const metalCard = [...container.querySelectorAll("fieldset div")].find(div => div.querySelector<HTMLSelectElement>(':scope > label select')?.value === "ALUMINIUM");
    const fraction = [...(metalCard?.querySelectorAll("label") ?? [])].find(label => label.textContent?.includes("Part orientée vers le recyclage"))?.querySelector<HTMLInputElement>("input");
    expect(fraction).toBeTruthy();
    await changeInput(fraction!, "10");
    expect(graph()!.textContent).not.toBe(original);
    expect(ranking()?.querySelector("tbody tr")?.textContent).toContain("Plastique");
    const previous = graph()!.textContent;
    await act(async () => { root.render(<AiCollectionScenarioPanel carbonTargetKgCo2e={241.5} cloudEstimate={{ ...cloudEstimate, physicalTotals: { facilityEnergyKwh: 690, operationalKgCo2e: 241.5 } }} sourceLabel="test" isFrench />); });
    expect(graph()!.textContent).not.toBe(previous);
    await setLabeledInput("Part de la masse (%)", "101");
    expect(graph()).toBeNull();
  });

  it("includes the additional residual stream once and requires safe characterization", async () => {
    await mount();
    await renderCharacterizedSample();
    for (const policyLabel of ["Plastique (basic_ppe_ok)", "Métal (basic_ppe_with_care)", "Verre (basic_ppe_with_care)"]) await setCheckbox(policyLabel, true);
    await setCheckbox("Confirmer que le flux verre", true);
    expect(container.textContent).not.toContain("Position choisie");
    await setCheckbox("Déchet résiduel mélangé (basic_ppe_with_care)", true);
    await setLabeledSelect("Matière déclarée", "ALUMINIUM");
    const flows = () => {
      const trace = [...container.querySelectorAll("pre")].find(pre => pre.textContent?.includes("materialCompositionAndRoutes"));
      expect(trace).toBeTruthy();
      return (JSON.parse(trace!.textContent!) as { assumptions: { materialCompositionAndRoutes: Array<{ id: string; share: number; destination: string; carbonPerKgMpr: unknown }> } }).assumptions.materialCompositionAndRoutes;
    };
    expect(flows().find(row => row.id === "mixed-residual-extra")?.share).toBeCloseTo(1 / 3);
    expect(flows().reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1);
    await setLabeledInput("Ordures résiduelles ajoutées (%", "100");
    expect(flows().find(row => row.id === "mixed-residual-extra")?.share).toBeCloseTo(.5);
    await setLabeledSelect("Destination des ordures résiduelles ajoutées", "INCINERATION_WITH_RECOVERY");
    expect(flows().find(row => row.id === "mixed-residual-extra")).toMatchObject({ destination: "INCINERATION_WITH_RECOVERY", carbonPerKgMpr: null });
    await setLabeledInput("Ordures résiduelles ajoutées (%", "0");
    expect(flows().some(row => row.id === "mixed-residual-extra")).toBe(false);
    await setLabeledInput("Ordures résiduelles ajoutées (%", "-1");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("pourcentage d’ordures résiduelles");
    expect(container.textContent).not.toContain("Position choisie");
  });

  it("offers voluntary links to the existing public map and action creation journey", async () => {
    await mount();
    expect(container.querySelector('a[href="/methodologie"]')?.textContent).toContain("Consulter la méthodologie");
    expect(container.querySelector('a[href="/sections/rejoindre-une-action"]')?.textContent).toContain("Trouver une action à rejoindre");
    expect(container.querySelector('a[href="/actions/map"]')?.textContent).toContain("Découvrir les actions sur la carte");
    expect(container.querySelector('a[href="/actions/new"]')?.textContent).toContain("Proposer une action volontaire");
    expect(container.querySelector('a[href="/learn/comprendre"]')?.textContent).toContain("Explorer les ressources pédagogiques");
  });

  it("keeps availability unknown until accessible quantities are declared", async () => {
    await mount();
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setCheckbox("Comparer au carbone opérationnel", false);

    expect(container.textContent).toContain("Statut : Données insuffisantes");
    expect(container.textContent).toContain("Disponibilité localeAucune quantité mesurée fournie");
    expect(container.textContent).toContain("Position choisie · Central");
    expect(container.textContent).toContain("Objectif / projection conditionnelle / réalisable / écart");
    expect(container.textContent).toContain("Eau indépendanteObjectif désactivé");
    expect(container.textContent).toContain("Le proxy de risque hydrique ne mesure pas un volume réellement dépollué");
    expect(container.textContent).toContain("Les objectifs de collecte reposent sur des profils élaborés par GPT-6.2 Sol en raisonnement élevé le 14 décembre 2026.");
    expect(container.textContent).toContain("EcoLogits ne calcule ni ne valide ces objectifs.");
    const traceElement = [...container.querySelectorAll("pre")].find((pre) => pre.textContent?.includes("waterRiskProxy"));
    expect(traceElement).toBeTruthy();
    const trace = JSON.parse(traceElement!.textContent!) as { assumptions: { waterRiskProxy: { value: number; solidity: number } } };
    expect(trace.assumptions.waterRiskProxy).toMatchObject({ value: 500, solidity: 1 });
    await setLabeledInput("Masse totale maximale accessible", "7.5");
    await setLabeledInput("Mégots entiers accessibles", "450");
    expect(container.textContent).toContain("Statut : Scénario réalisable");
  });

  it("keeps budget-mode status tied to the budget result while retaining real independent target status", async () => {
    await mount();
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setCheckbox("Comparer au carbone opérationnel", false);
    await changeInput([...container.querySelectorAll<HTMLInputElement>("input")].find((input) => input.closest("label")?.textContent?.includes("Plafond de temps volontaire"))!, "2");
    await setLabeledSelect("Mode de planification", "budget");

    expect(container.textContent).toContain("Statut : Données insuffisantes");
    expect(container.textContent).not.toContain("Meilleure position parmi les 3 profils mixtes");
    expect(container.textContent).toContain("Mégots indépendantsDonnées insuffisantes");
    expect(container.textContent).toContain("Eau indépendanteObjectif désactivé");
  });

  it("exposes supported planning modes and routes local priorities through the canonical safety classifier", async () => {
    await mount();
    const mode = [...container.querySelectorAll("select")].find((item) => item.getAttribute("aria-label") === "Mode de planification");
    expect(mode).toBeTruthy();
    expect([...mode!.options].map((option) => option.value)).toEqual(["effort", "budget", "local"]);
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setLabeledSelect("Mode de planification", "local");
    await setCheckbox("Pile et batterie (trained_only)", true);
    expect(container.textContent).toContain("Priorité locale déclarée, sans score de toxicité");
    expect(container.textContent).toContain("Plastique");
    expect(container.textContent).toContain("À signaler ou confier à une filière spécialisée: Pile et batterie");
    expect([...container.querySelectorAll("input[type=range]")]).toHaveLength(0);
  });

  it("requires a time cap for the carbon-budget mode", async () => {
    await mount();
    await setLabeledSelect("Mode de planification", "budget");
    expect(container.textContent).toContain("Saisissez un plafond horaire pour calculer ce mode.");
  });

  it("distinguishes an explicitly enabled unknown target from disabled objectives", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<AiCollectionScenarioPanel carbonTargetKgCo2e={null} sourceLabel="test" isFrench />); });
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setCheckbox("Comparer au carbone opérationnel", true);

    expect(container.textContent).toContain("CO₂e indépendantDonnées insuffisantes");
    expect(container.textContent).toContain("Eau indépendanteObjectif désactivé");
  });

  it("accepts editable characterized mass, steel selection and residual uncharacterized mass", async () => {
    await mount();
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setLabeledInput("Part de la masse (%)", "40");
    const materialSelect = [...container.querySelectorAll("label")].find((label) => label.textContent?.includes("Matière déclarée"))?.querySelector<HTMLSelectElement>("select");
    expect(materialSelect).toBeTruthy();
    expect(materialSelect!.value).toBe("");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(materialSelect, "STEEL");
      materialSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("STEEL · metal-recycling");
    expect(container.textContent).toContain("uncharacterized-mass");
    expect(container.textContent).toContain("Carbone connu :");
    expect(container.textContent).toContain("Bilan comparatif de référence");
    expect(container.textContent).toContain("NA");
  });

  it("keeps metallic factors and carbon unknown until steel or aluminium is explicitly selected", async () => {
    await mount();
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);

    const materialSelect = [...container.querySelectorAll("label")].find((label) => label.textContent?.includes("Matière déclarée"))?.querySelector<HTMLSelectElement>("select");
    expect(materialSelect?.value).toBe("");
    const traceElement = [...container.querySelectorAll("pre")].find((pre) => pre.textContent?.includes("METAL_UNQUALIFIED"));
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

  it("rejects composition totals above 100 percent instead of renormalizing them", async () => {
    await mount();
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setLabeledInput("Part de la masse (%)", "101");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("totalisant au plus 100 %");
    expect(container.textContent).not.toContain("Position choisie");
  });

  it("does not treat the illustrative composition as evidence that its categories were observed", async () => {
    await mount();
    expect(container.textContent).toContain("Une catégorie observée ne prouve ni collecte, ni composition, ni recyclabilité.");
    await setCheckbox("Confirmer que le flux verre", true);
    expect(container.textContent).not.toContain("Position choisie");
  });

  it("routes only the selected share to the specialty route and keeps the provider claim off until accepted", async () => {
    await mount();
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setLabeledInput("Part orientée vers la filière spécialisée acceptant les mégots (%)", "70");
    await setCheckbox("Comparer au carbone opérationnel", false);

    const traceElement = [...container.querySelectorAll("pre")].find((pre) => pre.textContent?.includes("specialized-treatment"));
    expect(traceElement).toBeTruthy();
    let trace = JSON.parse(traceElement!.textContent!) as { assumptions: { buttDestinations: Array<{ destination: string; share: number; carbonPerTreatedButt: { value: number } | null; acceptsComparability: boolean }> } };
    expect(trace.assumptions.buttDestinations.map((flow) => flow.share)[0]).toBe(0.7);
    expect(trace.assumptions.buttDestinations.map((flow) => flow.share)[1]).toBeCloseTo(0.3);
    expect(trace.assumptions.buttDestinations[0]?.carbonPerTreatedButt).toBeNull();

    await setCheckbox("J’accepte explicitement de comparer l’allégation fournisseur", true);
    trace = JSON.parse(traceElement!.textContent!) as typeof trace;
    expect(trace.assumptions.buttDestinations[0]?.carbonPerTreatedButt?.value).toBe(0.0035);
    expect(trace.assumptions.buttDestinations[0]?.acceptsComparability).toBe(true);
    expect(trace.assumptions.buttDestinations[1]?.carbonPerTreatedButt).toBeNull();
  });

  it("keeps independent treatment sensitivities and selectable mixed profiles", async () => {
    await mount();
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setLabeledInput("Part orientée vers la filière spécialisée acceptant les mégots (%)", "100");
    await setCheckbox("Comparer au carbone opérationnel", false);
    expect(container.textContent).toContain("60 % (Central)");
    await setLabeledSelect("Profil mixte hypothétique", "butts-dominant");
    expect(container.textContent).toContain("Dominante mégots");
    await setLabeledSelect("Profil mixte hypothétique", "waste-dominant");
    expect(container.textContent).toContain("Dominante déchets");
  });

  it("exposes editable assumptions and reproducible S/I/P sensitivity from the V2 engine", async () => {
    await mount();
    await observeDefaultCompositionCategories();
    await setCheckbox("Confirmer que le flux verre", true);
    await setCheckbox("Comparer au carbone opérationnel", false);

    expect(container.textContent).toContain("Valeurs non calibrées");
    expect(container.textContent).toContain("recycling-fraction (fraction)");
    const trace = [...container.querySelectorAll("pre")].find((pre) => pre.textContent?.includes("wasteRate"));
    expect(trace).toBeTruthy();
    expect(JSON.parse(trace!.textContent!) as { inputs: { wasteRate: number; collectionProfileId: string } }).toMatchObject({ inputs: { wasteRate: 5, collectionProfileId: "central" } });

    const summary = [...container.querySelectorAll("summary")].find((item) => item.textContent?.includes("Sensibilités reproductibles"));
    expect(summary).toBeTruthy();
    await act(async () => summary!.click());
    expect(container.textContent).toContain("Solidité pondérée");
    expect(container.textContent).toContain("I/10");
    expect(container.textContent).toContain("P/10");
    expect(container.textContent).toContain("Hypothèses dominantes");
    expect(container.textContent).toContain("pas des probabilités ou des scores de profil");
  });
});
