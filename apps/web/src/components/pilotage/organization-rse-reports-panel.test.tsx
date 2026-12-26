// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationRseReportsPanel } from "./organization-rse-reports-panel";

const orgId = "00000000-0000-4000-8000-000000000001";
const siteA = "00000000-0000-4000-8000-000000000031";
const siteB = "00000000-0000-4000-8000-000000000032";
const baseWorkspace = {
  id: orgId, name: "Entreprise", role: "owner" as const, site_id: null,
  members: [],
  sites: [{ id: siteA, name: "Nord", archived_at: null }, { id: siteB, name: "Sud", archived_at: null }],
  campaigns: [{ id: "00000000-0000-4000-8000-000000000041", title: "Printemps", starts_on: "2026-01-01", ends_on: "2026-12-31", target_actions: null, state: "active" as const, completed_actions: 1, actions: [], actions_has_more: false }],
  actions: [], actions_has_more: false, collections_available: true, link_candidates: [], candidates_has_more: false,
};
const metric = (value: number | null, known: number, total: number) => ({ value, known, total, coverage: total ? known / total : null });
const result = {
  actions: 2, massDeclaredKg: metric(4, 1, 2), massCalculatedKg: metric(null, 0, 2),
  butts: metric(12, 1, 2), participationsCumulative: metric(5, 1, 2), collectors: metric(3, 1, 2),
  actionDurationMinutes: metric(70, 1, 2), uniquePeople: metric(null, 0, 2), individualHoursDemonstrated: metric(null, 0, 2),
  provenance: { massDeclaredKg: { counts: { declared: 1 }, known: 1, total: 2, coverage: 0.5 } },
  eligibleCollections: [{ actionId: "00000000-0000-4000-8000-000000000099", date: "2026-06-01" }],
  annual: { "2025": { actions: 1 }, "2026": { actions: 1 } },
};

let root: Root;
let host: HTMLDivElement;
let fetchMock: ReturnType<typeof vi.fn>;

function render(props: Partial<ComponentProps<typeof OrganizationRseReportsPanel>> = {}) {
  return act(() => root.render(<OrganizationRseReportsPanel
    active organizationId={orgId} workspace={baseWorkspace} locale="fr"
    siteId="" onSiteChange={vi.fn()} campaignId="" onCampaignChange={vi.fn()}
    from="2026-01-01" onFromChange={vi.fn()} to="2026-12-31" onToChange={vi.fn()} {...props}
  />));
}

