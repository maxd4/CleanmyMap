// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createReactDomHarness } from "@/__tests__/support/action-behavior-test-helpers";
import type { ActionAttendanceEntryRow } from "@/types/database";
vi.mock("./action-field-roles-panel", () => ({ ActionFieldRolesPanel: () => null }));
vi.mock("./action-role-attestations-panel", () => ({ ActionRoleAttestationsPanel: () => null }));
vi.mock("./action-form-editors-panel", () => ({ ActionFormEditorsPanel: () => null }));
import { ActionAttendanceRegistryEntryPoint, ActionAttendanceRegistryPanel } from "./action-attendance-registry-panel";

function entry(id: string, display_label: string, status: ActionAttendanceEntryRow["attendance_status"] = "unknown", clerk_user_id: string | null = null): ActionAttendanceEntryRow {
  return {
    id, action_id: "action-1", display_label, clerk_user_id, provenance: clerk_user_id ? "organizer_link" : "organizer_entry",
    attendance_status: status, observed_at: status === "present" || status === "absent" ? "2026-10-21T09:00:00.000Z" : null,
    created_by: "clerk-owner", created_at: "2026-10-20T09:00:00.000Z", updated_at: "2026-10-20T09:00:00.000Z",
    updated_by: "clerk-owner", revision: 1, deleted_at: null, deleted_by: null,
    planning_structure_key: null, planning_slot_ordinal: null, is_planned_slot: false,
    demographic_category: null, demographic_category_source: null,
  };
}

let active = [entry("entry-1", "Alex Martin"), entry("entry-2", "Alex Martin", "present"), entry("entry-3", "Sam", "absent")];
let requests: Array<Record<string, unknown>> = [];
const harness = createReactDomHarness();
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function setInput(input: HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await Promise.resolve();
  });
}

async function setSelect(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await Promise.resolve();
  });
}

function fieldInput(host: HTMLElement, labelText: string): HTMLInputElement | null {
  return [...host.querySelectorAll<HTMLElement>(".cmm-field")]
    .find((field) => field.querySelector("label")?.textContent?.includes(labelText))
    ?.querySelector("input") ?? null;
}

afterEach(() => {
  harness.cleanup();
  active = [entry("entry-1", "Alex Martin"), entry("entry-2", "Alex Martin", "present"), entry("entry-3", "Sam", "absent")];
  requests = [];
  vi.restoreAllMocks();
});

