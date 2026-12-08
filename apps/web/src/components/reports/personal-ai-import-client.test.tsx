/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalAiImportClient } from "./personal-ai-import-client";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const clerk = vi.hoisted(() => ({ useUser: vi.fn() }));
vi.mock("@clerk/nextjs", () => ({ useUser: clerk.useUser }));

let container: HTMLDivElement;
let root: Root;

async function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<PersonalAiImportClient />));
}

async function upload(file: File) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("Import file input is missing");
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
}

async function clickButton(label: string) {
  const button = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label);
  if (!button) throw new Error(`Button not found: ${label}`);
  await act(async () => button.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
}

function openAiUsageFixture(offsetSeconds = 0) {
  return {
    object: "page", data: [{ object: "bucket", start_time: 1730419200 + offsetSeconds, end_time: 1730505600 + offsetSeconds, results: [{
      input_tokens: 1000, input_cached_tokens: 400, input_cache_write_tokens: 100, input_uncached_tokens: 500,
      output_tokens: 500, num_model_requests: 5, model: null, project_id: "project-fixture", api_key_id: "key-fixture",
    }] }], has_more: false, next_page: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(File.prototype, "text", { configurable: true, value: function (this: File) {
    return Promise.resolve(this.name.endsWith(".csv")
      ? "start,end,model,input,output,row_id\n2024-11-01T00:00:00Z,2024-11-02T00:00:00Z,gpt-fixture,10,5,row-fixture"
      : JSON.stringify(openAiUsageFixture(this.name.includes("later") ? 86_400 : 0)));
  } });
});

async function setField(label: string, value: string) {
  const control = [...container.querySelectorAll("label")].find((item) => item.textContent?.includes(label))?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
  if (!control) throw new Error(`Input not found: ${label}`);
  await act(async () => {
    if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
      const prototype = control instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(control, value);
      control.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      control.value = value;
    }
    control.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function addLocalSupplement(volume: string) {
  await setField("Fournisseur / produit", "openai:api");
  await setField("Tokens", volume);
  await setField("Début inclus", "2024-11-01");
  await setField("Fin incluse", "2024-11-01");
  await setField("Provenance", "Relevé manuel qualifié");
  await setField("Incertitude / limites", "Volume partiel");
  const scope = [...container.querySelectorAll("label")].find((item) => item.textContent?.includes("hors du périmètre fournisseur"))?.querySelector<HTMLInputElement>("input[type=checkbox]");
  if (!scope) throw new Error("Supplement scope confirmation is missing");
  await act(async () => scope.click());
  await clickButton("Ajouter au calcul local");
}
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  Reflect.deleteProperty(File.prototype, "text");
  vi.unstubAllGlobals();
});

