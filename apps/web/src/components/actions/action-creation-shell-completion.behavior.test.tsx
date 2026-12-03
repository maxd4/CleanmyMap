// @vitest-environment jsdom

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionCreationSectionFormProps } from "./action-creation-shell.types";
import { ActionBilanView, AfterActionCreationView } from "./action-creation-shell-completion";

vi.mock("./action-declaration/form", () => ({
  ActionDeclarationForm: ({ initialActionId, onActionPersisted }: { initialActionId: string | null; onActionPersisted?: (actionId: string) => void }) => (
    <div data-testid="declaration-form" data-action-id={initialActionId ?? "none"}>
      {!initialActionId ? <button type="button" onClick={() => onActionPersisted?.("action-created")}>Enregistrer l’action</button> : null}
    </div>
  ),
}));
vi.mock("./action-creation-shell-navigation", () => ({
  ActionLifecycleNavigation: ({ actionId }: { actionId: string | null }) => <nav data-testid="lifecycle-navigation" data-action-id={actionId ?? "none"} />,
}));
vi.mock("@/components/actions/action-role-attestations-panel", () => ({
  ActionRoleAttestationsPanel: () => null,
}));
vi.mock("./action-field-roles-panel", () => ({ ActionFieldRolesPanel: () => null }));
vi.mock("./action-form-editors-panel", () => ({ ActionFormEditorsPanel: () => null }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const formProps = {} as ActionCreationSectionFormProps;
let host: HTMLDivElement;
let root: Root;

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("AfterActionCreationView attendance registry lifecycle", () => {
  it("reveals the same server registry immediately after first persistence and on resume", async () => {
    const reads: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => {
      const path = String(url);
      reads.push(path);
      if (path === "/api/actions/action-created") return response({
        status: "ok",
        action: { id: "action-created", actionPhase: "post_action_draft", status: "approved", finalizationEligible: true },
      });
      if (path.endsWith("/equipment-needs")) return response({ needs: [], manager: false });
      return response({
        actionId: "action-created",
        entries: [{
          id: "entry-confirmed", action_id: "action-created", display_label: "Alex Martin", clerk_user_id: "user_123",
          provenance: "confirmed_registration", attendance_status: "unknown", observed_at: null,
          created_by: "system:confirmed-registration", created_at: "2026-10-20T09:00:00.000Z", updated_at: "2026-10-20T09:00:00.000Z",
          updated_by: "system:confirmed-registration", revision: 1, deleted_at: null, deleted_by: null,
        }],
        declared: { total: 3, adults: 2, retired: 0, children: 1 },
        canMarkPresent: false,
      });
    }));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    function CreationAndResumeHarness() {
      const [actionId, setActionId] = useState<string | null>(null);
      return <AfterActionCreationView formProps={formProps} actionId={actionId} fr searchParams={{ tab: "after" }} onActionPersisted={setActionId} />;
    }

    act(() => root.render(<CreationAndResumeHarness />));
    expect(host.querySelector('[data-testid="declaration-form"]')?.getAttribute("data-action-id")).toBe("none");
    expect(reads).toHaveLength(0);
    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Enregistrer l’action"))?.click();
      await Promise.resolve(); await Promise.resolve();
    });
    expect(host.querySelector('[data-testid="declaration-form"]')?.getAttribute("data-action-id")).toBe("action-created");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.querySelector('[data-testid="action-attendance-registry-bilan"]')).not.toBeNull();
    expect(host.textContent).toContain("Alex Martin");
    expect(reads).toHaveLength(3);
    expect(reads).toContain("/api/actions/action-created/attendance-registry");
    expect(reads).toContain("/api/actions/action-created/equipment-needs");
    expect(host.querySelector('[data-testid="lifecycle-navigation"]')?.getAttribute("data-action-id")).toBe("action-created");
  });

  it("renders a resumed action's existing ID into the bilan registry without creating another roster", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => String(url) === "/api/actions/action-resumed"
      ? response({ status: "ok", action: { id: "action-resumed", actionPhase: "post_action_draft", status: "approved", finalizationEligible: true } })
      : String(url).endsWith("/equipment-needs")
      ? response({ needs: [], manager: false })
      : String(url) === "/api/actions/action-resumed/attendance-registry"
      ? response({ actionId: "action-resumed", entries: [], declared: { total: 0, adults: 0, retired: 0, children: 0 }, canMarkPresent: false })
      : response({
      actionId: "action-resumed",
      entries: [],
      declared: { total: 0, adults: 0, retired: 0, children: 0 },
      canMarkPresent: false,
    }));
    vi.stubGlobal("fetch", fetchMock);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<AfterActionCreationView formProps={formProps} actionId="action-resumed" fr searchParams={{ tab: "after", actionId: "action-resumed" }} />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.querySelector('[data-testid="action-attendance-registry-bilan"]')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/api/actions/action-resumed", { method: "GET", cache: "no-store" });
    expect(fetchMock).toHaveBeenCalledWith("/api/actions/action-resumed/attendance-registry", { cache: "no-store" });
    expect(fetchMock).toHaveBeenCalledWith("/api/actions/action-resumed/equipment-needs", { cache: "no-store" });
    expect(host.querySelector('[data-testid="declaration-form"]')?.getAttribute("data-action-id")).toBe("action-resumed");
  });
});