describe("ActionAttendanceRegistryPanel with the real registry hook", () => {
  it("synchronizes structure callbacks only after member_add and assign_structure succeed, retaining both for conflict retries", async () => {
    const orgA = "org-a";
    const orgB = "org-b";
    let roster = [{ ...entry("entry-1", "Alex Martin"), planning_structure_key: orgA }];
    const requestBodies: Array<Record<string, unknown>> = [];
    const callbackOrder: string[] = [];
    const failedByOperation = new Map<string, number>([["member_add", 1], ["assign_structure", 1]]);
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        requestBodies.push(body);
        const operation = String(body.operation);
        if ((failedByOperation.get(operation) ?? 0) > 0) {
          failedByOperation.set(operation, (failedByOperation.get(operation) ?? 0) - 1);
          return response({ error: "Le registre a changé. Réessayez." }, 409);
        }
        if (operation === "member_add") {
          const created = { ...entry("entry-new", String(body.displayLabel)), planning_structure_key: String(body.structureKey), revision: 1 };
          roster = [...roster, created];
          return response({ entry: created });
        }
        if (operation === "assign_structure") {
          const updated = { ...roster.find((row) => row.id === body.entryId)!, planning_structure_key: String(body.structureKey), revision: 2 };
          roster = roster.map((row) => row.id === updated.id ? updated : row);
          return response({ entry: updated });
        }
        throw new Error(`Unexpected operation ${operation}`);
      }
      return response({ actionId: "action-1", entries: roster, teams: [], structures: [], declared: { total: 1, adults: null, retired: null, children: null }, canMarkPresent: true });
    });
    vi.stubGlobal("fetch", fetchMock);
    const mounted = harness.mount(<ActionAttendanceRegistryPanel
      actionId="action-1"
      mode="preparation"
      plannedStructures={[
        { structureKey: orgA, name: "Association A", organizerType: "association", organizerId: orgA, expectedParticipants: 1, isPrimary: true, isIndependent: false },
        { structureKey: orgB, name: "Association B", organizerType: "association", organizerId: orgB, expectedParticipants: 0, isPrimary: false, isIndependent: false },
      ]}
      onParticipantAdded={(structureKey) => callbackOrder.push(`added:${structureKey}`)}
      onStructureMoved={(source, target) => callbackOrder.push(`moved:${source}:${target}`)}
    />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    const addInput = mounted.querySelector<HTMLInputElement>('section[aria-label="Sans équipe"] .cmm-field input');
    const addOrigin = mounted.querySelector<HTMLSelectElement>('select[aria-label="Origine de la nouvelle personne sans équipe"]');
    const addButton = [...mounted.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Ajouter une personne sans équipe");
    if (!addInput || !addOrigin || !addButton) throw new Error("unassigned participant controls missing");
    await setInput(addInput, "Camille Durand");
    await setSelect(addOrigin, orgA);
    await act(async () => { addButton.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(callbackOrder).toEqual([]);
    expect(mounted.textContent).toContain("Le registre a changé. Réessayez.");
    expect(addInput.value).toBe("Camille Durand");
    await act(async () => { addButton.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(callbackOrder).toEqual([`added:${orgA}`]);
    expect(requestBodies.filter((body) => body.operation === "member_add")).toHaveLength(2);
    expect(requestBodies[0].requestId).toBe(requestBodies[1].requestId);
    expect(roster.filter((row) => row.id === "entry-new")).toHaveLength(1);

    const moveSelect = mounted.querySelector<HTMLSelectElement>('select[aria-label="Structure de Alex Martin"]');
    if (!moveSelect) throw new Error("structure assignment control missing");
    await setSelect(moveSelect, orgB);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(callbackOrder).toEqual([`added:${orgA}`]);
    const refreshedMoveSelect = mounted.querySelector<HTMLSelectElement>('select[aria-label="Structure de Alex Martin"]');
    if (!refreshedMoveSelect) throw new Error("structure assignment control missing after conflict refresh");
    await setSelect(refreshedMoveSelect, orgB);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(callbackOrder).toEqual([`added:${orgA}`, `moved:${orgA}:${orgB}`]);
    expect(roster.find((row) => row.id === "entry-1")?.planning_structure_key).toBe(orgB);
  });

  it("does not synchronize a structure count when the server refuses member_add", async () => {
    const onParticipantAdded = vi.fn();
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => init?.method === "POST"
      ? response({ error: "Accès refusé." }, 403)
      : response({ actionId: "action-1", entries: active, teams: [], structures: [], declared: { total: 3, adults: null, retired: null, children: null }, canMarkPresent: true }));
    vi.stubGlobal("fetch", fetchMock);
    const mounted = harness.mount(<ActionAttendanceRegistryPanel
      actionId="action-1"
      mode="preparation"
      plannedStructures={[{ structureKey: "org-a", name: "Association A", organizerType: "association", organizerId: "org-a", expectedParticipants: 1, isPrimary: true, isIndependent: false }]}
      onParticipantAdded={onParticipantAdded}
    />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const input = mounted.querySelector<HTMLInputElement>('section[aria-label="Sans équipe"] .cmm-field input');
    const button = [...mounted.querySelectorAll<HTMLButtonElement>("button")].find((candidate) => candidate.textContent === "Ajouter une personne sans équipe");
    if (!input || !button) throw new Error("unassigned participant controls missing");
    await setInput(input, "Refusée");
    await act(async () => { button.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(onParticipantAdded).not.toHaveBeenCalled();
    expect(mounted.textContent).not.toContain("Refusée");
  });

  it("waits for a persisted actionId, then reuses the same roster through preparation, day, and bilan", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") return response({ entry: active[0] });
      return response({
        actionId: "action-1", entries: active, teams: [{
          id: "team-1", action_id: "action-1", name: "Équipe berge", normalized_name: "équipe berge",
          leader_entry_id: "entry-1", leader_entry_ids: ["entry-1"], revision: 2, created_by: "clerk-owner", created_at: "2026-10-20T09:00:00.000Z",
          updated_by: "clerk-owner", updated_at: "2026-10-20T09:00:00.000Z", member_entry_ids: ["entry-1", "entry-2"],
        }], declared: { total: 4, adults: 2, retired: 1, children: 1 }, canMarkPresent: false,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const mounted = harness.mount(<ActionAttendanceRegistryEntryPoint actionId={null} mode="preparation" />);
    expect(mounted.textContent).toContain("accessible après l’enregistrement de l’action");
    expect(mounted.querySelector('[data-testid="action-attendance-registry-preparation"]')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    harness.render(<ActionAttendanceRegistryEntryPoint actionId="action-1" mode="preparation" />);
    await harness.flush();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mounted.querySelector('[data-testid="action-attendance-registry-preparation"]')).not.toBeNull();
    expect(mounted.textContent).toContain("Les inscriptions confirmées apparaissent ici");
    expect(mounted.textContent).toContain("Saisissez un libellé minimal.");
    expect(mounted.textContent).toContain("Évitez les données médicales, coordonnées ou informations inutiles, surtout pour les mineurs.");
    expect(mounted.querySelectorAll('[data-testid="action-attendance-teams"] article')).toHaveLength(3);
    expect(mounted.textContent).toContain("Présent");
    expect([...mounted.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Présent")?.disabled).toBe(true);
    expect(mounted.querySelector('[data-testid="action-attendance-teams"]')?.textContent).toContain("Équipe berge");
    expect(mounted.querySelector('[data-testid="action-attendance-teams"]')?.textContent).toContain("Effectif prévu : 3");

    harness.render(<ActionAttendanceRegistryPanel actionId="action-1" mode="day" />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mounted.querySelector('[data-testid="action-attendance-registry-day"]')).not.toBeNull();
    expect(mounted.querySelectorAll('[data-testid="action-attendance-teams"] article')).toHaveLength(3);
    expect(mounted.querySelector('[data-testid="action-attendance-teams"]')?.textContent).toContain("Équipe berge");
    harness.render(<ActionAttendanceRegistryPanel actionId="action-1" mode="bilan" />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mounted.querySelector('[data-testid="action-attendance-registry-bilan"]')).not.toBeNull();
    expect(mounted.querySelectorAll('[data-testid="action-attendance-teams"] article')).toHaveLength(3);
    expect(mounted.querySelector('[data-testid="action-attendance-teams"]')?.textContent).toContain("Équipe berge");
    expect(mounted.textContent).toContain("Écart non rapproché : 3");
    const registryReads = fetchMock.mock.calls.filter(([url, init]) => init?.method !== "POST" && String(url).includes("/api/actions/action-1/attendance-registry"));
    expect(registryReads).toHaveLength(2);
    expect(registryReads.every(([url]) => String(url).includes("/api/actions/action-1/attendance-registry"))).toBe(true);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it("sets categories individually and applies a selected category to multiple stable entries", async () => {
    const categorized = [
      entry("entry-1", "Adult slot"),
      { ...entry("entry-2", "Child slot"), demographic_category: "child", demographic_category_source: "organizer" as const },
    ];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        requests.push(body);
        return response({ entry: categorized[0] });
      }
      return response({
        actionId: "action-1", entries: categorized, teams: [], structures: [], registrations: [],
        declared: { total: 2, adults: null, retired: null, children: null },
        demographics: {
          categorized: { childrenCount: 1, adultCount: 0, retiredCount: 0 }, forecastDefaults: { childrenCount: 0, adultCount: 1, retiredCount: 0 },
          observed: { childrenCount: 0, adultCount: 0, retiredCount: 0 },
        }, canMarkPresent: true,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const mounted = harness.mount(<ActionAttendanceRegistryPanel actionId="action-1" mode="preparation" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(mounted.querySelector(".lucide-baby")).not.toBeNull();
    expect(mounted.querySelector(".lucide-user-round")).not.toBeNull();
    await act(async () => {
      const category = mounted.querySelector<HTMLSelectElement>('[aria-label="Catégorie démographique de Adult slot"]');
      if (category) { category.value = "child"; category.dispatchEvent(new Event("change", { bubbles: true })); }
      await Promise.resolve(); await Promise.resolve();
    });
    expect(requests[0]).toMatchObject({ operation: "category_set", entryId: "entry-1", expectedRevision: 1, demographicCategory: "child" });

    await act(async () => {
      for (const label of ["Adult slot", "Child slot"]) {
        const operations = [...mounted.querySelectorAll("details")]
          .find((details) => details.querySelector("summary")?.getAttribute("aria-label") === `Opérations pour ${label}`);
        expect(operations).toBeDefined();
        operations!.open = true;
        mounted.querySelector<HTMLInputElement>(`[aria-label="Sélectionner ${label} pour les opérations groupées"]`)!.click();
      }
    });
    await act(async () => {
      mounted.querySelector<HTMLButtonElement>('[aria-label="Enfant · la sélection"]')?.click();
    });
    await act(async () => { mounted.querySelector<HTMLButtonElement>('[aria-label="Enfant · la sélection"]')?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(requests[1]).toMatchObject({
      operation: "category_set_many",
      categoryAssignments: [
        { entryId: "entry-1", expectedRevision: 1, category: "child" },
        { entryId: "entry-2", expectedRevision: 1, category: "child" },
      ],
    });
  });

  it("keeps the preparation entry point unavailable when the organizer cannot access the registry", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => response({ error: "Accès refusé." }, 403)));
    const mounted = harness.mount(<ActionAttendanceRegistryEntryPoint actionId="action-1" mode="preparation" />);
    await harness.flush();
    expect(mounted.querySelector('[data-testid="action-attendance-registry-preparation"]')).toBeNull();
    expect(mounted.textContent).not.toContain("Alex Martin");
  });

  it("shows a server read error and retry affordance in preparation mode", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => response({ error: "Indisponible" }, 500)));
    const mounted = harness.mount(<ActionAttendanceRegistryEntryPoint actionId="action-1" mode="preparation" />);
    await harness.flush();
    expect(mounted.textContent).toContain("Le registre privé est indisponible.");
    expect(mounted.querySelector('[role="alert"]')).not.toBeNull();
    expect([...mounted.querySelectorAll("button")].some((button) => button.textContent === "Réessayer")).toBe(true);
  });

  it("keeps counters and bilan independent from the displayed search results", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("/api/chat/users")) return response({ users: [] });
      if (init?.method === "POST") return response({ entry: active[0] });
      return response({ actionId: "action-1", entries: active, declared: { total: 4, adults: 2, retired: 1, children: 1 }, canMarkPresent: true });
    }));
    const mounted = harness.mount(<ActionAttendanceRegistryPanel actionId="action-1" mode="bilan" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(mounted.textContent).toContain("Écart non rapproché : 3");
    expect(mounted.textContent).toContain("Présents identifiés : 1");
    const panel = mounted.querySelector<HTMLElement>('[data-testid="action-attendance-registry-bilan"]');
    const filter = panel ? fieldInput(panel, "Rechercher dans la liste") : null;
    if (!filter) throw new Error("filter input missing");
    await setInput(filter, "Alex");
    expect(panel?.querySelectorAll('[data-testid="action-attendance-teams"] article[aria-label^="Alex"]')).toHaveLength(2);
    expect([...mounted.querySelectorAll("dl[aria-label='Compteurs de présence'] dd")].map((count) => count.textContent)).toEqual(["1", "1", "1"]);
    expect(mounted.textContent).toContain("Écart non rapproché : 3");
  });

  it("uses one free-form identity field and never links while only typing", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("/api/chat/users")) return response({ users: [] });
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        requests.push(body);
        const created = entry("entry-new", String(body.displayLabel)); active = [...active, created];
        return response({ entry: created });
      }
      return response({ actionId: "action-1", entries: active, declared: { total: 3, adults: 2, retired: 0, children: 1 }, canMarkPresent: true });
    }));
    const mounted = harness.mount(<ActionAttendanceRegistryPanel actionId="action-1" mode="day" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const panel = mounted.querySelector<HTMLElement>('[data-testid="action-attendance-registry-day"]');
    if (!panel) throw new Error("attendance panel missing");
    const identity = fieldInput(panel, "Identité");
    if (!identity) throw new Error("identity input missing");
    expect([...panel.querySelectorAll(".cmm-field label")].map((label) => label.textContent)).toContain("Identité");
    expect(panel.querySelectorAll(".cmm-field label").length).toBeGreaterThanOrEqual(2);
    expect(panel.querySelector('[data-testid="action-attendance-teams"] article[aria-label^="Alex"]')).not.toBeNull();
    await setInput(identity, "Équipe du pont");
    expect(requests).toHaveLength(0);
    expect(mounted.textContent).toContain("Vous pouvez rechercher un compte (facultatif)");
    const addButton = [...panel.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Ajouter à la liste");
    await act(async () => { addButton?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(requests[0]).toMatchObject({ operation: "add", displayLabel: "Équipe du pont", attendanceStatus: "unknown" });
    expect(requests[0]).not.toHaveProperty("clerkUserId");
  });

  it("exposes explicit account linking and preserves identity/status when the server accepts it", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("/api/chat/users")) return response({ users: [{ id: "user_123", handle: "alex", display_name: "Alex Martin" }] });
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        requests.push(body);
        const linked = { ...active[0], clerk_user_id: "user_123", provenance: "organizer_link" as const, revision: 2 };
        active = [linked, ...active.slice(1)];
        return response({ entry: linked });
      }
      return response({ actionId: "action-1", entries: active, declared: { total: 3, adults: 2, retired: 0, children: 1 }, canMarkPresent: true });
    }));
    const mounted = harness.mount(<ActionAttendanceRegistryPanel actionId="action-1" mode="day" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const operations = mounted.querySelector<HTMLDetailsElement>('details > summary[aria-label="Opérations pour Alex Martin"]')?.parentElement;
    if (!(operations instanceof HTMLDetailsElement)) throw new Error("entry operations missing");
    operations.open = true;
    const accountSearch = operations.querySelector<HTMLInputElement>('input[placeholder="Rechercher un compte"]');
    if (!accountSearch) throw new Error("account search missing");
    await setInput(accountSearch, "alex");
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const result = [...operations.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Associer"));
    await act(async () => { result?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(requests[0]).toMatchObject({ operation: "link", entryId: "entry-1", expectedRevision: 1, clerkUserId: "user_123" });
    expect(active[0]).toMatchObject({ display_label: "Alex Martin", attendance_status: "unknown", observed_at: null, clerk_user_id: "user_123" });
    expect(active[1]).toMatchObject({ display_label: "Alex Martin", attendance_status: "present", clerk_user_id: null });
  });

  it("keeps the link target available after a 409 duplicate or a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("/api/chat/users")) return response({ users: [{ id: "user_123", handle: "alex", display_name: "Alex Martin" }] });
      if (init?.method === "POST") return response({ error: "Cette entrée a changé. Rechargez le registre." }, 409);
      return response({ actionId: "action-1", entries: active, declared: { total: 3, adults: 2, retired: 0, children: 1 }, canMarkPresent: true });
    }));
    const mounted = harness.mount(<ActionAttendanceRegistryPanel actionId="action-1" mode="day" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const operations = mounted.querySelector<HTMLDetailsElement>('details > summary[aria-label="Opérations pour Alex Martin"]')?.parentElement;
    if (!(operations instanceof HTMLDetailsElement)) throw new Error("entry operations missing");
    operations.open = true;
    const accountSearch = operations.querySelector<HTMLInputElement>('input[placeholder="Rechercher un compte"]');
    if (!accountSearch) throw new Error("account search missing");
    await setInput(accountSearch, "alex");
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const result = [...operations.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Associer"));
    await act(async () => { result?.click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(mounted.textContent).toContain("Cette entrée a changé. Rechargez le registre.");
    expect(operations.querySelector<HTMLInputElement>('input[placeholder="Rechercher un compte"]')?.value).toBe("alex");
    expect([...operations.querySelectorAll<HTMLButtonElement>("button")].some((button) => button.textContent?.includes("Associer"))).toBe(true);
  });

  it("announces network failures and retains the identity draft for retry", async () => {
    let postCount = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("/api/chat/users")) return response({ users: [] });
      if (init?.method === "POST") {
        postCount += 1;
        if (postCount === 1) throw new TypeError("network");
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        const created = entry("entry-new", String(body.displayLabel)); active = [...active, created];
        return response({ entry: created });
      }
      return response({ actionId: "action-1", entries: active, declared: { total: 3, adults: 2, retired: 0, children: 1 }, canMarkPresent: true });
    }));
    const mounted = harness.mount(<ActionAttendanceRegistryPanel actionId="action-1" mode="day" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const panel = mounted.querySelector<HTMLElement>('[data-testid="action-attendance-registry-day"]');
    const identity = panel ? fieldInput(panel, "Identité") : null;
    if (!identity) throw new Error("identity input missing");
    await setInput(identity, "Équipe vélo");
    const addButton = [...mounted.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Ajouter à la liste");
    await act(async () => { addButton?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(mounted.textContent).toContain("La sauvegarde a échoué");
    expect(identity.value).toBe("Équipe vélo");
  });

  it("supports the keyboard Enter shortcut on the identity field", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        requests.push(body);
        return response({ entry: entry("entry-keyboard", String(body.displayLabel)) });
      }
      return response({ actionId: "action-1", entries: active, declared: { total: 3, adults: 2, retired: 0, children: 1 }, canMarkPresent: true });
    }));
    const mounted = harness.mount(<ActionAttendanceRegistryPanel actionId="action-1" mode="day" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const panel = mounted.querySelector<HTMLElement>('[data-testid="action-attendance-registry-day"]');
    const identity = panel ? fieldInput(panel, "Identité") : null;
    if (!identity) throw new Error("identity input missing");
    await setInput(identity, "Patrouille nord");
    await act(async () => {
      identity.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      await Promise.resolve(); await Promise.resolve();
    });
    expect(requests[0]).toMatchObject({ operation: "add", displayLabel: "Patrouille nord", attendanceStatus: "unknown" });
  });
});