beforeEach(() => {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => ({ ok: true, json: async () => {
    if (!init?.method) return { rows: [] };
    const body = String(init.body ?? "");
    if (body.includes('"type":"organization"')) return { item: { id: "00000000-0000-4000-8000-000000000099", report: "Bilan", period: "2026", perimeter: "Entreprise", detail: "Complet", generatedAt: "28/11/26" } };
    return body.includes("comparisonScope") ? { ...result, comparison: result } : result;
  }, blob: async () => new Blob(["period,date\ncurrent,2026-01-01"]) }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("OrganizationRseReportsPanel", () => {
  it("includes commitments only with explicit consent and an organization-wide scope", async () => {
    render();
    const option = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(option.checked).toBe(false);
    await act(async () => { option.click(); });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Générer le PDF privé")?.click(); });
    const request = fetchMock.mock.calls.find(call => String(call[1]?.body).includes('"type":"organization"'));
    expect(JSON.parse(String(request?.[1]?.body)).includeEngagements).toBe(true);
    render({ siteId: siteA });
    expect(host.querySelector('input[type="checkbox"]')).toBeNull();
    render({ workspace: { ...baseWorkspace, role: "site_manager", site_id: siteA } });
    expect(host.querySelector('input[type="checkbox"]')).toBeNull();
  });
  it("loads only after the report view is used and presents known coverage and annual bars", async () => {
    render();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("organizationId=");
    await act(async () => { host.querySelector<HTMLButtonElement>("button")?.click(); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain("4 · 1/2 (50%)");
    expect(host.textContent).toContain("Heures individuelles démontrées : inconnues");
    expect(host.querySelector('[role="img"]')?.getAttribute("aria-label")).toContain("2025, 1");
    expect(host.querySelector('a[href*="actionId=00000000-0000-4000-8000-000000000099"]')?.textContent).toBe("Ouvrir la collecte");
  });

  it("compares two locations using the same campaign and period", async () => {
    render();
    const compare = host.querySelector<HTMLSelectElement>('select[aria-label="Comparer avec l’établissement"]');
    expect(compare).not.toBeNull();
    await act(async () => {
      const setSelect = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
      if (compare) { setSelect?.call(compare, siteB); compare.dispatchEvent(new Event("change", { bubbles: true })); }
    });
    await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Calculer le bilan")?.click(); });
    const payload = JSON.parse(String(fetchMock.mock.calls.find(call => String(call[1]?.body).includes("comparisonScope"))?.[1]?.body));
    expect(payload.comparisonScope).toMatchObject({ organizationId: orgId, siteId: siteB, from: "2026-01-01", to: "2026-12-31" });
    expect(host.textContent).toContain("Comparaison");
  });

  it("sends a custom comparison period and does not expose detailed export to members", async () => {
    render({ workspace: { ...baseWorkspace, role: "member" } });
    await act(async () => {
      const start = host.querySelector<HTMLInputElement>('input[aria-label="Comparer depuis"]');
      const end = host.querySelector<HTMLInputElement>('input[aria-label="Comparer jusqu’au"]');
      const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (start) { setInput?.call(start, "2025-01-01"); start.dispatchEvent(new Event("input", { bubbles: true })); }
      if (end) { setInput?.call(end, "2025-12-31"); end.dispatchEvent(new Event("input", { bubbles: true })); }
    });
    await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Calculer le bilan")?.click(); });
    const payload = JSON.parse(String(fetchMock.mock.calls.find(call => String(call[1]?.body).includes("comparisonScope"))?.[1]?.body));
    expect(payload.comparisonScope).toMatchObject({ from: "2025-01-01", to: "2025-12-31" });
    expect([...host.querySelectorAll("button")].find(button => button.textContent === "Exporter le CSV détaillé")?.disabled).toBe(true);
    expect(host.querySelector('a[href*="actionId="]')).toBeNull();
  });

  it("downloads an allowlisted CSV for responsible roles", async () => {
    const create = vi.fn(() => "blob:report");
    vi.stubGlobal("URL", { ...URL, createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    render();
    await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Exporter le CSV détaillé")?.click(); });
    expect(JSON.parse(String(fetchMock.mock.calls.find(call => String(call[1]?.body).includes('"format":"csv"'))?.[1]?.body)).format).toBe("csv");
    expect(create).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
  });

  it("drops a late response after the selected period changes", async () => {
    let resolveResponse: ((response: { ok: boolean; json: () => Promise<typeof result> }) => void) | undefined;
    fetchMock.mockReturnValueOnce(new Promise(resolve => { resolveResponse = resolve; }));
    render();
    await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Calculer le bilan")?.click(); });
    render({ from: "2026-02-01" });
    await act(async () => { resolveResponse?.({ ok: true, json: async () => result }); });
    expect(host.textContent).not.toContain("4 · 1/2 (50%)");
  });

  it("renders the English copy without triggering a request while inactive", () => {
    render({ locale: "en", active: false });
    expect(host.textContent).toContain("RSE reports");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("hides cross-site comparisons from members and fixed-site roles", () => {
    render({ workspace: { ...baseWorkspace, role: "member" } });
    expect(host.textContent).not.toContain("Comparer avec l’établissement");
    render({ active: false, workspace: { ...baseWorkspace, role: "site_manager", site_id: siteA } });
    expect(host.textContent).not.toContain("Comparer avec l’établissement");
  });

  it("generates a canonical private organization snapshot and exposes its authenticated PDF history", async () => {
    render();
    await act(async () => { host.querySelector<HTMLButtonElement>('button')?.click(); });
    await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Générer le PDF privé")?.click(); });
    const request = fetchMock.mock.calls.find(call => String(call[1]?.body).includes('"type":"organization"'));
    expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({ input: { type: "organization", scope: { organizationId: orgId, from: "2026-01-01", to: "2026-12-31" } }, theme: "impact" });
    expect(host.textContent).toContain("Bilan");
    expect(host.querySelector('a[href*="/api/reports/generations/"]')?.getAttribute("href")).toContain("/pdf?theme=impact");
    expect(host.querySelector('a[href="/api/reports/generations/00000000-0000-4000-8000-000000000099/csv"]')?.textContent).toBe("Exporter le CSV");
    await act(async () => { [...host.querySelectorAll("button")].find(button => button.textContent === "Recréer depuis la version enregistrée")?.click(); });
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining(`/api/reports/generations/00000000-0000-4000-8000-000000000099`), expect.objectContaining({ method: "POST" }));
  });

  it("shows an unavailable state when private history cannot be loaded", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "denied" }) });
    render();
    await act(async () => { await Promise.resolve(); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Bilan indisponible");
  });
});
