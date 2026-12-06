// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrivateActionAccessSection } from "./private-action-access-section";

vi.mock("@/components/ui/qrcode-dialog", () => ({ QRCodeDialog: ({ isOpen, value, title, onClose }: { isOpen: boolean; value: string; title: string; onClose: () => void }) => isOpen ? createElement("output", { "data-testid": "qr" }, `${title}:${value}`, createElement("button", { onClick: onClose }, "Close QR")) : null }));
const actionId = "00000000-0000-4000-8000-000000000001";
let root: Root; let host: HTMLDivElement; let inviteUrl = "";
beforeEach(() => { (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; inviteUrl = ""; host = document.createElement("div"); document.body.append(host); root = createRoot(host); vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === "POST" ? new Response(JSON.stringify({ active: true, url: "https://example.test/private", expiresAt: "2026-12-01T00:00:00Z" }), { status: 200 }) : init?.method === "DELETE" ? new Response("{}", { status: 200 }) : new Response(JSON.stringify({ active: false }), { status: 200 }))); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("PrivateActionAccessSection embedded controls", () => {
  it("keeps a generated code usable before persistence and saves it when the action is persisted", async () => {
    const onChange = vi.fn();
    await act(async () => root.render(createElement(PrivateActionAccessSection, {
      accessMode: "public",
      actionId: null,
      onChange,
      locale: "fr",
    })));
    const invitationMode = [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
      .find(input => input.getAttribute("aria-label") === "Privée, sur invitation");
    await act(async () => invitationMode?.click());
    expect(onChange).toHaveBeenCalledWith("invite_link");
    expect(fetch).not.toHaveBeenCalled();

    await act(async () => root.render(createElement(PrivateActionAccessSection, {
      accessMode: "invite_link",
      actionId: null,
      onChange,
      locale: "fr",
    })));
    const regenerateBeforeSave = [...host.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent?.includes("Régénérer"));
    expect(regenerateBeforeSave?.disabled).toBe(false);
    expect(host.querySelector("code")?.textContent).toMatch(/^[A-Z0-9]{8}$/);

    await act(async () => root.render(createElement(PrivateActionAccessSection, {
      accessMode: "invite_link",
      actionId,
      onChange,
      locale: "fr",
    })));
    expect(fetch).toHaveBeenCalledWith(`/api/actions/${actionId}/private-code`, expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ code: host.querySelector("code")?.textContent }),
    }));
    expect([...host.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent?.includes("Copier"))?.disabled).toBe(false);
    expect([...host.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent?.includes("Régénérer"))?.disabled).toBe(false);
  });

  it("clears code-saving busy state when visibility changes and resumes for the persisted private action", async () => {
    const pendingSaves: Array<(response: Response) => void> = [];
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/private-code") && init?.method === "POST") {
        return new Promise<Response>(resolve => pendingSaves.push(resolve));
      }
      if (url.endsWith("/private-code")) return Promise.resolve(new Response(JSON.stringify({ active: false }), { status: 200 }));
      if (url.endsWith("/invite-link")) return Promise.resolve(new Response(JSON.stringify({ active: false }), { status: 200 }));
      return Promise.resolve(new Response("{}", { status: 200 }));
    }));
    const onChange = vi.fn();
    const render = (accessMode: "public" | "invite_link") => createElement(PrivateActionAccessSection, {
      actionId,
      accessMode,
      onChange,
      locale: "fr",
    });
    await act(async () => root.render(render("invite_link")));
    await act(async () => [...host.querySelectorAll("button")]
      .find(button => button.textContent?.includes("Régénérer"))?.click());
    expect(pendingSaves).toHaveLength(1);
    expect([...host.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent?.includes("Régénérer"))?.disabled).toBe(true);

    await act(async () => root.render(render("public")));
    await act(async () => root.render(render("invite_link")));
    expect(pendingSaves).toHaveLength(2);
    await act(async () => pendingSaves[1](new Response("{}", { status: 200 })));
    expect([...host.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent?.includes("Régénérer"))?.disabled).toBe(false);
    await act(async () => pendingSaves[0](new Response("{}", { status: 200 })));
    expect([...host.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent?.includes("Régénérer"))?.disabled).toBe(false);
  });

  it("offers internal access only in an organization scoped form and keeps it distinct from invitation links", async () => {
    const onChange = vi.fn();
    await act(async () => root.render(createElement(PrivateActionAccessSection, {
      actionId, accessMode: "public", onChange, locale: "en", organizationScoped: true,
    })));
    const internal = [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
      .find(input => input.getAttribute("aria-label") === "Internal, organization members only");
    expect(internal).toBeDefined();
    await act(async () => internal?.click());
    expect(onChange).toHaveBeenCalledWith("internal");
    expect(host.textContent).toContain("Only active members in this organization scope can view and register.");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("generates, exposes, and revokes a canonical invite URL without showing access-mode controls", async () => {
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange: vi.fn(), locale: "en", showModeControl: false, onInvitationUrlChange: url => { inviteUrl = url; } })));
    expect(host.textContent).not.toContain("Access mode");
    const generate = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Generate link"));
    await act(async () => generate?.click());
    expect(inviteUrl).toBe("https://example.test/private");
    expect(host.textContent).toContain("https://example.test/private");
    const revoke = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Revoke"));
    await act(async () => revoke?.click());
    expect(fetch).toHaveBeenCalledWith(`/api/actions/${actionId}/invite-link`, { method: "DELETE" });
    expect(inviteUrl).toBe("");
    expect(host.textContent).toContain("Generate link");
  });

  it("renders a localized safe error when invitation generation is refused", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === "POST" ? new Response("{}", { status: 403 }) : new Response(JSON.stringify({ active: false }), { status: 200 })));
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange: vi.fn(), locale: "fr", showModeControl: false })));
    const generate = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Générer le lien"));
    await act(async () => generate?.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Impossible de générer le lien d’invitation");
  });

  it("loads an existing active URL, exposes its QR code, copies it, and preserves the regular access selector", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ active: true, url: "https://example.test/current", expiresAt: "2026-12-01T00:00:00Z" }), { status: 200 })));
    const onChange = vi.fn();
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange, locale: "fr" })));
    expect(await host.querySelector('[aria-label="Privée, sur invitation"]')).not.toBeNull();
    expect(host.textContent).toContain("https://example.test/current");
    const qr = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("QR code"));
    await act(async () => qr?.click());
    expect(host.querySelector('[data-testid="qr"]')?.textContent).toContain("https://example.test/current");
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Close QR")?.click());
    expect(host.querySelector('[data-testid="qr"]')).toBeNull();
    const copy = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Copier"));
    await act(async () => copy?.click());
    expect(writeText).toHaveBeenCalledWith("https://example.test/current");
    await act(async () => host.querySelector<HTMLInputElement>('[aria-label="Publique"]')?.click());
    expect(onChange).toHaveBeenCalledWith("public");
  });

  it("keeps the invitation manager dormant until an action exists and renders the public mode without private controls", async () => {
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId: null, accessMode: "invite_link", onChange: vi.fn(), showModeControl: false })));
    expect(host.textContent).toContain("Enregistrez pour générer le lien.");
    expect(host.querySelectorAll("button")).toHaveLength(0);
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "public", onChange: vi.fn(), showModeControl: false })));
    expect(host.textContent).not.toContain("QR code");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports unavailable invitation status without exposing a link", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403 })));
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange: vi.fn(), locale: "en", showModeControl: false })));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Unable to read invitation link status.");
    expect(host.textContent).not.toContain("example.test");
  });

  it("notifies the canonical form when public access changes to invitation-only", async () => {
    const onChange = vi.fn();
    await act(async () => root.render(createElement(PrivateActionAccessSection, { accessMode: "public", onChange, locale: "en" })));
    await act(async () => host.querySelector<HTMLInputElement>('[aria-label="Private, by invitation"]')?.click());
    expect(onChange).toHaveBeenCalledWith("invite_link");
  });

  it("rejects a successful response that does not contain a generated URL", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === "POST"
      ? new Response(JSON.stringify({ active: true }), { status: 200 })
      : new Response(JSON.stringify({ active: false }), { status: 200 })));
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange: vi.fn(), locale: "en", showModeControl: false })));
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Generate link"))?.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Unable to generate invitation link.");
  });

  it("keeps link controls available and reports clipboard and revoke failures safely", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error("permission denied")) } });
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === "DELETE"
      ? new Response("{}", { status: 503 })
      : new Response(JSON.stringify({ active: true, url: "https://example.test/private" }), { status: 200 })));
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange: vi.fn(), locale: "en", showModeControl: false })));
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Copy")?.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Clipboard access is unavailable.");
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Revoke"))?.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Unable to revoke invitation link.");
    expect(host.textContent).toContain("https://example.test/private");
  });

  it("does not let a delayed status read overwrite a newly generated invitation", async () => {
    let resolveRead!: (response: Response) => void;
    const callbacks: string[] = [];
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => init?.method === "POST"
      ? Promise.resolve(new Response(JSON.stringify({ active: true, url: "https://example.test/new" }), { status: 200 }))
      : new Promise<Response>(resolve => { resolveRead = resolve; })));
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange: vi.fn(), locale: "en", showModeControl: false, onInvitationUrlChange: url => callbacks.push(url) })));
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Generate link"))?.click());
    await act(async () => resolveRead(new Response(JSON.stringify({ active: true, url: "https://example.test/stale" }), { status: 200 })));
    expect(host.textContent).toContain("https://example.test/new");
    expect(host.textContent).not.toContain("https://example.test/stale");
    expect(callbacks).toContain("https://example.test/new");
    expect(callbacks).not.toContain("https://example.test/stale");
  });

  it("ignores a pending invitation mutation after the access context changes", async () => {
    let resolveRenew!: (response: Response) => void;
    const callbacks: string[] = [];
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => init?.method === "POST"
      ? new Promise<Response>(resolve => { resolveRenew = resolve; })
      : init?.method === "DELETE"
        ? Promise.resolve(new Response("{}", { status: 200 }))
        : Promise.resolve(new Response(JSON.stringify({ active: true, url: "https://example.test/revoked" }), { status: 200 }))));
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange: vi.fn(), locale: "en", showModeControl: false, onInvitationUrlChange: url => callbacks.push(url) })));
    const renew = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Renew link"));
    await act(async () => renew?.click());
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "public", onChange: vi.fn(), locale: "en", showModeControl: false, onInvitationUrlChange: url => callbacks.push(url) })));
    callbacks.length = 0;
    await act(async () => resolveRenew(new Response(JSON.stringify({ active: true, url: "https://example.test/late-renewal" }), { status: 200 })));
    expect(callbacks).not.toContain("https://example.test/late-renewal");
    expect(host.textContent).not.toContain("https://example.test/late-renewal");
  });

  it("removes a revoked token from the component and its parent callback", async () => {
    const changed = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === "DELETE"
      ? new Response("{}", { status: 200 })
      : new Response(JSON.stringify({ active: true, url: "https://example.test/revoked-now" }), { status: 200 })));
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange: vi.fn(), locale: "en", showModeControl: false, onInvitationUrlChange: changed })));
    expect(host.textContent).toContain("https://example.test/revoked-now");
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Revoke"))?.click());
    expect(changed).toHaveBeenLastCalledWith("");
    expect(host.textContent).not.toContain("https://example.test/revoked-now");
  });

  it("notifies parent that the URL is unavailable after server-side revocation", async () => {
    const changed = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ active: false, url: "https://example.test/old-token", revokedAt: "2026-12-01T10:00:00Z" }), { status: 200 })));
    await act(async () => root.render(createElement(PrivateActionAccessSection, { actionId, accessMode: "invite_link", onChange: vi.fn(), locale: "en", showModeControl: false, onInvitationUrlChange: changed })));
    expect(changed).toHaveBeenLastCalledWith("");
    expect(host.textContent).not.toContain("old-token");
  });
});
