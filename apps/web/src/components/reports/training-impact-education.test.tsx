/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TrainingImpactEducation } from "./training-impact-education";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | undefined;
let container: HTMLDivElement | undefined;
afterEach(async () => { if (root) await act(async () => root?.unmount()); root = undefined; container?.remove(); container = undefined; });

describe("TrainingImpactEducation", () => {
  it("renders bilingual, qualified evidence and dated limits without touching personal accounting", () => {
    const normalizeText = (value: string) => value.replaceAll("&#x27;", "'").replace(/[’‘]/g, "'");
    const fr = normalizeText(renderToStaticMarkup(<TrainingImpactEducation locale="fr" />));
    const en = normalizeText(renderToStaticMarkup(<TrainingImpactEducation locale="en" />));
    expect(fr).toContain("914 kWh en 18 jours");
    expect(fr).toContain("0,03 gCO₂e");
    expect(fr).toContain("1 200 / 0,30 = 4 000");
    expect(fr).toContain("HumanEval 0-shot pass@1");
    expect(fr).toContain("2026-06-24");
    expect(fr).toContain("Source et limites");
    expect(en).toContain("914 kWh over 18 days");
    expect(en).toContain("0.03 gCO₂e");
    expect(en).toContain("1,200 / 0.30 = 4,000");
    expect(en).toContain("Training and inference evidence");
    expect(en).toContain("Occupational exposure index, not a job-loss forecast");
    expect(en).toContain("Read source");
    const dimensions = [
      ["Annotation et modération", "Annotation and moderation", "Les tâches, rémunérations et expositions varient selon le contrat et le pays", "Tasks, pay and exposure vary by contract and country", "aucune quantité universelle par token", "there is no universal quantity per token"],
      ["Captation des gestes et robotisation", "Gesture capture and robotization", "Des projets décrivent la collecte de vidéos de tâches", "Some projects describe task-video collection", "ne prouve ni une pratique universelle ni le remplacement généralisé", "proves neither universal practice nor widespread job replacement"],
      ["Emploi et compétences", "Employment and skills", "les effets dépendent des tâches et du contexte", "Task exposure does not mean a job will disappear", "ni mesure causale", "not a job-loss forecast or causal impact measurement"],
      ["Artistes et droits", "Artists and rights", "Autorisations, attribution et rémunération se discutent", "Consent, attribution and compensation depend", "ne tranche pas les régimes", "does not resolve other jurisdictions"],
      ["Géopolitique", "Geopolitics", "La concentration des capacités et les dépendances stratégiques sont des enjeux", "Concentrated capacity and strategic dependencies are issues", "ne constitue pas une évaluation exhaustive des risques géopolitiques", "not a comprehensive geopolitical risk assessment"],
      ["Gouvernance et droits", "Governance and rights", "Transparence, recours, surveillance et concentration exigent une évaluation par cas", "Transparency, redress, surveillance and concentration require case-specific assessment", "ne certifie pas la conformité", "does not certify a particular system"],
      ["Sols et territoires", "Land and territories", "Emprise, bruit, eau et biodiversité sont des pressions locales mesurables par site", "Land use, noise, water and biodiversity pressures are site-specific", "Synthèse sectorielle", "actual effects depend on location and project"],
      ["Matériaux et déchets électroniques", "Materials and e-waste", "analyse de cycle de vie distincte de l’énergie opérationnelle", "Equipment manufacturing and end of life require lifecycle analysis separate from operational energy", "ne les attribue pas à un modèle IA", "they do not attribute impacts to an AI model"],
      ["Cognition, éducation et information", "Cognition, education and information", "Apprentissage, erreurs, biais et inclusion varient selon l’usage et le protocole étudiés", "Learning, errors, bias and inclusion vary by use and study protocol", "ne mesure pas un effet universel sur les apprentissages", "does not measure a universal learning effect"],
    ];
    for (const [frTitle, enTitle, frDescription, enDescription, frLimit, enLimit] of dimensions) {
      expect(fr).toContain(normalizeText(frTitle)); expect(en).toContain(normalizeText(enTitle));
      expect(fr).toContain(normalizeText(frDescription)); expect(en).toContain(normalizeText(enDescription));
      expect(fr).toContain(normalizeText(frLimit)); expect(en).toContain(normalizeText(enLimit));
    }
    expect(fr).toContain("overflow-x-auto");
    expect(fr).toContain('href="/methodologie"');
    expect(fr).toContain('href="/learn/comprendre"');
    expect(fr).not.toContain("localStorage");
    expect(en).not.toContain("pré-entraînement");
    expect(en).not.toContain("Source documentée (date et limites)");
  });

  it("keeps simulation edits ephemeral and updates allocation, with keyboard-operable controls", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const storageSpy = vi.spyOn(Storage.prototype, "setItem");
    await act(async () => root?.render(<TrainingImpactEducation locale="en" />));
    const training = container.querySelector<HTMLInputElement>('input[aria-label="Fictional training energy (kWh)"]') ?? [...container.querySelectorAll<HTMLInputElement>("input")].find((item) => item.labels?.[0]?.textContent?.includes("Fictional training energy"));
    expect(training).toBeDefined();
    training?.focus();
    expect(document.activeElement).toBe(training);
    const firstSummary = container.querySelector("summary");
    firstSummary?.focus();
    expect(document.activeElement).toBe(firstSummary);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(training, "2400");
      training?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("0.024 kWh/person/day");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(storageSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    storageSpy.mockRestore();
  });
});
