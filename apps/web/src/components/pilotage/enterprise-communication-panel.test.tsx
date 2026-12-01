// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnterpriseCommunicationPanel } from "./enterprise-communication-panel";

vi.mock("@/components/actions/action-declaration/before/private-action-access-section", () => ({
  PrivateActionAccessSection: ({ onInvitationUrlChange }: { onInvitationUrlChange?: (value: string) => void }) => createElement("button", { type: "button", onClick: () => onInvitationUrlChange?.("https://example.test/private-token") }, "Generate private invite"),
}));
vi.mock("@/components/ui/qrcode-dialog", () => ({
  QRCodeDialog: ({ isOpen, value, onClose }: { isOpen: boolean; value: string; onClose: () => void }) => isOpen ? createElement("output", { "data-testid": "public-registration-qr" }, value, createElement("button", { type: "button", onClick: onClose }, "Close QR")) : null,
}));

const privateId = "00000000-0000-4000-8000-000000000051";
const publicId = "00000000-0000-4000-8000-000000000053";
const workspace = { id: "00000000-0000-4000-8000-000000000001", name: "Org", role: "manager" as const, site_id: null, members: [], sites: [], campaigns: [], collections_available: true, actions_has_more: false, link_candidates: [], candidates_has_more: false, actions: [
  { id: privateId, title: "Collecte privée", action_date: "2026-12-02", action_phase: "pre_action", status: "approved", site_id: null, can_manage: true },
  { id: publicId, title: "Collecte publique", action_date: "2026-12-03", action_phase: "post_action_complete", status: "approved", site_id: null, can_manage: true },
  { id: "00000000-0000-4000-8000-000000000052", title: "Autre collecte", action_date: "2026-12-03", action_phase: null, status: "approved", site_id: null, can_manage: false },
] };
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "ok", action: { accessMode: "invite_link", actionDate: "2026-12-02", locationLabel: "Parc public", eventStartTime: "09:00", eventEndTime: "11:00", preparationData: { safetyInstructions: "Porter des gants" } } }), { status: 200 })));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("EnterpriseCommunicationPanel", () => {
  it("loads selected manager-authorized action details and drafts from verified values", async () => {
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "fr" })));
    const select = host.querySelector("select");
    expect(select?.querySelectorAll("option")).toHaveLength(3);
    expect(host.textContent).not.toContain("Autre collecte");
    await act(async () => { select!.value = privateId; select!.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(fetch).toHaveBeenCalledWith(`/api/actions/${privateId}`, expect.objectContaining({ cache: "no-store" }));
    expect(host.textContent).toContain("Parc public");
    expect(host.textContent).toContain("Porter des gants");
    expect(host.textContent).toContain("QR code");
  });

  it("does not enable private sharing until the canonical invitation URL is generated", async () => {
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "en" })));
    const select = host.querySelector("select");
    await act(async () => { select!.value = privateId; select!.dispatchEvent(new Event("change", { bubbles: true })); });
    const copy = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Copy text"));
    expect((copy as HTMLButtonElement).disabled).toBe(true);
    const generate = [...host.querySelectorAll("button")].find(button => button.textContent === "Generate private invite");
    await act(async () => generate?.click());
    expect(host.querySelector("textarea")?.value).toContain("https://example.test/private-token");
    expect((copy as HTMLButtonElement).disabled).toBe(false);
  });

  it("uses the public registration route and asks the canonical Reports engine for completed actions", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => String(input).includes("/api/reports/generations")
      ? new Response(JSON.stringify({ item: { id: "report-generation" } }), { status: 200 })
      : new Response(JSON.stringify({ status: "ok", action: { accessMode: "public", actionDate: "2026-12-02", locationLabel: "Parc public", actionPhase: "post_action_complete" } }), { status: 200 })));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "fr" })));
    const select = host.querySelector("select");
    await act(async () => { select!.value = privateId; select!.dispatchEvent(new Event("change", { bubbles: true })); });
    const copy = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Copier le texte"));
    expect((copy as HTMLButtonElement).disabled).toBe(false);
    expect(host.querySelector("textarea")?.value).toContain("/sections/rejoindre-une-action?actionId=");
    const generate = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Générer le rapport officiel"));
    await act(async () => generate?.click());
    expect(fetch).toHaveBeenCalledWith("/api/reports/generations", expect.objectContaining({ method: "POST" }));
    expect(host.querySelector('a[href="/api/reports/generations/report-generation/pdf?theme=impact"]')).not.toBeNull();
  });

  it("shows the canonical QR dialog for the actual public registration URL", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "ok", action: { accessMode: "public" } }), { status: 200 })));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "fr" })));
    const select = host.querySelector("select");
    await act(async () => { select!.value = privateId; select!.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Afficher le QR code")?.click());
    expect(host.querySelector('[data-testid="public-registration-qr"]')?.textContent).toBe(`http://localhost:3000/sections/rejoindre-une-action?actionId=${privateId}Close QR`);
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Close QR")?.click());
    expect(host.querySelector('[data-testid="public-registration-qr"]')).toBeNull();
  });

  it("fails closed when the canonical action editor denies access", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 })));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "en" })));
    const select = host.querySelector("select");
    await act(async () => { select!.value = privateId; select!.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Access to this collection was denied.");
    expect(host.querySelector("textarea")).toBeNull();
  });

  it("explains clipboard failure without blocking manual selection of the prepared message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "ok", action: { accessMode: "public", actionDate: "2026-12-02" } }), { status: 200 })));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "fr" })));
    const select = host.querySelector("select");
    await act(async () => { select!.value = privateId; select!.dispatchEvent(new Event("change", { bubbles: true })); });
    const copy = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Copier le texte"));
    await act(async () => copy?.click());
    expect(host.querySelector("textarea")).not.toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("presse-papiers est indisponible");
  });

  it("shares the prepared public link and reports rejected official generation", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => String(input).includes("/api/reports/generations")
      ? new Response(JSON.stringify({ error: "not eligible" }), { status: 403 })
      : new Response(JSON.stringify({ status: "ok", action: { accessMode: "public", actionPhase: "post_action_complete" } }), { status: 200 })));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "en" })));
    const select = host.querySelector("select");
    await act(async () => { select!.value = privateId; select!.dispatchEvent(new Event("change", { bubbles: true })); });
    const shareButton = [...host.querySelectorAll("button")].find(button => button.textContent === "Share…");
    await act(async () => shareButton?.click());
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: expect.stringContaining("/sections/rejoindre-une-action") }));
    const report = [...host.querySelectorAll("button")].find(button => button.textContent === "Generate official report");
    await act(async () => report?.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("not eligible");
  });

  it("ignores out-of-order action details after a fast selection change", async () => {
    let resolvePrivate!: (response: Response) => void;
    let resolvePublic!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => String(input).includes(privateId)
      ? new Promise<Response>(resolve => { resolvePrivate = resolve; })
      : new Promise<Response>(resolve => { resolvePublic = resolve; })));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "en" })));
    const select = host.querySelector("select")!;
    await act(async () => { select.value = privateId; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { select.value = publicId; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => resolvePublic(new Response(JSON.stringify({ action: { accessMode: "public", locationLabel: "Current location" } }), { status: 200 })));
    await act(async () => resolvePrivate(new Response(JSON.stringify({ action: { accessMode: "invite_link", locationLabel: "Stale location" } }), { status: 200 })));
    expect(host.querySelector("textarea")?.value).toContain("Current location");
    expect(host.querySelector("textarea")?.value).not.toContain("Stale location");
    expect(host.querySelector("textarea")?.value).toContain(publicId);
  });

  it("fails closed for missing or unknown access modes and after permission loss", async () => {
    const responseState: { accessMode?: unknown } = {};
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ action: { accessMode: responseState.accessMode, locationLabel: "No mode" } }), { status: 200 })));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "fr" })));
    const select = host.querySelector("select")!;
    await act(async () => { select.value = publicId; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Mode d’accès inconnu");
    expect([...host.querySelectorAll("button")].find(button => button.textContent?.includes("Copier"))?.getAttribute("disabled")).not.toBeNull();

    responseState.accessMode = "mystery";
    await act(async () => { select.value = privateId; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { select.value = publicId; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Mode d’accès inconnu");

    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace: { ...workspace, actions: workspace.actions.map(item => ({ ...item, can_manage: item.id !== publicId })) }, locale: "fr" })));
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("droits");
  });

  it("does not resurrect a late PDF generation for a different selection", async () => {
    let resolveReport!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => String(input).includes("/api/reports/generations")
      ? new Promise<Response>(resolve => { resolveReport = resolve; })
      : Promise.resolve(new Response(JSON.stringify({ action: { accessMode: "public", actionPhase: "post_action_complete" } }), { status: 200 }))));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "en" })));
    const select = host.querySelector("select")!;
    await act(async () => { select.value = publicId; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Generate official report")?.click());
    await act(async () => { select.value = privateId; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => resolveReport(new Response(JSON.stringify({ item: { id: "late-report" } }), { status: 200 })));
    expect(host.querySelector('a[href*="late-report"]')).toBeNull();
  });

  it("treats native share cancellation as neutral and reports actual share failures", async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException("dismissed", "AbortError")).mockRejectedValueOnce(new Error("share failed"));
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ action: { accessMode: "public" } }), { status: 200 })));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "en" })));
    const select = host.querySelector("select")!;
    await act(async () => { select.value = publicId; select.dispatchEvent(new Event("change", { bubbles: true })); });
    const shareButton = [...host.querySelectorAll("button")].find(button => button.textContent === "Share…")!;
    await act(async () => { shareButton.click(); await Promise.resolve(); });
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await act(async () => { shareButton.click(); await Promise.resolve(); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Sharing failed");
  });

  it("never offers a public URL for internal collections", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ action: { accessMode: "internal" } }), { status: 200 })));
    await act(async () => root.render(createElement(EnterpriseCommunicationPanel, { workspace, locale: "fr" })));
    const select = host.querySelector("select")!;
    await act(async () => { select.value = publicId; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host.querySelector("textarea")?.value).not.toContain("sections/rejoindre-une-action");
    expect([...host.querySelectorAll("button")].find(button => button.textContent?.includes("Copier"))?.hasAttribute("disabled")).toBe(true);
    expect(host.querySelector('[data-testid="public-registration-qr"]')).toBeNull();
  });
});
