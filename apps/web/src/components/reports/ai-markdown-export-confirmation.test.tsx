// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiMarkdownExportConfirmation } from "./ai-markdown-export-confirmation";
import type { ReportGenerationRequest } from "@/lib/reports/report-generation-request";
import type { Locale } from "@/lib/ui/preferences";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("next/image", () => ({
  default: () => null,
}));

const request = {
  input: { type: "single_action" as const, actionId: "00000000-0000-4000-8000-000000000001" },
  detailLevel: "default" as const,
  modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
  theme: "impact" as const,
};

const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mount(requestValue: ReportGenerationRequest = request, locale?: Locale) {
  const host = document.createElement("div");
  document.body.append(host);
  let root!: Root;
  act(() => {
    root = createRoot(host);
    root.render(
      <AiMarkdownExportConfirmation
        request={requestValue}
        triggerLabel="Exporter les données"
        fallbackFilename="cleanmymap-rapport-ia-action.md"
        locale={locale}
        dailyQuotaRequired={false}
        effectiveConfiguration={{
          actionCount: 2,
          scope: "Mes actions",
          period: "6 mois (01/01/2026–30/06/2026)",
          detailLevel: "Par défaut",
          style: "Noir et blanc, sobre",
          includedParts: ["Collecte et déchets"],
          omissions: ["Cartographie décochée"],
        }}
      />,
    );
  });
  mounted.push({ host, root });
  const trigger = host.querySelector<HTMLButtonElement>("button");
  if (!trigger) throw new Error("Export trigger was not rendered.");
  return { host, trigger };
}

