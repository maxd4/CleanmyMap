// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OrganizationCollectionsPanel } from "./organization-collections-panel";

const action = {
  id: "00000000-0000-4000-8000-000000000051",
  action_date: "2026-04-03",
  title: "Collecte Alpha",
  status: "completed",
  action_phase: null,
  site_id: null,
  can_manage: false,
};
const base = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Entreprise Alpha",
  role: "member" as const,
  site_id: null,
  members: [],
  sites: [],
  campaigns: [],
  actions: [action],
  collections_available: true,
  actions_has_more: true,
  link_candidates: [],
  candidates_has_more: false,
};

describe("organization collection panel", () => {
  it("renders the shared collection and lets members page without showing preparation controls", () => {
    const onPage = vi.fn();
    const html = renderToStaticMarkup(<OrganizationCollectionsPanel workspace={base} locale="fr" busy={false} offset={100} onPage={onPage} />);
    expect(html).toContain("Collecte Alpha");
    expect(html).toContain("2026-04-03");
    expect(html).not.toContain("Créer une collecte");
    expect(html).toContain("Pages de collectes");
  });

  it("offers preparation only to managers and renders the empty state", () => {
    const owner = { ...base, role: "owner" as const, actions: [], actions_has_more: false };
    const html = renderToStaticMarkup(<OrganizationCollectionsPanel workspace={owner} locale="en" busy={false} offset={0} onPage={() => undefined} onCreateAction={() => undefined} />);
    expect(html).toContain("Create a collection");
    expect(html).not.toContain("/actions/new");
    expect(html).toContain("No collections on this page.");
    expect(html).toContain("disabled");
  });

  it("states when the additive database projection is not deployed yet", () => {
    const html = renderToStaticMarkup(<OrganizationCollectionsPanel workspace={{ ...base, collections_available: false, actions: [] }} locale="fr" busy={false} offset={0} onPage={() => undefined} />);
    expect(html).toContain("temporairement indisponibles");
    expect(html).not.toContain("Aucune collecte sur cette page.");
  });

  it("offers in-place management and audited detach only when both the role and action rights allow it", () => {
    const manager = { ...base, role: "manager" as const, actions: [{ ...action, can_manage: true }] };
    const html = renderToStaticMarkup(<OrganizationCollectionsPanel workspace={manager} locale="fr" busy={false} offset={0} onPage={() => undefined} onManageAction={() => undefined} onDetachAction={() => undefined} />);
    expect(html).toContain("Retirer de l’organisation");
    expect(html).toContain("Gérer la collecte");
    expect(html).not.toContain("/actions/new?tab=after");
    expect(html).not.toContain("/actions/history");
    expect(html).not.toContain("/actions/new");

    const planned = renderToStaticMarkup(<OrganizationCollectionsPanel workspace={{ ...manager, actions: [{ ...action, can_manage: true, action_date: "2026-04-04", action_phase: "pre_action", status: "planned" }] }} locale="fr" busy={false} offset={0} onPage={() => undefined} onDetachAction={() => undefined} />);
    expect(planned).not.toContain("/actions/new?tab=before&amp;actionId");

    const noActionRights = renderToStaticMarkup(<OrganizationCollectionsPanel workspace={{ ...manager, actions: [{ ...action, can_manage: false }] }} locale="fr" busy={false} offset={0} onPage={() => undefined} onDetachAction={() => undefined} />);
    expect(noActionRights).not.toContain("Retirer de l’organisation");

    const member = renderToStaticMarkup(<OrganizationCollectionsPanel workspace={{ ...base, actions: [{ ...action, can_manage: true }] }} locale="fr" busy={false} offset={0} onPage={() => undefined} onDetachAction={() => undefined} />);
    expect(member).not.toContain("Retirer de l’organisation");
    expect(member).not.toContain("Gérer la collecte");
  });

  it("starts duplication through the enterprise workspace callback", async () => {
    const onDuplicateAction = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<OrganizationCollectionsPanel workspace={{ ...base, role: "manager", actions: [{ ...action, can_manage: true }] }} locale="fr" busy={false} offset={0} onPage={() => undefined} onDuplicateAction={onDuplicateAction} />));
      await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Dupliquer la collecte")?.click());
      expect(onDuplicateAction).toHaveBeenCalledWith(action.id);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("routes management to the workspace callback rather than leaving the enterprise space", async () => {
    const onManageAction = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<OrganizationCollectionsPanel workspace={{ ...base, role: "manager", actions: [{ ...action, can_manage: true }] }} locale="fr" busy={false} offset={0} onPage={() => undefined} onManageAction={onManageAction} />));
      await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Gérer la collecte")?.click());
      expect(onManageAction).toHaveBeenCalledWith(action.id);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("exposes day-of-action access only when the action grants management rights", async () => {
    const onDayAction = vi.fn();
    const allowed = { ...base, role: "manager" as const, actions: [{ ...action, can_manage: true }] };
    const host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<OrganizationCollectionsPanel workspace={allowed} locale="fr" busy={false} offset={0} onPage={() => undefined} onDayAction={onDayAction} />));
      await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Jour J")?.click());
      expect(onDayAction).toHaveBeenCalledWith(action.id);
    } finally { await act(async () => root.unmount()); host.remove(); }
    const denied = renderToStaticMarkup(<OrganizationCollectionsPanel workspace={{ ...allowed, actions: [{ ...action, can_manage: false }] }} locale="fr" busy={false} offset={0} onPage={() => undefined} onDayAction={onDayAction} />);
    expect(denied).not.toContain("Jour J");
  });

  it("calls detach only after confirmation and keeps collection paging interactive", async () => {
    const onDetachAction = vi.fn();
    const onPage = vi.fn();
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const previousConfirm = window.confirm;
    window.confirm = confirm;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<OrganizationCollectionsPanel workspace={{ ...base, role: "manager", actions: [{ ...action, can_manage: true }], actions_has_more: true }} locale="fr" busy={false} offset={10} onPage={onPage} onDetachAction={onDetachAction} />);
      });
      const buttons = [...host.querySelectorAll("button")];
      const unlink = buttons.find((button) => button.textContent === "Retirer de l’organisation");
      expect(unlink).toBeDefined();
      await act(async () => { unlink?.click(); });
      expect(onDetachAction).not.toHaveBeenCalled();
      await act(async () => { unlink?.click(); });
      expect(onDetachAction).toHaveBeenCalledWith(action.id, null);
      await act(async () => { buttons.find((button) => button.textContent === "Précédent")?.click(); });
      await act(async () => { buttons.find((button) => button.textContent === "Suivant")?.click(); });
      expect(onPage.mock.calls).toEqual([["previous"], ["next"]]);
      expect(confirm).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => root.unmount());
      host.remove();
      window.confirm = previousConfirm;
    }
  });

  it("lets organization managers move a linked action to the central scope and hides that control from local managers", async () => {
    const onMove = vi.fn();
    const site = "00000000-0000-4000-8000-000000000061";
    const linked = { ...base, role: "manager" as const, sites: [{ id: site, name: "Nord", archived_at: null }], actions: [{ ...action, site_id: site }] };
    const host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<OrganizationCollectionsPanel workspace={linked} locale="fr" busy={false} offset={0} onPage={() => undefined} onMoveAction={onMove} />));
      const select = host.querySelector('select[aria-label="Déplacer l’établissement: Collecte Alpha"]') as HTMLSelectElement;
      const setSelect = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
      setSelect?.call(select, "");
      await act(async () => select.dispatchEvent(new Event("change", { bubbles: true })));
      await act(async () => select.closest("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
      expect(onMove).toHaveBeenCalledWith(action.id, null);
    } finally { await act(async () => root.unmount()); host.remove(); }
    const local = renderToStaticMarkup(<OrganizationCollectionsPanel workspace={{ ...linked, role: "site_manager" }} locale="fr" busy={false} offset={0} onPage={() => undefined} onMoveAction={onMove} />);
    expect(local).not.toContain("Déplacer l’établissement");
  });
});
