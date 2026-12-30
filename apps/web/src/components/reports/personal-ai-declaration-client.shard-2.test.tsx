/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalAiDeclarationClient } from "./personal-ai-declaration-client";
import { PersonalAiQuickScenarioClient } from "./personal-ai-quick-scenario-client";
import { calculatePersonalAiDeclaration, parsePersonalAiDeclaration } from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { estimatePersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";
import { setFormControlValue } from "@/__tests__/support/form-control-test-helpers";

function requireTestValue<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Required test value was not found.");
  }
  return value;
}

vi.mock("@/lib/environmental-impact-estimator/personal-ai-scenario-estimator", async importOriginal => {
  const original = await importOriginal<typeof import("@/lib/environmental-impact-estimator/personal-ai-scenario-estimator")>();
  return { ...original, estimatePersonalAiScenarioMatrix: vi.fn(original.estimatePersonalAiScenarioMatrix) };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.setConfig({ testTimeout: 20000 });

const clerk = vi.hoisted(() => ({ useUser: vi.fn() }));
vi.mock("@clerk/nextjs", () => ({ useUser: clerk.useUser }));
vi.mock("next/navigation", async importOriginal => ({
  ...await importOriginal<typeof import("next/navigation")>(), useRouter: () => ({ push: vi.fn() }),
}));

let container: HTMLDivElement;
let root: Root;

function mount(element: ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  return act(async () => { root.render(element); });
}

async function click(button: HTMLButtonElement) {
  await act(async () => { button.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
}

async function awaitPreview() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 450)); });
}

async function enterText(input: HTMLInputElement, value: string) {
  if (!input) throw new Error("Input not found");
  await setFormControlValue(input, value);
}

async function selectLabeled(labelText: string, value: string) {
  const control = [...container.querySelectorAll<HTMLSelectElement>("select")]
    .find((select) => select.closest("label")?.textContent?.includes(labelText));
  if (!control) throw new Error(`Select not found: ${labelText}`);
  await setFormControlValue(control, value);
  return control;
}

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