afterEach(() => {
  for (const { host, root } of mounted.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AiMarkdownExportConfirmation", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
  });

  it("shows the distinct unavailable and source-qualified production footprint in French and English", () => {
    const french = mount(request, "fr");
    act(() => french.trigger.click());
    const frenchPanel = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(frenchPanel?.textContent).toContain("Empreinte environnementale de la production du rapport");
    expect(frenchPanel?.textContent).toContain("Génération du CSV (indisponible)");
    expect(frenchPanel?.textContent).toContain("Production des cartes (non produit v1)");
    expect(frenchPanel?.textContent).toContain("données insuffisantes; aucune moyenne, plage ou fréquence n’est affichée.");
    expect(frenchPanel?.textContent).toContain("aucune énergie serveur ni eau par export n’est mesurée");
    expect(frenchPanel?.textContent).toContain("scénarios non calibrés");
    expect(frenchPanel?.textContent).toContain("CO₂e : tokens réels, région physique et facteur réseau compatibles manquants.");
    const source = frenchPanel?.querySelector<HTMLAnchorElement>('a[href^="https://cloud.google.com/blog/"]');
    expect(source).not.toBeNull();
    expect(source?.target).toBe("_blank");
    expect(source?.rel).toContain("noopener");

    act(() => {
      const cancel = [...document.querySelectorAll("button")].find((button) => button.textContent === "Retour");
      cancel?.click();
    });
    const english = mount(request, "en");
    act(() => english.trigger.click());
    const englishPanel = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(englishPanel?.textContent).toContain("Environmental footprint of report production");
    expect(englishPanel?.textContent).toContain("no AI inference");
    expect(englishPanel?.textContent).toContain("not measurements or a probability interval");
    expect(englishPanel?.textContent).toContain("direct WUE");
  });

  it("does not fetch or download until explicit confirmation and supports cancellation", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { trigger } = mount();
    act(() => trigger.click());
    const panel = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(panel?.textContent).toContain("Cette action télécharge le Markdown seul si aucune pièce utile n’est nécessaire, sinon un ZIP avec le gabarit adapté. CleanMyMap n’appelle aucun modèle d’IA.");
    expect(panel?.textContent).toContain("Configuration effective");
    expect(panel?.textContent).toContain("2");
    expect(panel?.textContent).toContain("Mes actions");
    expect(panel?.textContent).toContain("Collecte et déchets");
    expect(panel?.textContent).toContain("Cartographie décochée");
    expect(panel?.textContent).toContain("Le nombre de pages ajoutées par l’outil externe n’est pas estimé");
    expect(panel?.className).toContain("calc(100vw-1rem)");
    expect(fetchMock).not.toHaveBeenCalled();

    act(() => {
      const cancel = [...document.querySelectorAll("button")].find((button) => button.textContent === "Retour");
      cancel?.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains the selected template, conditional CSV, page estimate, and media limits in both locales", () => {
    const french = mount(request, "fr");
    act(() => french.trigger.click());
    const frenchText = document.querySelector<HTMLElement>('[role="dialog"]')?.textContent ?? "";
    expect(frenchText).toContain("le gabarit de référence adapté");
    expect(frenchText).toContain("le CSV agrégé est joint lorsqu’il est autorisé");
    expect(frenchText).toContain("Le nombre de pages ajoutées par l’outil externe n’est pas estimé");
    expect(frenchText).toContain("Aucune carte ni photo n’est jointe sans position, source et droits vérifiables");

    act(() => {
      [...document.querySelectorAll("button")].find((button) => button.textContent === "Retour")?.click();
    });
    const english = mount(request, "en");
    act(() => english.trigger.click());
    const englishText = document.querySelector<HTMLElement>('[role="dialog"]')?.textContent ?? "";
    expect(englishText).toContain("matching reference template");
    expect(englishText).toContain("authorized aggregate CSV is included when available");
    expect(englishText).toContain("Pages added by the external tool are not estimated");
    expect(englishText).toContain("No map or photo is attached without a verifiable location, source, and rights");
  });

  it("opens and closes with keyboard, restoring focus to its trigger", () => {
    const { trigger } = mount();
    trigger.focus();
    act(() => { trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("downloads the returned ZIP filename and confirms success", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("PK", {
      headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="cleanmymap-rapport-ia.zip"' },
    }));
    const downloadedBlobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => { downloadedBlobs.push(blob); return "blob:report"; });
    const revokeObjectURL = vi.fn();
    const clicked: HTMLAnchorElement[] = [];
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this); });
    const { trigger } = mount();
    act(() => trigger.click());
    const confirm = [...document.querySelectorAll("button")].find((button) => button.textContent === "Générer le fichier de synthèse");
    await act(async () => { confirm?.click(); await Promise.resolve(); });

    expect(fetchMock).toHaveBeenCalledWith("/api/reports/ai-export", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)).toEqual(request);
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(downloadedBlobs[0]?.size).toBeGreaterThan(0);
    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.download).toBe("cleanmymap-rapport-ia.zip");
    expect(document.querySelector('[role="status"]')?.textContent).toBe("Fichier prêt.");
  });

  it("downloads a desktop ZIP directly without opening a report window", async () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: false }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("PK", {
      headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="cleanmymap-rapport-ia.zip"' },
    })));
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn().mockReturnValue("blob:report"), revokeObjectURL: vi.fn() });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this); });
    const { trigger } = mount();
    act(() => trigger.click());
    const confirm = [...document.querySelectorAll("button")].find((button) => button.textContent === "Générer le fichier de synthèse");
    await act(async () => { confirm?.click(); await Promise.resolve(); });

    expect(open).not.toHaveBeenCalled();
    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.download).toBe("cleanmymap-rapport-ia.zip");
    expect(document.querySelector<HTMLAnchorElement>('a[download="cleanmymap-rapport-ia.zip"]')).not.toBeNull();
    expect([...document.querySelectorAll('[role="status"]')].map((status) => status.textContent).join(" ")).toContain("téléchargement du ZIP");
  });

  it("downloads a desktop Markdown file directly without opening a report window", async () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: false }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("# Brief", {
      headers: { "Content-Disposition": 'attachment; filename="cleanmymap-report.md"' },
    })));
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:report");
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this); });
    const { trigger } = mount();
    act(() => trigger.click());
    const confirm = [...document.querySelectorAll("button")].find((button) => button.textContent === "Générer le fichier de synthèse");
    await act(async () => { confirm?.click(); await Promise.resolve(); });
    expect(open).not.toHaveBeenCalled();
    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.download).toBe("cleanmymap-report.md");
    expect(document.querySelector<HTMLAnchorElement>('a[download="cleanmymap-report.md"]')).not.toBeNull();
    expect([...document.querySelectorAll('[role="status"]')].some((status) => status.textContent?.includes("Le téléchargement a été lancé"))).toBe(true);
  });

  it("shows an independent pending state while the Markdown response is being prepared", async () => {
    let resolveResponse!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { resolveResponse = resolve; })));
    const { trigger } = mount();
    act(() => trigger.click());
    const confirm = [...document.querySelectorAll("button")].find((button) => button.textContent === "Générer le fichier de synthèse");
    act(() => confirm?.click());
    expect(document.querySelector('[role="status"]')?.textContent).toBe("Préparation du téléchargement…");
    expect(confirm?.disabled).toBe(true);

    resolveResponse(new Response(null, { status: 503 }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("n’a pas pu être généré");
  });

  it("shows a network error without triggering a download", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click");
    const { trigger } = mount();
    act(() => trigger.click());
    const confirm = [...document.querySelectorAll("button")].find((button) => button.textContent === "Générer le fichier de synthèse");
    await act(async () => { confirm?.click(); await Promise.resolve(); });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Erreur réseau");
    expect(click).not.toHaveBeenCalled();
  });

  it.each([[413, "taille maximale"], [429, "Trop de demandes"]] as const)("maps rejected export status %i to its safe copy", async (status, message) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status })));
    const { trigger } = mount();
    act(() => trigger.click());
    const confirm = [...document.querySelectorAll("button")].find((button) => button.textContent === "Générer le fichier de synthèse");
    await act(async () => { confirm?.click(); await Promise.resolve(); });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(message);
  });

  it("uses its safe fallback filename and supports an organization scoped confirmation identity", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("brief", { headers: { "Content-Disposition": 'attachment; filename="bad name.md"' } })));
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => "blob:report"), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const organizationRequest: ReportGenerationRequest = {
      input: { type: "organization", scope: { organizationId: "11111111-1111-4111-8111-111111111111", siteId: null, campaignId: null, from: "2026-01-01", to: "2026-12-31" } },
      detailLevel: "default", modules: request.modules,
    };
    const { trigger } = mount(organizationRequest);
    act(() => trigger.click());
    const confirm = [...document.querySelectorAll("button")].find((button) => button.textContent === "Générer le fichier de synthèse");
    await act(async () => { confirm?.click(); await Promise.resolve(); });
    expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="status"]')?.textContent).toBe("Fichier prêt.");
  });
});
