/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalAiDeclarationClient } from "./personal-ai-declaration-client";
import { PersonalAiQuickScenarioClient } from "./personal-ai-quick-scenario-client";
import { calculatePersonalAiDeclaration, parsePersonalAiDeclaration, personalAiDeclarationSchema } from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { estimatePersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";

vi.mock("@/lib/environmental-impact-estimator/personal-ai-scenario-estimator", async importOriginal => {
  const original = await importOriginal<typeof import("@/lib/environmental-impact-estimator/personal-ai-scenario-estimator")>();
  return { ...original, estimatePersonalAiScenarioMatrix: vi.fn(original.estimatePersonalAiScenarioMatrix) };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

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

async function selectLabeled(labelText: string, value: string) {
  const control = [...container.querySelectorAll<HTMLSelectElement>("select")]
    .find((select) => select.closest("label")?.textContent?.includes(labelText));
  if (!control) throw new Error(`Select not found: ${labelText}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(control, value);
    control.dispatchEvent(new Event("change", { bubbles: true }));
  });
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

  it("calculates once per scientific input and reuses the matrix for non-scientific changes", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true, user: null });
    await mount(<PersonalAiDeclarationClient unifiedAction showQuickScenario={false} />);
    const input = container.querySelector<HTMLInputElement>("[data-token-volume] input")!;
    const change = async (value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    };
    await change("1000");
    expect(estimatePersonalAiScenarioMatrix).toHaveBeenCalledTimes(1);
    const refine = [...container.querySelectorAll("details")].find(d => d.querySelector("summary")?.textContent?.includes("Affiner l’estimation"))!;
    await act(async () => { refine.querySelector<HTMLInputElement>("input[type=checkbox]")!.click(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect(estimatePersonalAiScenarioMatrix).toHaveBeenCalledTimes(1);
    await change("2000");
    expect(estimatePersonalAiScenarioMatrix).toHaveBeenCalledTimes(2);
  });

  it("previews token changes automatically without a calculation button or an account", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true, user: null });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient unifiedAction showQuickScenario={false} />);
    const input = container.querySelector<HTMLInputElement>("[data-token-volume] input")!;
    const change = async (value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).toContain("En attente de saisie");
    await change("1000");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    const first = container.querySelector('[data-testid="personal-ai-result-summary"]')!.textContent;
    expect(first).not.toContain("En attente de saisie");
    expect([...container.querySelectorAll("button")].some(button => button.textContent?.trim() === "Calculer")).toBe(false);
    await change("2000");
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).toContain("En attente de saisie");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).not.toBe(first);
    await change("0");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).toContain("0");
    await change("");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)); });
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).toContain("En attente de saisie");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("invalidates the preview on model changes and keeps advanced fields closed until opened", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true, user: null });
    await mount(<PersonalAiDeclarationClient unifiedAction showQuickScenario={false} />);
    const advanced = [...container.querySelectorAll("details")].find(item => item.querySelector("summary")?.textContent?.includes("Données avancées"))!;
    expect(advanced.open).toBe(false);
    const input = container.querySelector<HTMLInputElement>("[data-token-volume] input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "1000");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    const model = [...container.querySelectorAll<HTMLSelectElement>("select")].find(item => item.options.length > 10 && item.querySelector('option[value*="/"]'))!;
    const next = [...model.options].find(option => option.value)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(model, next.value);
      model.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).toContain("En attente de saisie");
    await act(async () => { advanced.open = true; });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect(advanced.open).toBe(true);
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).not.toContain("En attente de saisie");
  });

  it("previews an incomplete breakdown without allowing it to be saved", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient unifiedAction showQuickScenario={false} />);
    const fields = [...container.querySelectorAll<HTMLInputElement>("[data-token-volume] input")];
    const change = async (input: HTMLInputElement, value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await change(fields[0], "1000");
    await change(fields[1], "800");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).not.toContain("En attente de saisie");
    expect([...container.querySelectorAll("button")].some(button => button.textContent?.includes("Lier ce bilan à mon compte"))).toBe(false);
    await change(fields[2], "200");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect([...container.querySelectorAll("button")].some(button => button.textContent?.includes("Lier ce bilan à mon compte"))).toBe(true);
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });

  it("saves the displayed mixed allocation and its hypothetical qualification", async () => {
    let saved: ReturnType<typeof parsePersonalAiDeclaration> | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      if (String(input).includes("?limit=50")) return new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 });
      saved = parsePersonalAiDeclaration(JSON.parse(String(init.body)));
      const { snapshot } = calculatePersonalAiDeclaration(saved);
      return new Response(JSON.stringify({ item: { id: "allocation", status: "ACTIVE", declaration: saved, snapshot, created_at: "2026-12-07T00:00:00.000Z" } }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient />);
    const field = (label: string) => [...container.querySelectorAll<HTMLElement>("[data-token-volume]")].find(element => element.querySelector("span")?.textContent === label)!;
    const change = async (control: HTMLInputElement | HTMLSelectElement, value: string) => {
      await act(async () => {
        const prototype = control instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(control, value);
        control.dispatchEvent(new Event(control instanceof HTMLInputElement ? "input" : "change", { bubbles: true }));
      });
    };
    await change(field("Tokens d’entrée déclarés").querySelector("input")!, "3");
    await change(field("Total sortie déclaré").querySelector("input")!, "2");
    const cache = field("Cache lu (tokens)");
    const write = field("Cache écrit (tokens)");
    await change(cache.querySelector("select")!, "PERCENT");
    await change(cache.querySelector("input")!, "50");
    await change(write.querySelector("select")!, "PERCENT");
    await change(write.querySelector("input")!, "50");
    expect(write.textContent).toContain("1 · tokens réels");
    await change(cache.querySelector("select")!, "TOKENS");
    expect(cache.querySelector("input")!.value).toBe("2");
    await change(field("Tokens d’entrée déclarés").querySelector("input")!, "");
    expect(write.textContent).toContain("NA tokens");
    await change(field("Tokens d’entrée déclarés").querySelector("input")!, "3");
    await click([...container.querySelectorAll("button")].find(button => button.textContent?.trim() === "Calculer")!);
    await click([...container.querySelectorAll("button")].find(button => button.textContent?.trim() === "Enregistrer dans mon espace privé")!);
    expect(saved?.tokens).toMatchObject({ inputTotal: 3, inputUncached: 0, cacheRead: 2, cacheWrite: 1, outputTotal: 2 });
    expect(saved?.tokenPercentages).toEqual({ cacheWrite: 50 });
    expect(saved?.hypotheticalTokenFields).toContain("cacheRead");
  });

  it("isolates private snapshots across account changes and ignores late responses", async () => {
    let resolveA!: (response: Response) => void;
    let activeUserId = "account-a";
    const accountAResponse = new Promise<Response>((resolve) => { resolveA = resolve; });
    const row = (id: string) => ({
      id, status: "ACTIVE", declaration: { provider: "OPENAI", source: "MANUAL", periodStartUtc: null, periodEndUtc: null },
      snapshot: { physicalTotals: { operationalKgCo2e: null, totalWaterLiters: null }, methodologyTrace: { version: "fixture-v1" }, scientificTrace: { method: "GENERIC_FALLBACK", model: { id: "historical-model" } } },
      created_at: "2026-11-22T00:00:00.000Z",
    });
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/personal-ai/declarations?limit=50" && activeUserId === "account-a") return accountAResponse;
      return Promise.resolve(new Response(JSON.stringify({ items: [row("account-b-private")], hasMore: false }), { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient />);

    activeUserId = "account-b";
    clerk.useUser.mockReturnValue({ isSignedIn: true, isLoaded: true, user: { id: "account-b" } });
    await act(async () => { root.render(<PersonalAiDeclarationClient />); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('[data-declaration-id="account-b-private"]')).toBeTruthy();
    expect(container.querySelector('[data-declaration-id="account-b-private"]')?.textContent).toContain("Repli générique CleanMyMap");
    resolveA(new Response(JSON.stringify({ items: [row("account-a-private")], hasMore: false }), { status: 200 }));
    await act(async () => { await accountAResponse; await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('[data-declaration-id="account-a-private"]')).toBeNull();
    expect(container.querySelector('[data-declaration-id="account-b-private"]')).toBeTruthy();

    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true, user: null });
    await act(async () => { root.render(<PersonalAiDeclarationClient />); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('[data-declaration-id="account-b-private"]')).toBeNull();
    expect([...container.querySelectorAll<HTMLOptionElement>("select option")].some((option) => option.value === "account-b-private")).toBe(false);
  });

  it("keeps refreshed private history when an older request completes later", async () => {
    let resolveInitial!: (response: Response) => void;
    const initialHistory = new Promise<Response>((resolve) => { resolveInitial = resolve; });
    const row = {
      id: "quick-refresh",
      status: "ACTIVE",
      declaration: { provider: "OPENAI", periodStartUtc: "2001-03-03T00:00:00.000Z", periodEndUtc: "2001-03-04T00:00:00.000Z", quickScenario: { chatbot: "CHATGPT", exchanges: 5 } },
      snapshot: { physicalTotals: { operationalKgCo2e: null, totalWaterLiters: null } },
      created_at: "2026-12-13T00:00:00.000Z",
    };
    let historyReads = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input) === "/api/personal-ai/declarations?limit=50") {
        historyReads += 1;
        return historyReads === 1
          ? initialHistory
          : Promise.resolve(new Response(JSON.stringify({ items: [row], hasMore: false }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient />);

    await act(async () => {
      window.dispatchEvent(new Event("personal-ai-chat-scenario-saved"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const rowSelector = '[data-testid="personal-ai-declaration-row"][data-declaration-id="quick-refresh"]';
    expect(container.querySelector(rowSelector)).toBeTruthy();
    expect([...container.querySelectorAll(`${rowSelector} button`)].map((button) => button.textContent?.trim())).toContain("Exclure");

    resolveInitial(new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 }));
    await act(async () => { await initialHistory; await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector(rowSelector)).toBeTruthy();
    expect([...container.querySelectorAll(`${rowSelector} button`)].map((button) => button.textContent?.trim())).toContain("Exclure");
  });

  it("sends raw HTTP drafts for create and edit so the strict API normalizes them server-side", async () => {
    const requests: Array<{ url: string; init: RequestInit }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? "GET";
      if (method === "POST" || method === "PATCH") requests.push({ url, init });
      if (url === "/api/personal-ai/declarations?limit=50") {
        return new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 });
      }
      const body = JSON.parse(String(init.body)) as unknown;
      const draft = method === "PATCH" ? (body as { declaration: unknown }).declaration : body;
      const parsed = parsePersonalAiDeclaration(draft);
      const item = {
        id: "declaration-1", status: "ACTIVE", declaration: parsed,
        snapshot: calculatePersonalAiDeclaration(parsed).snapshot, created_at: "2026-11-22T00:00:00.000Z",
      };
      return new Response(JSON.stringify({ item }), { status: method === "POST" ? 201 : 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await mount(<PersonalAiDeclarationClient />);
    const app = [...container.querySelectorAll<HTMLInputElement>('input[maxlength="80"]')].filter((item) => item.closest("label")?.textContent?.includes("Application utilisée")).at(-1)!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(app, "ChatGPT"); app.dispatchEvent(new Event("change", { bubbles: true })); });
    const profile = [...container.querySelectorAll<HTMLSelectElement>("select")].filter((item) => item.closest("label")?.textContent?.includes("Profil professionnel")).at(-1)!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(profile, "CODE"); profile.dispatchEvent(new Event("change", { bubbles: true })); });
    const calculate = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer");
    expect(calculate).toBeTruthy();
    const aggregateLabel = [...container.querySelectorAll<HTMLElement>("[data-token-volume]")].find((input) => input.textContent?.includes("Total de tokens période"))!;
    const aggregateTotal = aggregateLabel.querySelector<HTMLInputElement>("input")!;
    const aggregateUnit = aggregateLabel.querySelector<HTMLSelectElement>("select")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(aggregateUnit, "BILLIONS"); aggregateUnit.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(aggregateTotal, "15");
      aggregateTotal.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(calculate!);
    const save = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé");
    expect(save).toBeTruthy();
    await click(save!);
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")).toBe(false);

    expect(requests).toHaveLength(1);
    const createBody = JSON.parse(String(requests[0]!.init.body)) as Record<string, unknown>;
    expect(personalAiDeclarationSchema.safeParse(createBody).success).toBe(true);
    expect(createBody).not.toHaveProperty("normalizationVersion");
    expect(createBody).toMatchObject({ applicationName: "ChatGPT", professionalProfile: "CODE" });
    expect(createBody.tokens).not.toHaveProperty("logicalTotal");
    expect(container.textContent).toContain("Trace structurée complète");
    expect(container.textContent).toContain("Hypothèses et méthode de calcul");

    const row = container.querySelector('[data-declaration-id="declaration-1"]');
    expect(row).toBeTruthy();
    expect(row!.textContent).toContain("Trace scientifique du snapshot enregistré");
    expect(row!.textContent).toContain("Trace structurée complète");

    const scenarioSource = [...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => select.closest("label")?.textContent?.includes("Source unique pour le scénario de collecte"))!;
    expect(scenarioSource.value).toBe("declaration-1");
    expect([...scenarioSource.options].some((option) => option.value === "draft")).toBe(false);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(scenarioSource, "draft");
      scenarioSource.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")).toBe(false);
    expect(requests).toHaveLength(1);

    await click([...row!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Modifier")!);
    expect([...container.querySelectorAll<HTMLInputElement>('input[maxlength="80"]')].filter((item) => item.closest("label")?.textContent?.includes("Application utilisée")).at(-1)?.value).toBe("ChatGPT");
    expect([...container.querySelectorAll<HTMLSelectElement>("select")].filter((item) => item.closest("label")?.textContent?.includes("Profil professionnel")).at(-1)?.value).toBe("CODE");
    const restoredAggregateLabel = [...container.querySelectorAll<HTMLElement>("[data-token-volume]")].find((input) => input.textContent?.includes("Total de tokens période"))!;
    const restoredAggregateTotal = restoredAggregateLabel.querySelector<HTMLInputElement>("input")!;
    expect(restoredAggregateTotal.value).toBe("15");
    expect(restoredAggregateLabel.querySelector("select")?.value).toBe("BILLIONS");
    const saveEdit = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer la modification");
    expect(saveEdit).toBeTruthy();
    await click(saveEdit!);

    expect(requests).toHaveLength(2);
    expect(requests[1]!.url).toBe("/api/personal-ai/declarations/declaration-1");
    const updateBody = JSON.parse(String(requests[1]!.init.body)) as { declaration: Record<string, unknown> };
    expect(personalAiDeclarationSchema.safeParse(updateBody.declaration).success).toBe(true);
    expect(updateBody.declaration).not.toHaveProperty("normalizationVersion");
    expect(updateBody.declaration.tokens).not.toHaveProperty("logicalTotal");
    expect(updateBody.declaration.tokens).toMatchObject({ aggregateTotal: 15_000_000_000, inputTotal: null, outputTotal: null });
  });

  it("keeps a newly selectable reasoning model identical from form selection through estimator snapshot", async () => {
    const stored: { current: { declaration: ReturnType<typeof parsePersonalAiDeclaration>; snapshot: ReturnType<typeof calculatePersonalAiDeclaration>["snapshot"] } | null } = { current: null };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url === "/api/personal-ai/declarations?limit=50") return new Response(JSON.stringify({ items: stored.current ? [stored.current] : [], hasMore: false }), { status: 200 });
      const declaration = parsePersonalAiDeclaration(JSON.parse(String(init.body)));
      const snapshot = calculatePersonalAiDeclaration(declaration).snapshot;
      stored.current = { declaration, snapshot };
      return new Response(JSON.stringify({ item: { id: "model-identity", status: "ACTIVE", ...stored.current, created_at: "2026-12-07T00:00:00.000Z" } }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient />);

    const model = [...container.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Modèle exact et version") && [...item.options].some((option) => option.value === "anthropic/claude-fable-5.2"))!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(model, "anthropic/claude-fable-5.2"); model.dispatchEvent(new Event("change", { bubbles: true })); });
    expect([...model.options].some((option) => option.value === "anthropic/claude-fable-5.2")).toBe(true);
    const advanced = container.querySelector("details")!;
    await act(async () => { advanced.open = true; advanced.dispatchEvent(new Event("toggle", { bubbles: true })); });
    const effort = [...container.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Niveau de raisonnement"))!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(effort, "high"); effort.dispatchEvent(new Event("change", { bubbles: true })); });
    const total = [...container.querySelectorAll<HTMLInputElement>("input")].find((item) => item.closest("label")?.textContent?.includes("Total de tokens période"))!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(total, "10000"); total.dispatchEvent(new Event("change", { bubbles: true })); });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer")!);
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")!);

    expect(stored.current?.declaration.modelCanonical).toBe("anthropic/claude-fable-5.2");
    expect(stored.current?.declaration.scenarioSelection).toMatchObject({ nativeReasoningLevel: "high", nativeReasoningQualification: "DOCUMENTED" });
    expect(stored.current?.snapshot.scientificTrace.model.id).toBe("anthropic/claude-fable-5.2");
    expect(stored.current?.snapshot.scientificTrace.method).toBe("ECOLOGITS_ESTIMATED_ARCHITECTURE");
    expect(stored.current?.snapshot.scientificTrace.architecture.activeParametersBillion).toBeNull();
    expect(stored.current?.snapshot.referenceSensitivity?.qualification).toBe("GEOMETRIC_SENSITIVITY_NOT_CONFIDENCE_INTERVAL");
  });

  it("exercises the editable declaration fields and keeps the anonymous calculation local", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true });
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient />);
    await act(async () => {
      const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")!.set!.call(checkbox, false);
      checkbox.dispatchEvent(new Event("change", { bubbles: true }));
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      const mainDates = [...container.querySelectorAll("label")].filter((label) => /Début de période|Fin exclusive/.test(label.textContent ?? ""));
      mainDates.forEach((label, index) => { const input = label.querySelector<HTMLInputElement>("input")!; setValue.call(input, index === 0 ? "2026-11-01" : "2026-12-01"); input.dispatchEvent(new Event("change", { bubbles: true })); });
      for (const select of container.querySelectorAll<HTMLSelectElement>("select")) {
        if (select.closest("label")?.textContent?.includes("Environnement")) continue;
        const option = [...select.options].find((candidate) => candidate.value && candidate.value !== select.value);
        if (option) { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, option.value); select.dispatchEvent(new Event("change", { bubbles: true })); }
      }
      for (const input of container.querySelectorAll<HTMLInputElement>('input[type="number"], input[type="text"]')) {
        const fieldName = input.closest("label")?.textContent ?? "";
        if (input.closest("[data-token-volume]")) continue;
        if (fieldName.includes("Total de tokens période")) continue;
        if (fieldName.includes("PUE déclaré")) { setValue.call(input, "1.15"); input.dispatchEvent(new Event("input", { bubbles: true })); continue; }
        if (fieldName.includes("Puissance moyenne") || fieldName.includes("Durée de mesure") || fieldName.includes("Puissance à vide")) continue;
        setValue.call(input, input.type === "number" ? "0" : fieldName.includes("Région physique") ? "FR" : "fixture");
        input.dispatchEvent(new Event(input.type === "number" ? "input" : "change", { bubbles: true }));
      }
    });
    const calculate = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer")!;
    await click(calculate);
    expect(container.textContent).toContain("Résultats qualifiés");
    expect(container.textContent).toContain("Le calcul reste anonyme sur cette page");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("runs the canonical GPT-6 Luna 15-billion-token profile matrix with native high effort", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true });
    vi.stubGlobal("fetch", vi.fn());
    await mount(<PersonalAiDeclarationClient />);
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const model = [...container.querySelectorAll<HTMLSelectElement>("select")].filter((item) => item.closest("label")?.textContent?.includes("Modèle exact et version")).at(-1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(model, "openai/gpt-6-luna");
      model.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const total = [...container.querySelectorAll<HTMLInputElement>('[data-token-volume] input')].find((item) => item.closest("label")?.textContent?.includes("Total de tokens période"))!;
    await act(async () => { setValue.call(total, "15000000000"); total.dispatchEvent(new Event("input", { bubbles: true })); });
    const advanced = container.querySelector("details")!;
    await act(async () => { advanced.open = true; advanced.dispatchEvent(new Event("toggle", { bubbles: true })); });
    const effort = [...container.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Niveau de raisonnement"))!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(effort, "high"); effort.dispatchEvent(new Event("change", { bubbles: true })); });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer")!);
    expect(container.textContent).toContain("GPT-6 Luna");
    expect(container.textContent).toContain("U2 · profil hypothétique qualifié");
    expect(container.textContent).toContain("aucun multiplicateur énergétique");
    expect(container.textContent).toContain("Repli générique CleanMyMap");
    expect(container.textContent).toContain("Émissions opérationnelles");
    expect(container.textContent).toContain("Épuisement des ressources");
    expect((globalThis.fetch as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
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

    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculate")!);
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")!);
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

    const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const model = [...container.querySelectorAll<HTMLSelectElement>("select")].filter((item) => item.closest("label")?.textContent?.includes("Modèle exact et version")).at(-1)!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(model, "openai/gpt-6-luna"); model.dispatchEvent(new Event("change", { bubbles: true })); });
    const total = [...container.querySelectorAll<HTMLInputElement>('[data-token-volume] input')].find((item) => item.closest("label")?.textContent?.includes("Total de tokens période"))!;
    await act(async () => { setInput.call(total, "15000000000"); total.dispatchEvent(new Event("input", { bubbles: true })); });
    const advanced = container.querySelector("details")!;
    await act(async () => { advanced.open = true; advanced.dispatchEvent(new Event("toggle", { bubbles: true })); });
    const effort = [...container.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Niveau de raisonnement"))!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(effort, "high"); effort.dispatchEvent(new Event("change", { bubbles: true })); });
    const region = [...container.querySelectorAll<HTMLInputElement>('input[type="text"]')].find((item) => item.closest("label")?.textContent?.includes("Région physique"))!;
    await act(async () => { setInput.call(region, "FR"); region.dispatchEvent(new Event("change", { bubbles: true })); });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer")!);
    const profile = [...container.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Profil représentatif"))!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(profile, "U3"); profile.dispatchEvent(new Event("change", { bubbles: true })); });
    const requestCount = [...container.querySelectorAll<HTMLInputElement>('input[type="number"]')].find((item) => item.closest("label")?.textContent?.includes("Nombre de requêtes déclaré"))!;
    await act(async () => { setInput.call(requestCount, "12"); requestCount.dispatchEvent(new Event("input", { bubbles: true })); });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer")!);
    const recalculatedProfile = [...container.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.includes("Profil représentatif"))!;
    expect(recalculatedProfile.value).toBe("U3");
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")!);
    const savedDeclaration = (stored!.declaration as ReturnType<typeof parsePersonalAiDeclaration>);
    expect(savedDeclaration.scenarioSelection).toMatchObject({ usageProfileId: "U3", usageProfileQualification: "ASSUMPTION", nativeReasoningLevel: "high", nativeReasoningQualification: "DOCUMENTED", pue: 1.15, pueQualification: "ASSUMPTION" });
    const savedSnapshot = stored!.snapshot as ReturnType<typeof calculatePersonalAiDeclaration>["snapshot"];
    expect(savedSnapshot.physicalTotals).toEqual(calculatePersonalAiDeclaration(savedDeclaration).snapshot.physicalTotals);
    const collectionTarget = [...container.querySelectorAll("p")].find((paragraph) => paragraph.textContent?.includes("Source de la cible"))?.textContent;
    expect(collectionTarget).toContain(`CO₂e IA : ${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(savedSnapshot.physicalTotals.operationalKgCo2e!)} kg`);

    await act(async () => { await root.unmount(); container.remove(); });
    await mount(<PersonalAiDeclarationClient />);
    await click([...container.querySelector('[data-declaration-id="scenario-roundtrip"]')!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Modifier")!);
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer la modification")!);
    expect((stored!.declaration as ReturnType<typeof parsePersonalAiDeclaration>).scenarioSelection).toEqual(savedDeclaration.scenarioSelection);
    expect((stored!.snapshot as ReturnType<typeof calculatePersonalAiDeclaration>["snapshot"]).physicalTotals).toEqual(calculatePersonalAiDeclaration(stored!.declaration as ReturnType<typeof parsePersonalAiDeclaration>).snapshot.physicalTotals);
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

    const environment = [...container.querySelectorAll<HTMLSelectElement>("select")].filter((item) => item.closest("label")?.textContent?.includes("Environnement")).at(-1)!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(environment, "LOCAL"); environment.dispatchEvent(new Event("change", { bubbles: true })); });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer")!);
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")!);
    const saved = stored!.declaration as ReturnType<typeof parsePersonalAiDeclaration>;
    expect(saved.scenarioSelection).toMatchObject({ pue: 1, pueQualification: "ASSUMPTION" });

    await click([...container.querySelector('[data-declaration-id="local-pue"]')!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Modifier")!);
    const requests = [...container.querySelectorAll<HTMLInputElement>('input[type="number"]')];
    const count = requests.find((item) => item.closest("label")?.textContent?.includes("Nombre de requêtes déclaré"))!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(count, "2"); count.dispatchEvent(new Event("input", { bubbles: true })); });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer")!);
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer la modification")!);
    expect((stored!.declaration as ReturnType<typeof parsePersonalAiDeclaration>).scenarioSelection).toMatchObject({ pue: 1, pueQualification: "ASSUMPTION" });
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
    expect([...row!.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Modifier")).toBe(false);
    expect([...row!.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Exclure")).toBe(true);

    const source = container.querySelector<HTMLSelectElement>("#ai-collection-source-title + select")
      ?? [...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => [...select.options].some((option) => option.value === imported.id));
    expect(source).toBeTruthy();
    expect([...source!.options].map((option) => option.value)).toEqual(["", imported.id]);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(source, imported.id);
      source!.dispatchEvent(new Event("change", { bubbles: true }));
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
    const row = container.querySelector('[data-declaration-id="manual-1"]')!;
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

    const quickTitle = container.querySelector("#personal-ai-quick-title")!;
    const declarationTitle = [...container.querySelectorAll("h2")].find((heading) => heading.textContent?.trim() === "Déclaration d’usage")!;
    expect(quickTitle.compareDocumentPosition(declarationTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const selectors = [...container.querySelectorAll("select")];
    const chatbot = selectors.find((select) => select.closest("label")?.textContent?.includes("Chatbot"))!;
    expect(chatbot.textContent).toContain("ChatGPT");
    expect(chatbot.textContent).toContain("Claude");
    expect(chatbot.textContent).toContain("Gemini");
    expect(selectors.some((select) => select.textContent?.includes("Gratuite") && select.textContent.includes("Abonnement"))).toBe(true);

    const calculate = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte");
    await click(calculate!);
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
    const creator = sharedSelectors.find((select) => select.closest("label")?.textContent?.includes("Model creator"))!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(creator, "OpenAI"); creator.dispatchEvent(new Event("change", { bubbles: true })); });
    const model = [...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => select.closest("label")?.textContent?.includes("Exact model and version"))!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(model, "openai/gpt-6-luna"); model.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.textContent).toContain("Model creator");
    expect(container.textContent).toContain("Exact model and version");
    expect(container.textContent).toContain("Reasoning level (metadata)");
    expect(container.textContent).toContain("Application used");
    expect(container.textContent).toContain("Professional profile (optional)");
    const profileSelectors = [...container.querySelectorAll<HTMLSelectElement>("select")].filter((select) => select.closest("label")?.textContent?.includes("Professional profile"));
    expect(profileSelectors.length).toBe(2);
    expect(profileSelectors[0]!.options.length).toBe(5);
    expect([...profileSelectors[0]!.options].slice(1).map((option) => option.value)).toEqual(["CODE", "ECONOMY", "ART", "BIBLIOGRAPHY"]);
  });

  it("preserves Alibaba creator filtering in the detailed declaration when provider remains OTHER", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 })));
    await mount(<PersonalAiDeclarationClient showQuickScenario={false} />);

    const creator = await selectLabeled("Entreprise créatrice du modèle", "Alibaba");
    const model = [...container.querySelectorAll<HTMLSelectElement>("select")]
      .find((select) => select.closest("label")?.textContent?.includes("Modèle exact et version"))!;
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
    const model = [...container.querySelectorAll<HTMLSelectElement>("select")]
      .find((select) => select.closest("label")?.textContent?.includes("Modèle exact et version"))!;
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
    const total = [...container.querySelectorAll<HTMLInputElement>('[data-token-volume] input')].find((input) => input.closest("label")?.textContent?.includes("Total de tokens période"))!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(total, "1000");
      total.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer")!);
    if (transition === "clear") await selectLabeled("Modèle exact et version", "");
    if (transition === "creator") await selectLabeled("Entreprise créatrice du modèle", "Anthropic");
    if (transition === "environment") await selectLabeled("Environnement", "LOCAL");
    expect(total.value).toBe("1000");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")).toBe(false);
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer")!);
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")!);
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
    const periodUnknown = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")!.set!.call(periodUnknown, false);
      periodUnknown.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const dates = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setValue.call(dates[0], "2026-11-01"); dates[0]!.dispatchEvent(new Event("change", { bubbles: true }));
      setValue.call(dates[1], "2026-11-02"); dates[1]!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")!);
    if (transition === "clear") await selectLabeled("Modèle exact et version", "");
    if (transition === "creator") await selectLabeled("Entreprise créatrice du modèle", "Anthropic");
    if (transition === "environment") await selectLabeled("Environnement", "LOCAL");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Enregistrer mon scénario")).toBe(false);
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")!);
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer mon scénario")!);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ provider: "ANTHROPIC", modelCanonical: null, modelReasoningLevel: null, quickScenario: { chatbot: "CLAUDE" } });
    expect(parsePersonalAiDeclaration(requests[0])).toMatchObject({ provider: "ANTHROPIC", modelCanonical: null });
  });

  it("projects the OpenAI water reference from declared interactions, not tokens or the provider's unknown footprint", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiQuickScenarioClient isSignedIn={false} isLoaded />);
    const count = [...container.querySelectorAll<HTMLInputElement>('input[type="number"]')].find((input) => input.closest("label")?.textContent?.includes("Nombre d’échanges"))!;
    const region = [...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => select.closest("label")?.textContent?.includes("Simulation régionale séparée"))!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(count, "1000");
      count.dispatchEvent(new Event("input", { bubbles: true }));
      region.value = "US";
      region.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")!);
    const reference = container.querySelector("#openai-water-query-reference-title")!.closest("section")!;
    const median = [...reference.querySelectorAll("tbody tr")].find((row) => row.querySelector("th")?.textContent?.trim() === "Médiane")!;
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
    const periodUnknown = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")!.set!.call(periodUnknown, false);
      periodUnknown.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const dates = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setValue.call(dates[0], "2026-11-01"); dates[0]!.dispatchEvent(new Event("change", { bubbles: true }));
      setValue.call(dates[1], "2026-11-02"); dates[1]!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const calculate = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")!;
    await click(calculate);
    const save = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer mon scénario");
    expect(save).toBeTruthy();
    await act(async () => { save!.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(fetchMock).toHaveBeenCalledWith("/api/personal-ai/declarations", expect.objectContaining({ method: "POST" }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Sauvegarde indisponible");
  });

  it("edits a saved quick scenario through its event, saves the revision, and supports cancellation", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: true, isLoaded: true });
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ item: {} }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiQuickScenarioClient isSignedIn isLoaded />);
    const set = async (element: HTMLInputElement | HTMLSelectElement, value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const setSelect = async (label: string, value: string) => set([...container.querySelectorAll<HTMLSelectElement>("select")].find((select) => select.closest("label")?.textContent?.includes(label))!, value);
    await setSelect("Chatbot", "OTHER");
    await setSelect("Entreprise créatrice du modèle", "OpenAI");
    await setSelect("Modèle exact et version", "openai/gpt-6-luna");
    await setSelect("Profil professionnel", "ART");
    const app = [...container.querySelectorAll<HTMLInputElement>('input[maxlength="80"]')].find((input) => input.closest("label")?.textContent?.includes("Application utilisée"))!;
    await set(app, "ChatGPT");
    const other = [...container.querySelectorAll<HTMLInputElement>('input[maxlength="80"]')].find((input) => input.closest("label")?.textContent?.includes("Nom du chatbot"))!;
    await set(other, "Local assistant");
    const unknown = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")!.set!.call(unknown, false); unknown.dispatchEvent(new Event("change", { bubbles: true })); });
    const dates = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
    await set(dates[0]!, "2026-11-01"); await set(dates[1]!, "2026-11-02");
    const calculate = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")!;
    await click(calculate);
    const save = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer mon scénario")!;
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
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Calculer sans compte")!);
    const saveEdit = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer la modification")!;
    await act(async () => { saveEdit.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/personal-ai/declarations/quick-1", expect.objectContaining({ method: "PATCH" }));
    window.dispatchEvent(new CustomEvent("personal-ai-edit-chat-scenario", { detail: {
      id: "quick-1", declaration: { periodStartUtc: null, periodEndUtc: null, quickScenario: {
        chatbot: "OTHER", chatbotLabel: "Local assistant", accessMode: "FREE", frequency: "DAILY", exchanges: null,
        questionCharacters: null, answerCharacters: null, imageUse: null, audioUse: null,
      } },
    } }));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    const finalCancel = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Annuler la modification")!;
    await click(finalCancel);
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});
