// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";
import { OrganizationCampaignsPanel } from "./organization-campaigns-panel";

const orgId = "00000000-0000-4000-8000-000000000001";
const campaignId = "00000000-0000-4000-8000-000000000041";
const actionId = "00000000-0000-4000-8000-000000000051";
const workspace = (role: OrganizationWorkspace["role"] = "owner"): OrganizationWorkspace => ({
  id: orgId, name: "Alpha", role, site_id: null, members: [], sites: [], actions: [], actions_has_more: false,
  collections_available: true, link_candidates: [], candidates_has_more: false,
  campaigns: [{ id: campaignId, title: "Campagne", starts_on: "2026-01-01", ends_on: "2026-12-31", target_actions: 2, state: "active", completed_actions: 1, actions: [{ id: actionId, title: "Collecte", action_date: "2026-03-01", action_phase: "post_action_complete", status: "approved", site_id: null }], actions_has_more: false }],
});

let root: Root;
let host: HTMLDivElement;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ campaigns: [{ campaign_id: campaignId, actions: [{ id: actionId, title: "Collecte", action_date: "2026-03-01", action_phase: "post_action_complete", status: "approved", site_id: null }], actions_has_more: false }] }), { status: 200 }))); (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("organization campaign panel", () => {
  it("shows server-derived progress, linked calendar entries, and a removable link", async () => {
    const onMutate = vi.fn();
    await act(async () => root.render(<OrganizationCampaignsPanel workspace={workspace()} locale="fr" busy={false} onMutate={onMutate} />));
    expect(host.textContent).toContain("mécénat non financier");
    expect(host.textContent).toContain("Aucun paiement n’est enregistré ici.");
    expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("50");
    expect(host.textContent).toContain("État: En cours");
    expect(host.textContent).toContain("2026-03-01");
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Retirer")?.click());
    expect(onMutate).toHaveBeenCalledWith(orgId, { operation: "campaign_action", campaignId, actionId, remove: true });
  });

  it("separates campaign dates, rejects an inverted period, and preserves archived history", async () => {
    const onMutate = vi.fn();
    const data = workspace();
    data.campaigns[0] = { ...data.campaigns[0]!, state: "archived", actions: [], actions_has_more: false };
    await act(async () => root.render(<OrganizationCampaignsPanel workspace={data} locale="fr" busy={false} onMutate={onMutate} />));
    expect(host.textContent).toContain("Campagne");
    expect(host.querySelectorAll('input[type="date"]')).toHaveLength(2);
    const dates = [...host.querySelectorAll<HTMLInputElement>('input[type="date"]')];
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(dates[0], "2026-12-31");
    await act(async () => dates[0]?.dispatchEvent(new Event("input", { bubbles: true })));
    setter?.call(dates[1], "2026-01-01");
    await act(async () => dates[1]?.dispatchEvent(new Event("input", { bubbles: true })));
    expect(host.querySelector<HTMLButtonElement>("form button")?.disabled).toBe(true);
    expect([...host.querySelectorAll("button")].some(button => button.textContent === "Archiver")).toBe(false);
    expect(onMutate).not.toHaveBeenCalled();
  });

  it("keeps members read-only and offers no mutation form", async () => {
    await act(async () => root.render(<OrganizationCampaignsPanel workspace={workspace("member")} locale="en" busy={false} onMutate={vi.fn()} />));
    expect(host.querySelectorAll("form")).toHaveLength(0);
    expect(host.textContent).toContain("Collection calendar");
  });
});
