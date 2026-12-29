/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalAiPostEstimateActions, takePersonalAiSignInDraft } from "./personal-ai-post-estimate-actions";
import type { PersonalAiFootprintEstimate } from "@/lib/environmental-impact-estimator/personal-ai-estimator";
import type { PersonalAiDeclarationDraft } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/environmental-impact-estimator/personal-ai-snapshot-identity", () => ({
  personalAiSnapshotIdentity: async () => "a".repeat(64),
}));
const estimate = { physicalTotals: { operationalKgCo2e: null } } as PersonalAiFootprintEstimate;
const draft = { periodStartUtc: null, periodEndUtc: null } as PersonalAiDeclarationDraft;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); sessionStorage.clear(); vi.unstubAllGlobals(); });
async function click(label: string) {
  const button = [...host.querySelectorAll("button")].find(item => item.textContent?.includes(label));
  if (!button) throw new Error("Missing button " + label);
  await act(async () => { button.click(); });
}
describe("post-estimate actions", () => {
  it("shows catalog advice and keeps an unavailable collection goal disabled", async () => {
    await act(async () => root.render(<PersonalAiPostEstimateActions locale="fr" signedIn estimate={estimate} draft={draft} />));
    await click("Construire mon plan");
    expect(host.textContent).toContain("Financer un projet environnemental");
    expect(host.textContent).toContain("NA");
    expect([...host.querySelectorAll("button")].find(b => b.textContent?.includes("Créer une Cleanwalk"))?.disabled).toBe(true);
  });
  it("marks commercial references as new-tab links in French and English", async () => {
    const linkedEstimate = {
      ...estimate,
      executionEnvironment: "cloud_api",
      physicalTotals: { operationalKgCo2e: 1, facilityEnergyKwh: 1 },
    } as PersonalAiFootprintEstimate;
    for (const [locale, label] of [["fr", "Financer un projet environnemental"], ["en", "Fund an environmental project"]] as const) {
      await act(async () => root.render(<PersonalAiPostEstimateActions key={locale} locale={locale} signedIn estimate={linkedEstimate} draft={draft} />));
      await click(locale === "fr" ? "Construire mon plan" : "Build my action plan");
      expect(host.textContent).toContain(label);
      const link = host.querySelector<HTMLAnchorElement>('a[href^="https://"]');
      expect(link?.target).toBe("_blank");
      expect(link?.rel).toBe("noopener noreferrer");
      expect(link?.getAttribute("aria-describedby")?.split(/\s+/)).toContain("cmm-new-tab-hint");
    }
  });
  it("asks for the missing period on save and sends the selected company once", async () => {
    const org = "00000000-0000-4000-8000-000000000001";
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === "POST"
      ? { id: "00000000-0000-4000-8000-000000000002" } : { organizations: [{ id: org, name: "Example" }] })));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<PersonalAiPostEstimateActions locale="en" signedIn estimate={estimate} draft={draft} />));
    await click("Link this report");
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(host.querySelector("dialog")?.open).toBe(true);
    expect(host.querySelectorAll('input[type="date"]')).toHaveLength(2);
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method)).toBe(true);
    const dates = host.querySelectorAll<HTMLInputElement>('input[type="date"]');
    const change = async (control: HTMLInputElement | HTMLSelectElement, value: string) => {
      await act(async () => {
        const proto = control instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(control, value);
        control.dispatchEvent(new Event(control instanceof HTMLInputElement ? "input" : "change", { bubbles: true }));
      });
    };
    await change(dates[0], "2026-01-01"); await change(dates[1], "2026-02-01");
    await act(async () => { host.querySelectorAll<HTMLInputElement>('input[name="scope"]')[1].click(); });
    expect(host.textContent).toContain("Example");
    await change(host.querySelector("select")!, org);
    const form = host.querySelector("dialog form")!;
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    await act(async () => { host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(writes).toHaveLength(1);
    expect(JSON.parse(String(writes[0][1]?.body))).toMatchObject({ personal: false, organizations: [org] });
    expect(host.textContent).toContain("Report saved");
  });
  it("consumes a temporary sign-in draft once and rejects expired drafts", () => {
    sessionStorage.setItem("cmm-personal-ai-sign-in-draft-v1", JSON.stringify({ expires: Date.now() + 10000, draft }));
    expect(takePersonalAiSignInDraft()).toEqual(draft);
    expect(takePersonalAiSignInDraft()).toBeNull();
    sessionStorage.setItem("cmm-personal-ai-sign-in-draft-v1", JSON.stringify({ expires: 0, draft }));
    expect(takePersonalAiSignInDraft()).toBeNull();
  });
});
