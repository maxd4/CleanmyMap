/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalAiDeclarationClient } from "./personal-ai-declaration-client";
import { calculatePersonalAiDeclaration, parsePersonalAiDeclaration, personalAiDeclarationSchema } from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { estimatePersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";
import { setFormControlValue } from "@/__tests__/support/form-control-test-helpers";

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

  it("keeps an incomplete or contradictory breakdown visible without calculating or saving", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true, user: null });
    await mount(<PersonalAiDeclarationClient unifiedAction showQuickScenario={false} />);
    const total = container.querySelector<HTMLInputElement>("[data-token-volume] input")!;
    const fields = [...container.querySelectorAll<HTMLInputElement>("fieldset input")];
    await enterText(total, "1000");
    await enterText(fields[0]!, "1.5");
    await awaitPreview();
    expect(fields[0]!.value).toBe("1.5");
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).toContain("En attente de saisie");
    await enterText(fields[1]!, "98");
    await awaitPreview();
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).not.toContain("En attente de saisie");
    expect(container.textContent).toContain("980");
    await enterText(fields[2]!, "2");
    await awaitPreview();
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    expect(fields[2]!.value).toBe("2");
    expect([...container.querySelectorAll("button")].some(button => button.textContent?.includes("Lier ce bilan"))).toBe(false);
  });

  it("saves the exclusive allocation with its hypothetical qualification and restores it", async () => {
    let saved: ReturnType<typeof parsePersonalAiDeclaration> | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
      if (!init.method) return new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 });
      saved = parsePersonalAiDeclaration(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ item: { id: "allocation", status: "ACTIVE", declaration: saved,
        snapshot: calculatePersonalAiDeclaration(saved).snapshot, created_at: "2026-12-07T00:00:00.000Z" } }), { status: 201 });
    }));
    await mount(<PersonalAiDeclarationClient showQuickScenario={false} />);
    await enterText(container.querySelector<HTMLInputElement>("[data-token-volume] input")!, "1000");
    const fields = [...container.querySelectorAll<HTMLInputElement>("fieldset input")];
    await enterText(fields[0]!, "1.5");
    await enterText(fields[1]!, "98");
    await awaitPreview();
    await click([...container.querySelectorAll("button")].find(button => button.textContent?.trim() === "Enregistrer dans mon espace privé")!);
    expect(saved?.tokenAllocation).toMatchObject({ mode: "PERCENT", qualification: "ASSUMPTION", total: 1000, processed: 1.5, read: 98, output: null });
    expect(saved?.tokens).toMatchObject({ inputTotal: 995, cacheRead: 980, outputTotal: 5 });
    await click([...container.querySelector('[data-declaration-id="allocation"]')!.querySelectorAll("button")].find(button => button.textContent?.trim() === "Modifier")!);
    const breakdown = [...container.querySelectorAll("fieldset")].find(fieldset => fieldset.querySelector("legend")?.textContent === "Ventilation des tokens")!;
    expect([...breakdown.querySelectorAll<HTMLInputElement>("input")].map(input => input.value)).toEqual(["1.5", "98", ""]);
  });

  it("reconciles advanced cache writes and reasoning with the exclusive counts", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true, user: null });
    await mount(<PersonalAiDeclarationClient unifiedAction showQuickScenario={false} />);
    const breakdown = [...container.querySelectorAll("fieldset")].find(fieldset => fieldset.querySelector("legend")?.textContent === "Ventilation des tokens")!;
    const mode = breakdown.querySelector("select")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(mode, "TOKENS");
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const counts = [...breakdown.querySelectorAll<HTMLInputElement>("input")];
    await enterText(counts[0]!, "30"); await enterText(counts[1]!, "60"); await enterText(counts[2]!, "10");
    const volume = (label: string) => [...container.querySelectorAll<HTMLElement>("[data-token-volume]")]
      .find(element => element.querySelector("span")?.textContent === label)!.querySelector<HTMLInputElement>("input")!;
    await enterText(volume("Cache écrit"), "10");
    await enterText(volume("Entrée non cachée hors écriture"), "20");
    await enterText(volume("Sortie visible"), "4");
    await enterText(volume("Raisonnement"), "6");
    await awaitPreview();
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).not.toContain("En attente de saisie");
    await enterText(volume("Cache écrit"), "31");
    await awaitPreview();
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    expect(volume("Cache écrit").value).toBe("31");
    await enterText(volume("Cache écrit"), "10");
    await awaitPreview();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("explains an unavailable optional extension while retaining the reference preview", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true, user: null });
    await mount(<PersonalAiDeclarationClient unifiedAction showQuickScenario={false} />);
    await enterText(container.querySelector<HTMLInputElement>("[data-token-volume] input")!, "1000");
    const breakdown = [...container.querySelectorAll("fieldset")].find(fieldset => fieldset.querySelector("legend")?.textContent === "Ventilation des tokens")!;
    const counts = [...breakdown.querySelectorAll("input")];
    await enterText(counts[0]!, "50"); await enterText(counts[1]!, "40");
    const refinement = [...container.querySelectorAll("details")].find(details => details.querySelector("summary")?.textContent?.includes("Affiner l’estimation"))!;
    const toggle = refinement.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => { toggle.click(); });
    await awaitPreview();
    expect(container.textContent).toContain("Extension CleanMyMap indisponible");
    expect(container.textContent).toContain("référence calculable est conservée");
    await act(async () => { toggle.click(); });
    await awaitPreview();
    expect(container.textContent).not.toContain("Extension CleanMyMap indisponible");
  });

  it("restores and edits a historical percentage declaration without changing its saved snapshot", async () => {
    const historical = parsePersonalAiDeclaration({
      provider: "MANUAL", source: "MANUAL", sourceVersion: null, provenance: "USER_DECLARED", granularity: "AGGREGATE",
      periodStartUtc: null, periodEndUtc: null, modelRaw: null, modelCanonical: null, operator: null,
      execution: "CLOUD", inferenceRegion: null, access: "API", requestCount: null,
      tokens: { inputTotal: 10, inputUncached: 0, cacheRead: 6, cacheWrite: 4, outputTotal: 2,
        outputVisible: null, outputReasoning: null, reasoningRelation: "INCLUDED" },
      tokenPercentages: { cacheWrite: 40 }, derivedTokenFields: ["inputUncached"],
      hypotheticalTokenFields: ["inputUncached", "cacheWrite"],
      modality: { images: null, audioMinutes: null, videoSeconds: null },
      energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null },
    });
    const snapshot = calculatePersonalAiDeclaration(historical).snapshot;
    const original = JSON.stringify(snapshot);
    const requests: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
      if (!init.method) return new Response(JSON.stringify({ items: [{ id: "legacy", status: "ACTIVE",
        declaration: historical, snapshot, created_at: "2026-12-07T00:00:00.000Z" }], hasMore: false }), { status: 200 });
      requests.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ error: "Save unavailable" }), { status: 503 });
    }));
    await mount(<PersonalAiDeclarationClient showQuickScenario={false} />);
    await click([...container.querySelector('[data-declaration-id="legacy"]')!.querySelectorAll("button")].find(button => button.textContent?.trim() === "Modifier")!);
    const field = [...container.querySelectorAll<HTMLElement>("[data-token-volume]")].find(element => element.querySelector("span")?.textContent === "Cache écrit")!;
    expect(field.querySelector("select")?.value).toBe("PERCENT");
    await enterText(field.querySelector("input")!, "20");
    await awaitPreview();
    await click([...container.querySelectorAll("button")].find(button => button.textContent?.trim() === "Enregistrer la modification")!);
    expect(requests).toHaveLength(1);
    const edited = parsePersonalAiDeclaration((requests[0] as { declaration: unknown }).declaration);
    expect(edited.tokenPercentages).toEqual({ cacheWrite: 20 });
    expect(edited.tokens).toMatchObject({ inputTotal: 10, cacheRead: 6, cacheWrite: 2, inputUncached: 2 });
    expect(JSON.stringify(snapshot)).toBe(original);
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
    expect(calculate).toBeUndefined();
    const aggregateLabel = [...container.querySelectorAll<HTMLElement>("[data-token-volume]")].find((input) => input.textContent?.includes("Total de tokens période"))!;
    const aggregateTotal = aggregateLabel.querySelector<HTMLInputElement>("input")!;
    const aggregateUnit = aggregateLabel.querySelector<HTMLSelectElement>("select")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(aggregateUnit, "BILLIONS"); aggregateUnit.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(aggregateTotal, "15");
      aggregateTotal.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await awaitPreview();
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
    await awaitPreview();
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Enregistrer dans mon espace privé")!);

    expect(stored.current?.declaration.modelCanonical).toBe("anthropic/claude-fable-5.2");
    expect(stored.current?.declaration.scenarioSelection).toMatchObject({ nativeReasoningLevel: "high", nativeReasoningQualification: "DOCUMENTED" });
    expect(stored.current?.snapshot.scientificTrace.model.id).toBe("anthropic/claude-fable-5.2");
    expect(stored.current?.snapshot.scientificTrace.method).toBe("ECOLOGITS_GEOMETRIC_SENSITIVITY");
    expect(stored.current?.snapshot.scientificTrace.architecture.activeParametersBillion).toBeNull();
    expect(stored.current?.snapshot.referenceSensitivity?.qualification).toBe("GEOMETRIC_SENSITIVITY_NOT_CONFIDENCE_INTERVAL");
  });

  it("calculates an anonymous declaration locally without sending usage", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true, user: null });
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await mount(<PersonalAiDeclarationClient showQuickScenario={false} />);
    await enterText(container.querySelector<HTMLInputElement>("[data-token-volume] input")!, "1000");
    await awaitPreview();
    expect(container.textContent).toContain("Résultats qualifiés");
    expect(container.querySelector('[data-testid="personal-ai-result-summary"]')?.textContent).not.toContain("En attente de saisie");
    expect([...container.querySelectorAll("button")].some(button => button.textContent?.trim() === "Calculer")).toBe(false);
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
    await awaitPreview();
    expect(container.textContent).toContain("GPT-6 Luna");
    expect(container.textContent).toContain("U2 · profil hypothétique qualifié");
    expect(container.textContent).toContain("aucun multiplicateur énergétique");
    expect(container.textContent).toContain("Repli générique CleanMyMap");
    expect(container.textContent).toContain("Émissions opérationnelles");
    expect(container.textContent).toContain("Épuisement des ressources");
    expect((globalThis.fetch as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
  });
});
