// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnterpriseOpportunitiesPanel } from "./enterprise-opportunities-panel";

vi.mock("@/components/sections/rubriques/annuaire/use-annuaire-logic", () => ({ useAnnuaireLogic: () => ({ enrichedEntries: [], targetArrondissement: null, searchTerm: "", setSearchTerm: vi.fn(), engagementDomain: "all", setEngagementDomain: vi.fn(), filterContribution: "all", setFilterContribution: vi.fn(), zoneFilter: "all", setZoneFilter: vi.fn(), actorCardsPage: 1, setActorCardsPage: vi.fn(), resetFilters: vi.fn() }) }));
vi.mock("@/components/sections/rubriques/annuaire/annuaire-directory-catalog", () => ({ AnnuaireDirectoryCatalog: ({ onOpenProfile }: { onOpenProfile: (ref: { annuaireEntryId: string }) => void }) => createElement("div", null, createElement("p", null, "Canonical directory filters"), createElement("button", { onClick: () => onOpenProfile({ annuaireEntryId: "directory-entry" }) }, "Open public profile")) }));
vi.mock("@/components/sections/rubriques/annuaire/annuaire-partner-drawer", () => ({ AnnuairePartnerDrawer: ({ onClose }: { onClose: () => void }) => createElement("div", { role: "dialog" }, createElement("button", { onClick: onClose }, "Close public profile")) }));
vi.mock("@/components/sections/rubriques/annuaire/annuaire-catalog.model", () => ({ DEFAULT_CATALOG_PREFERENCES: {}, resolveCatalogEntity: (ref: { annuaireEntryId?: string } | null) => ref ? { directoryEntry: { id: ref.annuaireEntryId } } : null }));
let root: Root; let host: HTMLDivElement;
beforeEach(() => { (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; host = document.createElement("div"); document.body.append(host); root = createRoot(host); vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [{ id: "00000000-0000-4000-8000-000000000001", title: "Nettoyage du canal", action_date: "2026-12-02", locationLabel: "Canal", metadata: { groupJoinEnabled: true } }, { id: "00000000-0000-4000-8000-000000000003", contract: { metadata: { groupJoinEnabled: true, preparationData: { actionTitle: "Berges ouvertes" } }, dates: { observedAt: "2026-12-05" }, location: { label: "Berges" } } }, { id: "00000000-0000-4000-8000-000000000002", title: "Inscriptions fermées", metadata: { groupJoinEnabled: false } }, { nope: true }] }), { status: 200 }))); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("EnterpriseOpportunitiesPanel", () => {
  it("uses the canonical public action list and links eligible results to registration", async () => {
    await act(async () => root.render(createElement(EnterpriseOpportunitiesPanel, { locale: "fr" })));
    const refresh = [...host.querySelectorAll("button")].find(button => button.textContent === "Actualiser");
    await act(async () => refresh?.click());
    expect(fetch).toHaveBeenCalledWith("/api/actions?view=future&limit=100", expect.objectContaining({ cache: "no-store" }));
    expect(host.textContent).toContain("Nettoyage du canal");
    expect(host.textContent).not.toContain("Inscriptions fermées");
    expect(host.textContent).toContain("Berges ouvertes");
    expect(host.querySelector('a[href="/sections/rejoindre-une-action?actionId=00000000-0000-4000-8000-000000000001"]')).not.toBeNull();
    expect(host.textContent).toContain("Canonical directory filters");
  });

  it("reports failed public action searches without fabricating results", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    await act(async () => root.render(createElement(EnterpriseOpportunitiesPanel, { locale: "en" })));
    const refresh = [...host.querySelectorAll("button")].find(button => button.textContent === "Refresh");
    await act(async () => refresh?.click());
    expect(host.textContent).toContain("Public collections are unavailable.");
    expect(host.textContent).not.toContain("Nettoyage du canal");
  });

  it("filters fetched opportunities by the user's search without reloading the canonical source", async () => {
    await act(async () => root.render(createElement(EnterpriseOpportunitiesPanel, { locale: "en" })));
    const refresh = [...host.querySelectorAll("button")].find(button => button.textContent === "Refresh");
    await act(async () => refresh?.click());
    const search = host.querySelector<HTMLInputElement>('input[type="search"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => { setValue?.call(search, "Berges"); search!.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host.textContent).toContain("Berges ouvertes");
    expect(host.textContent).not.toContain("Nettoyage du canal");
    await act(async () => { setValue?.call(search, "no match"); search!.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host.textContent).toContain("No collection matches the search.");
  });

  it("opens and closes a public directory profile through its canonical drawer", async () => {
    await act(async () => root.render(createElement(EnterpriseOpportunitiesPanel, { locale: "fr" })));
    await act(async () => host.querySelector("button")?.click());
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Close public profile")?.click());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it("treats malformed public payloads as an empty result and handles a rejected body", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: null }), { status: 200 })));
    await act(async () => root.render(createElement(EnterpriseOpportunitiesPanel, { locale: "en" })));
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Refresh")?.click());
    expect(host.textContent).toContain("Load public collections to explore open registrations.");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("not json", { status: 200 })));
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Refresh")?.click());
    expect(host.textContent).toContain("Public collections are unavailable.");
  });
});
