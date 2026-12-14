/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PersonalAiCacheResults } from "./personal-ai-cache-results";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div"); document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

describe("PersonalAiCacheResults hybrid model", () => {
  it("renders the eight auditable energy components and source links", async () => {
    await act(async () => root.render(<PersonalAiCacheResults isFrench input={{ groups: [{
      split: { processed: 100, read: 50, output: 20 }, requests: 1, model: "meta-llama/llama-3.1-70b-instruct",
    }] }} provenance="Codex" />));
    expect(container.textContent).toContain("Scénario GH200 de référence explicite · moteur Vartziotis cache-aware");
    for (const label of ["Prétraitement des entrées nouvelles", "Attention du prétraitement", "Génération des nouveaux tokens",
      "Attention pendant la génération", "Lectures mémoire KV", "Écritures mémoire KV", "Accès aux paramètres", "Serveurs hors GPU"]) {
      expect(container.textContent).toContain(label);
    }
    expect(container.querySelector('a[href="https://arxiv.org/html/2611.20873v1"]')).not.toBeNull();
    expect(container.textContent).toContain("PUE appliqué une fois");
  });

  it("keeps unknown architectures non-calculable", async () => {
    await act(async () => root.render(<PersonalAiCacheResults isFrench input={{ groups: [{
      split: { processed: 100, read: 0, output: 20 }, requests: 1, model: "unlisted/private-model",
    }] }} provenance="CSV" />));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Résultat NA");
  });

  it("qualifies exact input and output lengths per request in the hybrid result", async () => {
    await act(async () => root.render(<PersonalAiCacheResults isFrench input={{ groups: [{
      split: { processed: 100, read: 20, output: 10 }, requests: 1, model: "meta-llama/llama-3.1-70b-instruct",
      requestContextTokens: [120], requestOutputTokens: [10],
    }] }} provenance="JSONL" />));
    expect(container.textContent).toContain("contexte et sortie observés par requête");
  });

  it("requires consent and keeps EcoLogits warning and text-only qualifications visible", async () => {
    await act(async () => root.render(<PersonalAiCacheResults isFrench input={{ groups: [{
      split: { processed: 100, read: 50, output: 20 }, requests: 1, model: "openai/gpt-5.4",
    }] }} provenance="API" />));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Résultat NA");
    expect(container.textContent).toContain("Consentement explicite requis");
    const hypothesis = [...container.querySelectorAll('input[type="checkbox"]')]
      .find(input => input.parentElement?.textContent?.includes("simulation hypothétique")) as HTMLInputElement;
    expect(hypothesis).toBeDefined();
    await act(async () => { hypothesis.click(); });
    expect(container.textContent).toContain("simulation limitée au texte qualifié");
    expect(container.textContent).toContain("model-arch-not-released");
    expect(container.textContent).toContain("model-arch-multimodal");
    expect(container.textContent).toContain("Les intervalles ne sont pas des paramètres confirmés par le fournisseur.");
  });

  it("does not infer an agentic context until the user opts in and exposes the editable assumptions", async () => {
    await act(async () => root.render(<PersonalAiCacheResults isFrench input={{ groups: [{
      split: { processed: 100, read: 50, output: 20 }, requests: null, model: "meta-llama/llama-3.1-70b-instruct",
    }] }} provenance="ccusage" />));
    expect(container.textContent).toContain("Sans nombre de requêtes ni hypothèse agentique explicite, l’agrégat reste NA");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("choisissez explicitement l’hypothèse agentique");
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => { checkbox.click(); });
    expect(container.textContent).toContain("Remplissage hypothétique de la fenêtre effective");
    expect(container.textContent).toContain("25%");
    expect(container.textContent).toContain("50%");
    expect(container.textContent).toContain("90%");
    expect(container.textContent).toContain("Batch supposé");
    expect(container.textContent).toContain("nombre de requêtes hypothétique");
    expect(container.textContent).toContain("Précision KV");
    expect(container.textContent).toContain("PUE du site");
    const sensitivity = [...container.querySelectorAll("button")].find(button => button.textContent?.includes("Sensibilités du scénario"));
    expect(sensitivity).toBeDefined();
    await act(async () => { sensitivity!.click(); });
    expect(container.textContent).toContain("Sensibilité au contexte");
  });

  it("renders the complementary climate contribution and collection owners from the same cache-aware estimate", async () => {
    await act(async () => root.render(<PersonalAiCacheResults isFrench input={{ groups: [{
      split: { processed: 100, read: 50, output: 20 }, requests: 1, model: "meta-llama/llama-3.1-70b-instruct",
    }] }} provenance="API" />));
    expect(container.textContent).toContain("Contributions climatiques");
    expect(container.textContent).toContain("Comparer ce scénario à une collecte illustrative");
    expect(container.textContent).toContain("EcoLogits reste inchangé");
  });
});