describe("personal AI declaration client", () => {

  beforeEach(() => {
    vi.mocked(estimatePersonalAiScenarioMatrix).mockClear();
    clerk.useUser.mockReturnValue({ isSignedIn: true, isLoaded: true, user: { id: "account-a" } });
  });

  it("renders the saved snapshot trace after the temporary scenario matrix is cleared", async () => {
    let stored: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      if (String(input) === "/api/personal-ai/declarations?limit=50") return new Response(JSON.stringify({ items: stored ? [stored] : [], hasMore: false }), { status: 200 });
      const declaration = parsePersonalAiDeclaration(JSON.parse(String(init.body)));
      const snapshot = calculatePersonalAiDeclaration(declaration).snapshot;
      stored = { id: "snapshot-trace", status: "ACTIVE", declaration, snapshot, created_at: "2026-12-07T00:00:00.000Z" };
      return new Response(JSON.stringify({ item: stored }), { status: method === "POST" ? 201 : 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient locale="en" />);
    await enterText(requireTestValue(container.querySelector<HTMLInputElement>("[data-token-volume] input")), "1000");
    await awaitPreview();
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")));
    expect(container.textContent).toContain("Scientific trace of the saved snapshot");
    const savedRow = container.querySelector('[data-declaration-id="snapshot-trace"]');
    expect(savedRow?.textContent).toContain("Complete structured trace");
    expect(savedRow?.textContent).toContain("Operational emissions");
    expect(savedRow?.textContent).toContain("Unavailable (NA)");
  });

  it("round-trips the chosen 15-billion-token profile through server save and edit", async () => {
    let stored: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      if (String(input) === "/api/personal-ai/declarations?limit=50") return new Response(JSON.stringify({ items: stored ? [stored] : [], hasMore: false }), { status: 200 });
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      const raw = method === "PATCH" ? body.declaration as Record<string, unknown> : body;
      const declaration = parsePersonalAiDeclaration(raw);
      const calculated = calculatePersonalAiDeclaration(declaration);
      stored = { id: "scenario-roundtrip", status: "ACTIVE", declaration, snapshot: calculated.snapshot, created_at: "2026-12-07T00:00:00.000Z" };
      return new Response(JSON.stringify({ item: stored }), { status: method === "POST" ? 201 : 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient />);

    const setInput = requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")).set);
    const model = requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")].filter((item) => item.closest("label")?.textContent?.includes("Modèle exact et version")).at(-1));
    await act(async () => { requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")).set).call(model, "openai/gpt-6-luna"); model.dispatchEvent(new Event("change", { bubbles: true })); });
    const total = requireTestValue([...container.querySelectorAll<HTMLInputElement>('[data-token-volume] input')].find((item) => item.closest("label")?.textContent?.includes("Total de tokens période")));
    await act(async () => { setInput.call(total, "15000000000"); total.dispatchEvent(new Event("input", { bubbles: true })); });
    const advanced = requireTestValue(container.querySelector("details"));
    await act(async () => { advanced.open = true; advanced.dispatchEvent(new Event("toggle", { bubbles: true })); });
    const effort = requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Niveau de raisonnement")));
    await act(async () => { requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")).set).call(effort, "high"); effort.dispatchEvent(new Event("change", { bubbles: true })); });
    const region = requireTestValue([...container.querySelectorAll<HTMLInputElement>('input[type="text"]')].find((item) => item.closest("label")?.textContent?.includes("Région physique")));
    await act(async () => { setInput.call(region, "FR"); region.dispatchEvent(new Event("change", { bubbles: true })); });
    await awaitPreview();
    const profile = requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Profil représentatif")));
    await act(async () => { requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")).set).call(profile, "U3"); profile.dispatchEvent(new Event("change", { bubbles: true })); });
    const requestCount = requireTestValue([...container.querySelectorAll<HTMLInputElement>('input[type="number"]')].find((item) => item.closest("label")?.textContent?.includes("Nombre de requêtes déclaré")));
    await act(async () => { setInput.call(requestCount, "12"); requestCount.dispatchEvent(new Event("input", { bubbles: true })); });
    await awaitPreview();
    const recalculatedProfile = requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Profil représentatif")));
    expect(recalculatedProfile.value).toBe("U3");
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")));
    const savedDeclaration = (requireTestValue<Record<string, unknown>>(stored).declaration as ReturnType<typeof parsePersonalAiDeclaration>);
    expect(savedDeclaration.scenarioSelection).toMatchObject({ usageProfileId: "U3", usageProfileQualification: "ASSUMPTION", nativeReasoningLevel: "high", nativeReasoningQualification: "DOCUMENTED", pue: 1.15, pueQualification: "ASSUMPTION" });
    const savedSnapshot = requireTestValue<Record<string, unknown>>(stored).snapshot as ReturnType<typeof calculatePersonalAiDeclaration>["snapshot"];
    expect(savedSnapshot.physicalTotals).toEqual(calculatePersonalAiDeclaration(savedDeclaration).snapshot.physicalTotals);
    const collectionTarget = [...container.querySelectorAll("p")].find((paragraph) => paragraph.textContent?.includes("Source de la cible"))?.textContent;
    expect(collectionTarget).toContain(`CO₂e IA : ${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(requireTestValue(savedSnapshot.physicalTotals.operationalKgCo2e))} kg`);

    act(() => { root.unmount(); container.remove(); });
    await mount(<PersonalAiDeclarationClient />);
    await click(requireTestValue([...requireTestValue(container.querySelector('[data-declaration-id="scenario-roundtrip"]')).querySelectorAll("button")].find((button) => button.textContent?.trim() === "Modifier")));
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer la modification")));
    expect((requireTestValue<Record<string, unknown>>(stored).declaration as ReturnType<typeof parsePersonalAiDeclaration>).scenarioSelection).toEqual(savedDeclaration.scenarioSelection);
    expect((requireTestValue<Record<string, unknown>>(stored).snapshot as ReturnType<typeof calculatePersonalAiDeclaration>["snapshot"]).physicalTotals).toEqual(calculatePersonalAiDeclaration(requireTestValue<Record<string, unknown>>(stored).declaration as ReturnType<typeof parsePersonalAiDeclaration>).snapshot.physicalTotals);
  });

  it("preserves the local default PUE and its assumption qualification through edit and recalculation", async () => {
    let stored: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url === "/api/personal-ai/declarations?limit=50") return new Response(JSON.stringify({ items: stored ? [stored] : [], hasMore: false }), { status: 200 });
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      const draft = init.method === "PATCH" ? body.declaration as Record<string, unknown> : body;
      const declaration = parsePersonalAiDeclaration(draft);
      stored = { id: "local-pue", status: "ACTIVE", declaration, snapshot: calculatePersonalAiDeclaration(declaration).snapshot, created_at: "2026-12-07T00:00:00.000Z" };
      return new Response(JSON.stringify({ item: stored }), { status: init.method === "POST" ? 201 : 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient />);

    const environment = requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")].filter((item) => item.closest("label")?.textContent?.includes("Environnement")).at(-1));
    await act(async () => { requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")).set).call(environment, "LOCAL"); environment.dispatchEvent(new Event("change", { bubbles: true })); });
    await enterText(requireTestValue(container.querySelector<HTMLInputElement>("[data-token-volume] input")), "1000");
    await awaitPreview();
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")));
    const saved = requireTestValue<Record<string, unknown>>(stored).declaration as ReturnType<typeof parsePersonalAiDeclaration>;
    expect(saved.scenarioSelection).toMatchObject({ pue: 1, pueQualification: "ASSUMPTION" });

    await click(requireTestValue([...requireTestValue(container.querySelector('[data-declaration-id="local-pue"]')).querySelectorAll("button")].find((button) => button.textContent?.trim() === "Modifier")));
    const requests = [...container.querySelectorAll<HTMLInputElement>('input[type="number"]')];
    const count = requireTestValue(requests.find((item) => item.closest("label")?.textContent?.includes("Nombre de requêtes déclaré")));
    await act(async () => { requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")).set).call(count, "2"); count.dispatchEvent(new Event("input", { bubbles: true })); });
    await awaitPreview();
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer la modification")));
    expect((requireTestValue<Record<string, unknown>>(stored).declaration as ReturnType<typeof parsePersonalAiDeclaration>).scenarioSelection).toMatchObject({ pue: 1, pueQualification: "ASSUMPTION" });
  });

  it("offers reimport instead of generic editing for a stored import", async () => {
    const imported = {
      id: "imported-declaration-1", source_identity_hash: "a".repeat(64), status: "ACTIVE",
      declaration: { provider: "OPENAI", source: "PROVIDER_EXPORT", periodStartUtc: null, periodEndUtc: null, tokens: { logicalTotal: 15_000_000_000 } },
      snapshot: { physicalTotals: { operationalKgCo2e: 0.42, totalWaterLiters: null }, methodologyTrace: { version: "fixture-v1" } },
      created_at: "2026-11-22T00:00:00.000Z",
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [imported], hasMore: false }), { status: 200 })));

    await mount(<PersonalAiDeclarationClient />);

    const row = container.querySelector('[data-declaration-id="imported-declaration-1"]');
    expect(row?.textContent).toContain("réimportez la source");
    expect(row?.textContent).toContain("tokens : 15 000 000 000");
    expect([...requireTestValue(row).querySelectorAll("button")].some((button) => button.textContent?.trim() === "Modifier")).toBe(false);
    expect([...requireTestValue(row).querySelectorAll("button")].some((button) => button.textContent?.trim() === "Exclure")).toBe(true);

    const source = container.querySelector<HTMLSelectElement>("#ai-collection-source-title + select")
      ?? [...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => [...select.options].some((option) => option.value === imported.id));
    expect(source).toBeTruthy();
    expect([...requireTestValue(source).options].map((option) => option.value)).toEqual(["", imported.id]);
    await act(async () => {
      requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")).set).call(source, imported.id);
      requireTestValue(source).dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("PROVIDER_EXPORT");
    expect(container.textContent).toContain("0,42 kg");
    expect(container.textContent).toContain("une seule estimation IA sélectionnée");
  });

  it("updates status, paginates history and deletes only after explicit confirmation", async () => {
    const item = {
      id: "manual-1", status: "ACTIVE", source_identity_hash: "a".repeat(64),
      declaration: { provider: "OPENAI", periodStartUtc: null, periodEndUtc: null },
      snapshot: { physicalTotals: { operationalKgCo2e: null, totalWaterLiters: null } },
      created_at: "2026-11-22T00:00:00.000Z",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (init.method === "PATCH") return new Response(JSON.stringify({ item: { ...item, status: "EXCLUDED" } }), { status: 200 });
      if (init.method === "DELETE") return new Response("{}", { status: 200 });
      if (url.includes("offset=1")) return new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 });
      return new Response(JSON.stringify({ items: [item], hasMore: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("confirm", vi.fn(() => true));
    await mount(<PersonalAiDeclarationClient />);
    const clickLabel = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label);
      if (!button) throw new Error(`Button not found: ${label}`);
      await act(async () => { button.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    };
    const row = requireTestValue(container.querySelector('[data-declaration-id="manual-1"]'));
    expect(row.textContent).toContain("Active");
    expect(row.textContent).not.toContain("Modifier");
    await clickLabel("Exclure");
    expect(fetchMock).toHaveBeenCalledWith("/api/personal-ai/declarations/manual-1", expect.objectContaining({ method: "PATCH" }));
    await clickLabel("Charger plus");
    expect(container.textContent).not.toContain("Charger plus");
    await clickLabel("Supprimer");
    expect(fetchMock).toHaveBeenCalledWith("/api/personal-ai/declarations/manual-1", expect.objectContaining({ method: "DELETE" }));
    expect(container.querySelector('[data-declaration-id="manual-1"]')).toBeNull();
  });

  it("keeps the anonymous quick chatbot path first and its personal impacts NA without sending a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await mount(<>
      <PersonalAiQuickScenarioClient isSignedIn={false} isLoaded />
      <h2>Déclaration d’usage</h2>
    </>);

    const quickTitle = requireTestValue(container.querySelector("#personal-ai-quick-title"));
    const declarationTitle = requireTestValue([...container.querySelectorAll("h2")].find((heading) => heading.textContent?.trim() === "Déclaration d’usage"));
    expect(quickTitle.compareDocumentPosition(declarationTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const selectors = [...container.querySelectorAll("select")];
    const chatbot = requireTestValue(selectors.find((select) => select.closest("label")?.textContent?.includes("Chatbot")));
    expect(chatbot.textContent).toContain("ChatGPT");
    expect(chatbot.textContent).toContain("Claude");
    expect(chatbot.textContent).toContain("Gemini");
    expect(selectors.some((select) => select.textContent?.includes("Gratuite") && select.textContent.includes("Abonnement"))).toBe(true);

    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")));
    expect(container.textContent).toContain("Énergie attribuable à cette activité : NA kWh. CO₂e et eau : NA.");
    expect(container.querySelector("#openai-water-query-reference-title")).not.toBeNull();
    expect(container.textContent).toContain("Nombre d’interactions inconnu");
    expect(container.querySelector('[aria-label="Référence eau directe du scénario bas"]')?.textContent).toContain("0,02328 L");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renders the shared model selection in English with only the four supported profiles", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 })));
    await mount(<PersonalAiDeclarationClient locale="en" />);
    const sharedSelectors = [...container.querySelectorAll<HTMLSelectElement>("select")];
    const creator = requireTestValue(sharedSelectors.find((select) => select.closest("label")?.textContent?.includes("Model creator")));
    await act(async () => { requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")).set).call(creator, "OpenAI"); creator.dispatchEvent(new Event("change", { bubbles: true })); });
    const model = requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => select.closest("label")?.textContent?.includes("Exact model and version")));
    await act(async () => { requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")).set).call(model, "openai/gpt-6-luna"); model.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.textContent).toContain("Model creator");
    expect(container.textContent).toContain("Exact model and version");
    expect(container.textContent).toContain("Reasoning level (metadata)");
    expect(container.textContent).toContain("Application used");
    expect(container.textContent).toContain("Professional profile (optional)");
    const profileSelectors = [...container.querySelectorAll<HTMLSelectElement>("select")].filter((select) => select.closest("label")?.textContent?.includes("Professional profile"));
    expect(profileSelectors.length).toBe(2);
    expect(requireTestValue(profileSelectors[0]).options.length).toBe(5);
    expect([...requireTestValue(profileSelectors[0]).options].slice(1).map((option) => option.value)).toEqual(["CODE", "ECONOMY", "ART", "BIBLIOGRAPHY"]);
  });

  it("preserves Alibaba creator filtering in the detailed declaration when provider remains OTHER", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 })));
    await mount(<PersonalAiDeclarationClient showQuickScenario={false} />);

    const creator = await selectLabeled("Entreprise créatrice du modèle", "Alibaba");
    const model = requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")]
      .find((select) => select.closest("label")?.textContent?.includes("Modèle exact et version")));
    expect(creator.value).toBe("Alibaba");
    expect([...model.options].map((option) => option.value)).toContain("Qwen/Qwen2.5-Math-7B");
    expect([...model.options].map((option) => option.value)).not.toContain("deepseek-ai/deepseek-r1-distill-qwen-7b");

    await selectLabeled("Environnement", "LOCAL");
    expect(creator.value).toBe("Alibaba");
    expect([...model.options].map((option) => option.value)).toContain("Qwen/Qwen2.5-Math-7B");
    expect([...model.options].map((option) => option.value)).not.toContain("openai/gpt-6.2-sol");
  });

  it("preserves DeepSeek creator filtering in the quick scenario across environment changes", async () => {
    await mount(<PersonalAiQuickScenarioClient isSignedIn={false} isLoaded />);
    const creator = await selectLabeled("Entreprise créatrice du modèle", "DeepSeek");
    const model = requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")]
      .find((select) => select.closest("label")?.textContent?.includes("Modèle exact et version")));
    expect(creator.value).toBe("DeepSeek");
    expect([...model.options].map((option) => option.value)).toContain("deepseek-ai/deepseek-r1-distill-qwen-7b");
    expect([...model.options].map((option) => option.value)).not.toContain("meta-llama/llama-3.1-8b-instruct");

    await selectLabeled("Environnement", "LOCAL");
    expect(creator.value).toBe("DeepSeek");
    expect([...model.options].map((option) => option.value)).toContain("deepseek-ai/deepseek-r1-distill-qwen-7b");
    expect([...model.options].map((option) => option.value)).toContain("deepseek-ai/deepseek-v3");

    await selectLabeled("Environnement", "CLOUD");
    expect(creator.value).toBe("DeepSeek");
    expect([...model.options].map((option) => option.value)).toContain("deepseek-ai/deepseek-v3");
  });

  it.each(["clear", "creator", "environment"] as const)("resets the detailed declaration provider on %s and saves the current selection", async (transition) => {
    const requests: unknown[] = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
      if (init.method !== "POST") return new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 });
      const body = JSON.parse(String(init.body)) as unknown;
      requests.push(body);
      const declaration = parsePersonalAiDeclaration(body);
      return new Response(JSON.stringify({ item: { id: "provider-reset", status: "ACTIVE", declaration, snapshot: calculatePersonalAiDeclaration(declaration).snapshot, created_at: "2026-12-14T00:00:00.000Z" } }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient showQuickScenario={false} />);
    await selectLabeled("Entreprise créatrice du modèle", "OpenAI");
    await selectLabeled("Modèle exact et version", "openai/gpt-6-luna");
    await selectLabeled("Niveau de raisonnement", "high");
    const total = requireTestValue([...container.querySelectorAll<HTMLInputElement>('[data-token-volume] input')].find((input) => input.closest("label")?.textContent?.includes("Total de tokens période")));
    await act(async () => {
      requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")).set).call(total, "1000");
      total.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await awaitPreview();
    if (transition === "clear") await selectLabeled("Modèle exact et version", "");
    if (transition === "creator") await selectLabeled("Entreprise créatrice du modèle", "Anthropic");
    if (transition === "environment") await selectLabeled("Environnement", "LOCAL");
    expect(total.value).toBe("1000");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")).toBe(false);
    await awaitPreview();
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")));
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ provider: "MANUAL", modelCanonical: null, modelReasoningLevel: null, tokens: { aggregateTotal: 1000 } });
    expect(parsePersonalAiDeclaration(requests[0])).toMatchObject({ provider: "MANUAL", modelCanonical: null });
    expect(container.querySelector('[data-declaration-id="provider-reset"]')).not.toBeNull();
  });

  it.each(["clear", "creator", "environment"] as const)("restores the chatbot provider on %s in the quick scenario", async (transition) => {
    const requests: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
      const body = JSON.parse(String(init.body)) as unknown;
      requests.push(body);
      const declaration = parsePersonalAiDeclaration(body);
      return new Response(JSON.stringify({ item: { declaration } }), { status: 201 });
    }));
    await mount(<PersonalAiQuickScenarioClient isSignedIn isLoaded />);
    await selectLabeled("Chatbot", "CLAUDE");
    await selectLabeled("Entreprise créatrice du modèle", "OpenAI");
    await selectLabeled("Modèle exact et version", "openai/gpt-6-luna");
    await selectLabeled("Niveau de raisonnement", "high");
    const periodUnknown = requireTestValue(container.querySelector<HTMLInputElement>('input[type="checkbox"]'));
    await act(async () => {
      requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")).set).call(periodUnknown, false);
      periodUnknown.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const dates = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
    await act(async () => {
      const setValue = requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")).set);
      setValue.call(dates[0], "2026-11-01"); requireTestValue(dates[0]).dispatchEvent(new Event("change", { bubbles: true }));
      setValue.call(dates[1], "2026-11-02"); requireTestValue(dates[1]).dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")));
    if (transition === "clear") await selectLabeled("Modèle exact et version", "");
    if (transition === "creator") await selectLabeled("Entreprise créatrice du modèle", "Anthropic");
    if (transition === "environment") await selectLabeled("Environnement", "LOCAL");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Enregistrer mon scénario")).toBe(false);
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")));
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer mon scénario")));
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ provider: "ANTHROPIC", modelCanonical: null, modelReasoningLevel: null, quickScenario: { chatbot: "CLAUDE" } });
    expect(parsePersonalAiDeclaration(requests[0])).toMatchObject({ provider: "ANTHROPIC", modelCanonical: null });
  });

  it("projects the OpenAI water reference from declared interactions, not tokens or the provider's unknown footprint", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiQuickScenarioClient isSignedIn={false} isLoaded />);
    const count = requireTestValue([...container.querySelectorAll<HTMLInputElement>('input[type="number"]')].find((input) => input.closest("label")?.textContent?.includes("Nombre d’échanges")));
    const region = requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => select.closest("label")?.textContent?.includes("Simulation régionale séparée")));
    await act(async () => {
      requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")).set).call(count, "1000");
      count.dispatchEvent(new Event("input", { bubbles: true }));
      region.value = "US";
      region.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")));
    const reference = requireTestValue(requireTestValue(container.querySelector("#openai-water-query-reference-title")).closest("section"));
    const median = requireTestValue([...reference.querySelectorAll("tbody tr")].find((row) => row.querySelector("th")?.textContent?.trim() === "Médiane"));
    const medianCells = [...median.querySelectorAll("td")].map((cell) => cell.textContent);
    expect(medianCells).toHaveLength(4);
    expect(medianCells).toEqual(["0,33 kWh0,00033 kWh/interaction", "0,002 L0,002 mL/interaction", "0,91 L0,91 mL/interaction", "0,55 L0,55 mL/interaction"]);
    expect(container.textContent).toContain("Énergie attribuable à cette activité : NA kWh. CO₂e et eau : NA.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("saves an authenticated dated quick scenario and handles an API rejection", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: true, isLoaded: true });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "Sauvegarde indisponible" }), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiQuickScenarioClient isSignedIn isLoaded />);
    const periodUnknown = requireTestValue(container.querySelector<HTMLInputElement>('input[type="checkbox"]'));
    await act(async () => {
      requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")).set).call(periodUnknown, false);
      periodUnknown.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const dates = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
    await act(async () => {
      const setValue = requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")).set);
      setValue.call(dates[0], "2026-11-01"); requireTestValue(dates[0]).dispatchEvent(new Event("change", { bubbles: true }));
      setValue.call(dates[1], "2026-11-02"); requireTestValue(dates[1]).dispatchEvent(new Event("change", { bubbles: true }));
    });
    const calculate = requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte"));
    await click(calculate);
    const save = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer mon scénario");
    expect(save).toBeTruthy();
    await act(async () => { requireTestValue(save).click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(fetchMock).toHaveBeenCalledWith("/api/personal-ai/declarations", expect.objectContaining({ method: "POST" }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Sauvegarde indisponible");
  });

  it("edits a saved quick scenario through its event, saves the revision, and supports cancellation", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: true, isLoaded: true });
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ item: {} }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiQuickScenarioClient isSignedIn isLoaded />);
    const set = async (element: HTMLInputElement | HTMLSelectElement, value: string) => act(async () => {
      requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")).set).call(element, value);
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const setSelect = async (label: string, value: string) => set(requireTestValue([...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => select.closest("label")?.textContent?.includes(label))), value);
    await setSelect("Chatbot", "OTHER");
    await setSelect("Entreprise créatrice du modèle", "OpenAI");
    await setSelect("Modèle exact et version", "openai/gpt-6-luna");
    await setSelect("Profil professionnel", "ART");
    const app = requireTestValue([...container.querySelectorAll<HTMLInputElement>('input[maxlength="80"]')].find((input) => input.closest("label")?.textContent?.includes("Application utilisée")));
    await set(app, "ChatGPT");
    const other = requireTestValue([...container.querySelectorAll<HTMLInputElement>('input[maxlength="80"]')].find((input) => input.closest("label")?.textContent?.includes("Nom du chatbot")));
    await set(other, "Local assistant");
    const unknown = requireTestValue(container.querySelector<HTMLInputElement>('input[type="checkbox"]'));
    await act(async () => { requireTestValue(requireTestValue(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")).set).call(unknown, false); unknown.dispatchEvent(new Event("change", { bubbles: true })); });
    const dates = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
    await set(requireTestValue(dates[0]), "2026-11-01"); await set(requireTestValue(dates[1]), "2026-11-02");
    const calculate = requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte"));
    await click(calculate);
    const save = requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer mon scénario"));
    await act(async () => { save.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(fetchMock).toHaveBeenCalledWith("/api/personal-ai/declarations", expect.objectContaining({ method: "POST" }));
    const savedQuick = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(savedQuick).toMatchObject({ provider: "OPENAI", modelCanonical: "openai/gpt-6-luna", applicationName: "ChatGPT", professionalProfile: "ART" });

    window.dispatchEvent(new CustomEvent("personal-ai-edit-chat-scenario", { detail: {
      id: "quick-1", declaration: { provider: "OPENAI", modelCanonical: "openai/gpt-6-luna", modelReasoningLevel: "high", applicationName: "ChatGPT", professionalProfile: "ART", execution: "CLOUD", access: "API", periodStartUtc: "2026-11-01T00:00:00.000Z", periodEndUtc: "2026-11-02T00:00:00.000Z", quickScenario: {
        chatbot: "OTHER", chatbotLabel: "Local assistant", accessMode: "FREE", frequency: "DAILY", exchanges: 1,
        questionCharacters: 20, answerCharacters: 40, imageUse: false, audioUse: null,
      } },
    } }));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect([...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => select.closest("label")?.textContent?.includes("Modèle exact et version"))?.value).toBe("openai/gpt-6-luna");
    expect([...container.querySelectorAll<HTMLInputElement>('input[maxlength="80"]')].find((input) => input.closest("label")?.textContent?.includes("Application utilisée"))?.value).toBe("ChatGPT");
    expect([...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => select.closest("label")?.textContent?.includes("Profil professionnel"))?.value).toBe("ART");
    const cancel = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Annuler la modification");
    expect(cancel).toBeTruthy();
    await click(requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")));
    const saveEdit = requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer la modification"));
    await act(async () => { saveEdit.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/personal-ai/declarations/quick-1", expect.objectContaining({ method: "PATCH" }));
    window.dispatchEvent(new CustomEvent("personal-ai-edit-chat-scenario", { detail: {
      id: "quick-1", declaration: { periodStartUtc: null, periodEndUtc: null, quickScenario: {
        chatbot: "OTHER", chatbotLabel: "Local assistant", accessMode: "FREE", frequency: "DAILY", exchanges: null,
        questionCharacters: null, answerCharacters: null, imageUse: null, audioUse: null,
      } },
    } }));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    const finalCancel = requireTestValue([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Annuler la modification"));
    await click(finalCancel);
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});