describe("PersonalAiImportClient", () => {
  it("previews supported JSON anonymously and never reads or writes private APIs", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await upload(new File([JSON.stringify(openAiUsageFixture())], "usage.json", { type: "application/json" }));

    expect(container.textContent).toContain("Aperçu · 1 ligne(s)");
    expect(container.textContent).toContain("L'aperçu reste anonyme");
    expect(container.textContent).toContain("Compléter un relevé partiel");
    expect(container.textContent).toContain("activité physique");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("project-fixture");
  });

  it("shows the distinct historical correction as an illustrative hypothesis", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true });
    vi.stubGlobal("fetch", vi.fn());
    await mount();
    await clickButton("Charger l’exemple historique CleanMyMap (isolé)");
    expect(container.textContent).toContain("15 000 000 000");
    expect(container.textContent).toContain("5 000 000 000");
    expect(container.textContent).toContain("20 000 000 000");
    expect(container.textContent).toContain("33,33 %");
    expect(container.textContent).toContain("modèles et ventilation non établis");
    expect(container.textContent).toContain("Trace et hypothèses");
  });

  it("keeps a local supplement but revalidates it when the selected import and file change", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true });
    vi.stubGlobal("fetch", vi.fn());
    await mount();
    await addLocalSupplement("20");
    await upload(new File(["first"], "usage.json", { type: "application/json" }));
    expect(container.textContent).toContain("Chevauchement possible");
    expect(container.textContent).toContain("complément exclu des agrégats");

    const rowCheckbox = container.querySelector<HTMLInputElement>("li input[type=checkbox]");
    if (!rowCheckbox) throw new Error("Imported row selection is missing");
    await act(async () => rowCheckbox.click());
    expect(container.textContent).not.toContain("complément exclu des agrégats");
    expect(container.textContent).toContain("estimé : 20");

    await upload(new File(["later"], "usage-later.json", { type: "application/json" }));
    expect(container.textContent).not.toContain("complément exclu des agrégats");
    expect(container.textContent).toContain("estimé : 20");
  });

  it("preserves a blank local token volume as unknown, never as zero", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true });
    vi.stubGlobal("fetch", vi.fn());
    await mount();
    await addLocalSupplement("");
    expect(container.textContent).toContain("estimé : Inconnu / NA");
    expect(container.textContent).toContain("Total consolidé connu : Inconnu / NA");
    expect(container.textContent).not.toContain("estimé : 0");
  });

  it("rejects unsupported files without starting any import request", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: false, isLoaded: true });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await upload(new File(["secret"], "usage.exe"));

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Format non pris en charge");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not confirm a private import when duplicate verification fails", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: true, isLoaded: true });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => String(input).includes("/api/personal-ai/declarations?")
      ? new Response("{}", { status: 503 })
      : new Response("{}", { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await upload(new File(["fixture"], "usage.json", { type: "application/json" }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Les déclarations existantes n'ont pas pu être vérifiées");
    expect(container.textContent).not.toContain("Confirmer");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/api/personal-ai/declarations?");
  });

  it("maps a CSV with explicit identity and confirms normalized rows after owner-scoped duplicate reads", async () => {
    clerk.useUser.mockReturnValue({ isSignedIn: true, isLoaded: true });
    let declarationsUpdated = false;
    const onDeclarationsUpdated = () => { declarationsUpdated = true; };
    window.addEventListener("personal-ai-declarations-updated", onDeclarationsUpdated);
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.startsWith("/api/personal-ai/declarations?")) return new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 });
      return new Response(JSON.stringify({ items: [{
        id: "saved-import-1", status: "ACTIVE", declaration: {
          periodStartUtc: "2024-11-01T00:00:00.000Z", modelRaw: "gpt-fixture", tokens: { inputTotal: 10, outputTotal: 5 },
        },
      }] }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await upload(new File(["fixture"], "usage.csv", { type: "text/csv" }));
    const select = (label: string, value: string) => {
      const control = [...container.querySelectorAll("label")].find((item) => item.textContent?.includes(label))?.querySelector("select");
      if (!control) throw new Error(`Select not found: ${label}`);
      return act(async () => { control.value = value; control.dispatchEvent(new Event("change", { bubbles: true })); });
    };
    await select("Unité des tokens", "tokens");
    await select("Début UTC", "start");
    await select("Fin UTC", "end");
    await select("Modèle", "model");
    await select("Entrée (tokens)", "input");
    await select("Sortie (tokens)", "output");
    const identity = [...container.querySelectorAll("label")].find((item) => item.textContent?.trim() === "row_id")?.querySelector("input[type=checkbox]") as HTMLInputElement | undefined;
    if (!identity) throw new Error("Source identity checkbox is missing");
    await act(async () => { identity.click(); });
    await clickButton("Analyser le mapping");

    expect(container.textContent).toContain("Aperçu · 1 ligne(s)");
    const previewSelection = container.querySelector<HTMLLIElement>("li input[type=checkbox]")!;
    await act(async () => previewSelection.click());
    expect([...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Confirmer"))?.disabled).toBe(true);
    await act(async () => previewSelection.click());
    await clickButton("Confirmer 1 ligne(s)");
    expect(container.textContent).toContain("1 ligne(s) relue(s)");
    expect(declarationsUpdated).toBe(true);
    window.removeEventListener("personal-ai-declarations-updated", onDeclarationsUpdated);
    expect(calls.map((call) => call.url)).toEqual([
      "/api/personal-ai/declarations?limit=50&offset=0",
      "/api/personal-ai/imports",
    ]);
    expect(calls[1]?.init.method).toBe("POST");
    expect(String(calls[1]?.init.body)).not.toContain("row-fixture");
  });
});