describe("action finalization access", () => {
  it.each([
    ["rejected", { actionPhase: "pre_action", status: "rejected", finalizationEligible: true }, "terminée administrativement"],
    ["cancelled", { actionPhase: "pre_action", status: "cancelled", finalizationEligible: true }, "terminée administrativement"],
    ["already complete", { actionPhase: "post_action_complete", status: "approved", finalizationEligible: true }, "declaration-form"],
  ])("keeps %s finalization on its allowed path", async (_label, action, expected) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => String(url).endsWith("/equipment-needs")
      ? response({ needs: [], manager: false })
      : String(url).endsWith("/attendance-registry")
      ? response({ actionId: "action-state", entries: [], declared: { total: 0, adults: 0, retired: 0, children: 0 }, canMarkPresent: false })
      : response({ status: "ok", action: { id: "action-state", ...action } })));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<ActionBilanView formProps={formProps} actionId="action-state" fr />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    if (expected === "declaration-form") expect(host.querySelector('[data-testid="declaration-form"]')).not.toBeNull();
    else expect(host.textContent).toContain(expected);
  });

  it("surfaces access lookup and transition errors without opening the form", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => String(url).endsWith("/equipment-needs")
      ? response({ needs: [], manager: false })
      : String(url).endsWith("/attendance-registry")
      ? response({ actionId: "forbidden", entries: [], declared: { total: 0, adults: 0, retired: 0, children: 0 }, canMarkPresent: false })
      : response({ status: "error", error: "Accès refusé" }, 403)));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<ActionBilanView formProps={formProps} actionId="forbidden" fr />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Accès refusé");
    expect(host.querySelector('[data-testid="declaration-form"]')).toBeNull();

    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => String(url).endsWith("/equipment-needs")
      ? response({ needs: [], manager: false })
      : String(url).endsWith("/attendance-registry")
      ? response({ actionId: "same-action", entries: [], declared: { total: 0, adults: 0, retired: 0, children: 0 }, canMarkPresent: false })
      : init?.method === "PATCH"
      ? response({ status: "error", error: "Écriture refusée" }, 500)
      : response({ status: "ok", action: { id: "same-action", actionPhase: "pre_action", status: "approved", finalizationEligible: true } })));
    await act(async () => root.render(<ActionBilanView formProps={formProps} actionId="same-action" fr />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Compléter le bilan"))?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Écriture refusée");
    expect(host.querySelector('[data-testid="declaration-form"]')).toBeNull();
  });

  it("keeps a pre-action form out of a direct bilan URL before the event ends", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => String(url) === "/api/actions/same-action"
      ? response({ status: "ok", action: { id: "same-action", actionPhase: "pre_action", status: "approved", finalizationEligible: false } })
      : String(url).endsWith("/equipment-needs")
      ? response({ needs: [], manager: false })
      : response({ actionId: "same-action", entries: [], declared: { total: 0, adults: 0, retired: 0, children: 0 }, canMarkPresent: false }));
    vi.stubGlobal("fetch", fetchMock);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    act(() => root.render(<ActionBilanView formProps={formProps} actionId="same-action" fr searchParams={{ space: "bilan", actionId: "same-action" }} />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(host.textContent).toContain("La pré-action reste ouverte");
    expect(host.querySelector('[data-testid="declaration-form"]')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps a pre-action form out of the legacy tab=after deep link too", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => String(url) === "/api/actions/same-action"
      ? response({ status: "ok", action: { id: "same-action", actionPhase: "pre_action", status: "approved", finalizationEligible: false } })
      : String(url).endsWith("/equipment-needs")
      ? response({ needs: [], manager: false })
      : response({ actionId: "same-action", entries: [], declared: { total: 0, adults: 0, retired: 0, children: 0 }, canMarkPresent: false })));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    act(() => root.render(<AfterActionCreationView formProps={formProps} actionId="same-action" fr searchParams={{ tab: "after", actionId: "same-action" }} />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(host.textContent).toContain("La pré-action reste ouverte");
    expect(host.querySelector('[data-testid="declaration-form"]')).toBeNull();
  });

  it("requires an explicit click after the event end and resumes the same action ID", async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url);
      const method = init?.method ?? "GET";
      calls.push({ url: path, method, body: typeof init?.body === "string" ? init.body : undefined });
      if (path.endsWith("/equipment-needs")) return response({ needs: [], manager: false });
      if (path === "/api/actions/same-action" && method === "GET") return response({ status: "ok", action: { id: "same-action", actionPhase: "pre_action", status: "approved", finalizationEligible: true } });
      if (path === "/api/actions/same-action" && method === "PATCH") return response({ actionId: "same-action", actionPhase: "post_action_draft" });
      if (path.endsWith("/attendance-registry")) return response({ actionId: "same-action", entries: [], declared: { total: 0, adults: 0, retired: 0, children: 0 }, canMarkPresent: false });
      return response({});
    }));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    act(() => root.render(<ActionBilanView formProps={formProps} actionId="same-action" fr searchParams={{ space: "bilan", actionId: "same-action" }} />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.querySelector('[data-testid="declaration-form"]')).toBeNull();
    expect(host.textContent).toContain("Compléter le bilan");
    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(0);

    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Compléter le bilan"))?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(JSON.parse(calls.find((call) => call.method === "PATCH")?.body ?? "{}")).toEqual({ actionPhase: "post_action_draft" });
    expect(host.querySelector('[data-testid="declaration-form"]')?.getAttribute("data-action-id")).toBe("same-action");
  });

  it("retries an access lookup failure and keeps a conflicting finalization mutation retryable", async () => {
    let lookupAttempt = 0;
    let mutationAttempt = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url);
      if (path.endsWith("/equipment-needs")) return response({ needs: [], manager: false });
      if (path.endsWith("/attendance-registry")) return response({ actionId: "retry-action", entries: [], declared: { total: 0, adults: 0, retired: 0, children: 0 }, canMarkPresent: false });
      if (init?.method === "PATCH") {
        mutationAttempt += 1;
        return mutationAttempt === 1
          ? response({ error: "La révision a changé." }, 409)
          : response({ actionId: "retry-action", actionPhase: "post_action_draft" });
      }
      lookupAttempt += 1;
      return lookupAttempt === 1
        ? response({ error: "Accès temporairement indisponible." }, 503)
        : response({ status: "ok", action: { id: "retry-action", actionPhase: "pre_action", status: "approved", finalizationEligible: true } });
    });
    vi.stubGlobal("fetch", fetchMock);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<ActionBilanView formProps={formProps} actionId="retry-action" fr />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Accès temporairement indisponible.");
    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Réessayer"))?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const finalize = () => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Compléter le bilan"))?.click();
    await act(async () => { finalize(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("La révision a changé.");
    expect(host.textContent).toContain("Compléter le bilan");
    await act(async () => { finalize(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.querySelector('[data-testid="declaration-form"]')?.getAttribute("data-action-id")).toBe("retry-action");
    expect(mutationAttempt).toBe(2);
  });
});
